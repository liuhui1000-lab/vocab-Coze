# AGENTS.md — 给 AI 助手的项目说明

中考词汇通（Voca-Coze）：Next.js 16 + Cloudflare Pages（OpenNext）+ D1 数据库。线上地址 `https://voca.yq-info.com.cn`。

## GitHub 仓库管理

- 远端仓库：`https://github.com/liuhui1000-lab/vocab-Coze`，分支 `main`，推送到 `main` 会触发 Cloudflare Pages 自动部署。
- **用户已授权助手代为 commit / push**，不必每次重新确认；推送前先确认 `git status` 里没有混入无关文件。

### 推送方式

GitHub token 保存在本机 `.secrets/github-token.txt`（该目录已被 `.gitignore` 忽略，永久保留，用完后**不要删除**）。推送统一使用：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/gh-push.ps1
```

- 必须带 `-ExecutionPolicy Bypass`（本机默认禁止运行 .ps1 脚本）。
- 脚本把 token 作为一次性请求头使用，不写入 `.git/config`。
- 本机沙箱下 `git push` 直接运行会失败（Schannel 报 `SEC_E_NO_CREDENTIALS`、凭据管理器不可用），所以必须走这个脚本。
- 如果 `.secrets/github-token.txt` 不存在或仍是占位内容，提醒用户按 `.secrets/README.md` 重新放入，不要改用其他方式索要凭据。

### 凭据红线

- token **只能**放在 `.secrets/` 目录里，绝不能写进本文件、README、代码、`wrangler.toml` 或任何会提交的文件。
- 输出日志或回复时不要回显 token。
