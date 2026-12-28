const { initOpenNextCloudflareForDev } = require('@opennextjs/cloudflare');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// 初始化 OpenNext Cloudflare 开发环境支持
if (process.env.NEXT_DEV_WRANGLER_ENV === undefined && process.env.NEXT_PHASE !== 'phase-production-build' && process.argv.join(' ').includes('dev')) initOpenNextCloudflareForDev();

/**
 * 读取版本信息（构建期注入，后台页脚 / API 可读）：
 * - NEXT_PUBLIC_APP_VERSION：优先用环境变量（如 CI 传入 / Cloudflare Pages 的 CF_PAGES_COMMIT_SHA），
 *   否则读本地 git 短 SHA（纯文件读取 .git/HEAD，不启动子进程，避免受限环境 spawn 失败），
 *   再否则取 package.json version。
 * - NEXT_PUBLIC_BUILD_TIME：构建时刻（本地时间字符串），CI 可预先传入。
 * 任何一步失败都降级，绝不阻断构建。
 */
function readGitShortSha() {
  try {
    const gitDir = path.join(__dirname, '.git');
    const head = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
    if (!head.startsWith('ref:')) return head.slice(0, 7);
    const ref = head.replace(/^ref:\s*/, '').trim();
    // refs/heads/main 或 packed-refs 中的 "refs/heads/main <sha>"
    const refFile = path.join(gitDir, ...ref.split('/'));
    if (fs.existsSync(refFile)) return fs.readFileSync(refFile, 'utf8').trim().slice(0, 7);
    const packed = fs.readFileSync(path.join(gitDir, 'packed-refs'), 'utf8');
    const line = packed.split(/\r?\n/).find((l) => l.endsWith(' ' + ref));
    if (line) return line.split(' ')[0].slice(0, 7);
  } catch { /* 忽略 */ }
  // 兜底：PATH 上的 git（本地开发环境）
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().slice(0, 7);
  } catch { return ''; }
}

function readBuildInfo() {
  let version = process.env.NEXT_PUBLIC_APP_VERSION || process.env.CF_PAGES_COMMIT_SHA || readGitShortSha();
  if (version.length > 7) version = version.slice(0, 7);
  if (!version) {
    try {
      version = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version || '';
    } catch { version = ''; }
  }
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const buildTime = process.env.NEXT_PUBLIC_BUILD_TIME
    || `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return { version: version || 'unknown', buildTime };
}

const buildInfo = readBuildInfo();

/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: ['*.dev.coze.site'],

  env: {
    NEXT_PUBLIC_APP_VERSION: buildInfo.version,
    NEXT_PUBLIC_BUILD_TIME: buildInfo.buildTime,
  },

  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'lf-coze-web-cdn.coze.cn',
        pathname: '/**',
      },
    ],
    unoptimized: true,
  },

  experimental: {
    serverActions: {
      bodySizeLimit: '2mb',
    },
  },
};

module.exports = nextConfig;
