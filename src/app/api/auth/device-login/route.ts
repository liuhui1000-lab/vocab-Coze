import { NextResponse } from 'next/server';
import { getDB } from '@/lib/db-helpers';
import {
  createDeviceToken,
  verifyDeviceToken,
  getCookieFromRequest,
  DEVICE_COOKIE,
  DEVICE_COOKIE_MAX_AGE,
  sessionCookieOptions,
  anonUsername,
  findUserById,
} from '@/lib/auth';

/**
 * 匿名模式（无账号）身份初始化。
 *
 * 浏览器第一次进入匿名学习时调用：
 *   - 若已有有效设备 cookie 且对应账号存在 → 直接返回该匿名账号
 *   - 否则生成一个新的匿名账号（users.username = "anon:<16位hex>"，is_admin 恒为 0），
 *     并签发设备 cookie（httpOnly, 30 天）
 *
 * 匿名账号学习进度按该账号记录；之后用户若登录/注册正式账号，
 * 前端会把匿名期间未同步的进度合并到正式账号（/api/progress 幂等）。
 *
 * POST 可选 body: { username } —— 用于登录时把匿名期间进度合并到正式账号的场景，
 * 后端不在这里做合并，仅保证匿名身份可用。
 */
export async function POST(request: Request) {
  try {
    const db = getDB();

    // 1) 已有设备 cookie → 复用
    const existingToken = getCookieFromRequest(request, DEVICE_COOKIE);
    const existing = await verifyDeviceToken(existingToken);
    if (existing) {
      const user = await findUserById(db, existing.uid);
      if (user && user.is_admin !== 1) {
        const response = NextResponse.json({
          success: true,
          user: { id: user.id, username: user.username },
          restored: true,
        });
        return response;
      }
    }

    // 2) 新建匿名账号（生成唯一用户名，极端碰撞时重试）
    let deviceId = '';
    let username = '';
    for (let attempt = 0; attempt < 5; attempt++) {
      deviceId = randomHex(16);
      username = anonUsername(deviceId);
      const dup = await db
        .prepare('SELECT id FROM users WHERE username = ?')
        .bind(username)
        .first();
      if (!dup) break;
      username = '';
    }
    if (!username) {
      return NextResponse.json({ error: '无法生成匿名身份' }, { status: 500 });
    }

    const result = await db
      .prepare('INSERT INTO users (username, password, is_admin) VALUES (?, NULL, 0)')
      .bind(username)
      .run();

    const id = Number((result as any).meta?.last_row_id ?? 0);
    if (!id) {
      // 某些驱动不返回 last_row_id，回查
      const row = await db
        .prepare('SELECT id FROM users WHERE username = ?')
        .bind(username)
        .first();
      if (!row) return NextResponse.json({ error: '匿名身份创建失败' }, { status: 500 });
      return issueResponse((row as any).id, username);
    }

    return issueResponse(id, username);
  } catch (error) {
    console.error('Device login error:', error);
    return NextResponse.json({ error: '匿名身份初始化失败' }, { status: 500 });
  }
}

async function issueResponse(id: number, username: string) {
  const token = await createDeviceToken({ id, username });
  const response = NextResponse.json({ success: true, user: { id, username }, restored: false });
  response.cookies.set(DEVICE_COOKIE, token, sessionCookieOptions(DEVICE_COOKIE_MAX_AGE));
  return response;
}

function randomHex(length: number): string {
  const bytes = new Uint8Array(Math.ceil(length / 2));
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out.slice(0, length);
}
