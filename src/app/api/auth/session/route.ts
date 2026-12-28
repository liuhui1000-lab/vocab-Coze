import { NextResponse } from 'next/server';
import { getDB } from '@/lib/db-helpers';
import { verifySessionToken, getCookieFromRequest, SESSION_COOKIE, SESSION_MAX_AGE, sessionCookieOptions } from '@/lib/auth';

// 会话恢复：页面加载时携带 httpOnly 会话 cookie 静默恢复登录态（无需密码）。
// 同时返回 isAdmin 供 /admin 页面初始化使用。
export async function GET(request: Request) {
  try {
    const token = getCookieFromRequest(request, SESSION_COOKIE);
    const session = await verifySessionToken(token);
    if (!session) {
      return NextResponse.json({ authenticated: false }, { status: 401 });
    }

    const db = getDB();
    const user = await db
      .prepare('SELECT id, username, is_admin FROM users WHERE id = ?')
      .bind(session.uid)
      .first();

    if (!user) {
      return NextResponse.json({ authenticated: false }, { status: 401 });
    }

    const isAdmin = (user as any).is_admin === 1;
    const response = NextResponse.json({
      authenticated: true,
      user: { id: (user as any).id, username: (user as any).username, isAdmin },
    });
    // 滑动续期：访问即续 30 天
    response.cookies.set(SESSION_COOKIE, token as string, sessionCookieOptions(SESSION_MAX_AGE));
    return response;
  } catch (error) {
    console.error('Session restore error:', error);
    return NextResponse.json({ authenticated: false }, { status: 500 });
  }
}
