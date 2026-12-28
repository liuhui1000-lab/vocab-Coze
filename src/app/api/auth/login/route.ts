import { NextResponse } from 'next/server';
import { getDB } from '@/lib/db-helpers';
import { createSessionToken, SESSION_COOKIE, SESSION_MAX_AGE, sessionCookieOptions } from '@/lib/auth';

// 登录：校验账号 → 签发 30 天会话 cookie（httpOnly，防 XSS 窃取；前端 localStorage 仅作 UI 记忆）
export async function POST(request: Request) {
  try {
    const { username, password } = await request.json();

    if (!username || typeof username !== 'string') {
      return NextResponse.json({ error: '请输入用户名' }, { status: 400 });
    }
    if (String(username).startsWith('anon:')) {
      return NextResponse.json({ error: '用户名或密码错误' }, { status: 401 });
    }

    const db = getDB();
    const user = await db
      .prepare('SELECT id, username, is_admin, password FROM users WHERE username = ?')
      .bind(username)
      .first();

    // 兼容旧数据：没有设置密码的账号（历史 createdByAdmin 创建）不校验密码；
    // 否则按前端原有逻辑 —— 密码为空时只校验存在性（与 /api/user action=login 保持一致）
    if (!user) {
      return NextResponse.json({ error: '用户名或密码错误' }, { status: 401 });
    }
    if ((user as any).password && String((user as any).password) !== String(password || '')) {
      return NextResponse.json({ error: '用户名或密码错误' }, { status: 401 });
    }

    const isAdmin = (user as any).is_admin === 1;
    const token = await createSessionToken({ id: (user as any).id, username: (user as any).username, isAdmin });

    const response = NextResponse.json({
      success: true,
      user: { id: (user as any).id, username: (user as any).username, isAdmin },
    });
    response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(SESSION_MAX_AGE));
    return response;
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json({ error: '登录失败' }, { status: 500 });
  }
}
