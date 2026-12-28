/**
 * 会话与匿名身份（设备）工具
 *
 * 设计目标：
 *  - 登录态：HMAC-SHA256 签名的会话 cookie（voca_session），30 天有效，无需在 D1 建表。
 *  - 匿名模式下无 cookie 可用时，用匿名设备 cookie（voca_device）标识一台浏览器；
 *    签发 → 携带 → 校验，全部使用 Web Crypto，可在 Cloudflare Worker/Next runtime 运行。
 *  - 所有接口的“当前用户”解析统一走 resolveUserIdFromRequest：
 *      1) 有效会话 cookie → 登录用户 id
 *      2) 有效设备 cookie → 匿名用户 id（users 表里 is_admin=0 的匿名账号）
 *      3) 都没有 → null
 *
 * 会话密钥来自环境变量 AUTH_SECRET（需在 Cloudflare 项目变量中配置，至少 32 字符）。
 * 本地/未配置时退回一个默认值以便调试，但线上务必配置。
 */

import { cookies } from 'next/headers';
import type { D1Database } from './db';
import { SESSION_MAX_AGE, SESSION_COOKIE, DEVICE_COOKIE, DEVICE_COOKIE_MAX_AGE, sessionCookieOptions } from './auth-cookie';

export { SESSION_MAX_AGE, SESSION_COOKIE, DEVICE_COOKIE, DEVICE_COOKIE_MAX_AGE, sessionCookieOptions };

/** 匿名设备的用户名前缀（users.username） */
const ANON_PREFIX = 'anon:';

let warnedDefaultSecret = false;

function getAuthSecret(): string {
  const env = process.env as Record<string, string | undefined>;
  const secret = env.AUTH_SECRET || env.VOCA_AUTH_SECRET || '';
  if (secret) return secret;
  if (!warnedDefaultSecret) {
    warnedDefaultSecret = true;
    console.warn('[auth] AUTH_SECRET is not configured; falling back to development default. Configure AUTH_SECRET in production.');
  }
  return 'dev-only-insecure-secret-change-me';
}

export async function hmacSign(message: string, label: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(label + ':' + getAuthSecret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return base64UrlEncode(new Uint8Array(sig));
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(str: string): string {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  try {
    return decodeURIComponent(escape(out));
  } catch {
    return out;
  }
}

// ============ 会话 cookie ============

export interface SessionPayload {
  uid: number;
  uname: string;
  admin: boolean;
  /** 过期时间（毫秒时间戳） */
  exp: number;
}

export async function createSessionToken(user: { id: number; username: string; isAdmin?: boolean }): Promise<string> {
  const payload: SessionPayload = {
    uid: user.id,
    uname: user.username,
    admin: !!user.isAdmin,
    exp: Date.now() + SESSION_MAX_AGE * 1000,
  };
  const body = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await hmacSign(body, 'voca-session');
  return `${body}.${sig}`;
}

export async function verifySessionToken(token: string | undefined | null): Promise<SessionPayload | null> {
  try {
    if (!token) return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    const expected = await hmacSign(body, 'voca-session');
    if (!timingSafeEqual(sig, expected)) return null;
    const payload = JSON.parse(base64UrlDecode(body)) as SessionPayload;
    if (!payload || typeof payload.uid !== 'number' || typeof payload.exp !== 'number') return null;
    if (payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

/** 从请求头 Cookie 中取指定 cookie（路由处理器里用 request.cookies 亦可，此函数用于无 cookies() 上下文的场景） */
export function getCookieFromRequest(request: Request, name: string): string | null {
  const header = request.headers.get('cookie');
  if (!header) return null;
  const parts = header.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ============ 匿名设备 cookie ============

export interface DevicePayload {
  uid: number;
  uname: string;
  exp: number;
}

export async function createDeviceToken(user: { id: number; username: string }): Promise<string> {
  const payload: DevicePayload = {
    uid: user.id,
    uname: user.username,
    exp: Date.now() + DEVICE_COOKIE_MAX_AGE * 1000,
  };
  const body = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await hmacSign(body, 'voca-device');
  return `${body}.${sig}`;
}

export async function verifyDeviceToken(token: string | undefined | null): Promise<DevicePayload | null> {
  try {
    if (!token) return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    const expected = await hmacSign(body, 'voca-device');
    if (!timingSafeEqual(sig, expected)) return null;
    const payload = JSON.parse(base64UrlDecode(body)) as DevicePayload;
    if (!payload || typeof payload.uid !== 'number' || typeof payload.exp !== 'number') return null;
    if (payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

// ============ DB 侧：匿名账号 ============

export function anonUsername(deviceId: string): string {
  // users.username 有 2-20 字符的长度约束与字符集约束（中文/字母/数字/下划线）；
  // 匿名用户名走独立前缀 + 32 位 hex，不走用户可见的注册校验。
  return `${ANON_PREFIX}${deviceId}`;
}

/** 取用户 id 对应的匿名设备 id（去前缀），用于给该用户签发设备 cookie */
export function deviceIdFromAnonUsername(username: string): string | null {
  if (!username || !username.startsWith(ANON_PREFIX)) return null;
  return username.slice(ANON_PREFIX.length);
}

export async function findUserById(db: D1Database, id: number): Promise<{ id: number; username: string; is_admin: number } | null> {
  return db
    .prepare('SELECT id, username, is_admin FROM users WHERE id = ?')
    .bind(id)
    .first<{ id: number; username: string; is_admin: number }>();
}

/**
 * 解析当前请求的“用户 id”：
 *   - 有效会话 cookie → 会话里的 uid（且要求用户仍存在）
 *   - 有效匿名设备 cookie → 设备里的 uid（且要求用户仍存在、非管理员）
 *   - 否则 null
 */
export async function resolveUserIdFromRequest(request: Request, db: D1Database): Promise<number | null> {
  const sessionToken = getCookieFromRequest(request, SESSION_COOKIE);
  const session = await verifySessionToken(sessionToken);
  if (session) {
    const user = await findUserById(db, session.uid);
    if (user) return user.id;
  }
  const deviceToken = getCookieFromRequest(request, DEVICE_COOKIE);
  const device = await verifyDeviceToken(deviceToken);
  if (device) {
    const user = await findUserById(db, device.uid);
    if (user && user.is_admin !== 1) return user.id;
  }
  return null;
}

/**
 * 当前请求对应的会话用户（含管理员）：
 *   优先会话 cookie；匿名设备 cookie 也可作为“当前用户”（is_admin=0）。
 */
export async function resolveCurrentUser(
  request: Request,
  db: D1Database,
): Promise<{ id: number; username: string; is_admin: number } | null> {
  const sessionToken = getCookieFromRequest(request, SESSION_COOKIE);
  const session = await verifySessionToken(sessionToken);
  if (session) {
    const user = await findUserById(db, session.uid);
    if (user) return user;
  }
  const deviceToken = getCookieFromRequest(request, DEVICE_COOKIE);
  const device = await verifyDeviceToken(deviceToken);
  if (device) {
    const user = await findUserById(db, device.uid);
    if (user && user.is_admin !== 1) return user;
  }
  return null;
}

// ============ 兼容旧调用：cookies() 读取 ============

/** 服务器组件里读当前会话用户（用 cookies()） */
export async function getSessionUserFromCookies(): Promise<SessionPayload | null> {
  try {
    const store = await cookies();
    const token = store.get(SESSION_COOKIE)?.value;
    return await verifySessionToken(token);
  } catch {
    return null;
  }
}
