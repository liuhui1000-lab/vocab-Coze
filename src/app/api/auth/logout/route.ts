import { NextResponse } from 'next/server';
import { SESSION_COOKIE, DEVICE_COOKIE, sessionCookieOptions } from '@/lib/auth';

// 退出登录：清除会话 cookie 与匿名设备 cookie，返回成功
export async function POST() {
  const response = NextResponse.json({ success: true });
  response.cookies.set(SESSION_COOKIE, '', sessionCookieOptions(0));
  response.cookies.set(DEVICE_COOKIE, '', sessionCookieOptions(0));
  return response;
}
