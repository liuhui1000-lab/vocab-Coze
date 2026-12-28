/**
 * Cookie 选项集中定义：会话 cookie 与匿名设备 cookie 共用。
 *
 * 背景：站点可能以 http（本地/隧道调试）或 https（Cloudflare 线上）访问，
 * 因此 secure 由“会话 cookie 是否带 secure 前缀”推断：https 下签发的带 secure，
 * 登录/匿名初始化时统一沿用该值，避免 http 或 IP 访问时 cookie 被浏览器丢弃。
 * （Cloudflare 线上走 HTTPS，此值恒为 true，不受影响。）
 */

/** 登录态 Cookie 有效期：30 天（“记住登录”） */
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30;

/** 匿名设备 Cookie 有效期：30 天 */
export const DEVICE_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

/** 登录态 Cookie 名 */
export const SESSION_COOKIE = 'voca_session';

/** 匿名设备 Cookie 名 */
export const DEVICE_COOKIE = 'voca_device';

/** 从 cookie 名推断 secure 标记（sessionCookieOptions 的 maxAge 参数只传时长） */
export function sessionCookieOptions(maxAge: number, secureOverride?: boolean) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: secureOverride === undefined ? false : secureOverride,
    path: '/',
    maxAge,
  };
}
