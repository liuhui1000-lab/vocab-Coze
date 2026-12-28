# Push to GitHub using the local token in .secrets/github-token.txt.
# The token is passed as a one-off header and is never written into git config.
# Usage: powershell -File scripts/gh-push.ps1 [-Branch main] [-Remote origin] [-Force]
param(
  [string]$Branch = 'main',
  [string]$Remote = 'origin',
  [switch]$Force
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$tokenFile = Join-Path $root '.secrets\github-token.txt'

if (-not (Test-Path $tokenFile)) {
  Write-Error "Token file not found: $tokenFile (see .secrets/README.md)"
  exit 1
}
$token = (Get-Content $tokenFile -Raw -Encoding UTF8).Trim()
if ($token.Length -lt 20 -or $token -match 'PASTE') {
  Write-Error "Token file still contains the placeholder; paste a real GitHub token."
  exit 1
}

$auth = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("x-access-token:$token"))
$env:GIT_TERMINAL_PROMPT = '0'

Push-Location $root
try {
  $pushTargets = @($Remote, $Branch)
  if ($Force) { $pushTargets = @('--force-with-lease') + $pushTargets }
  & git -c http.sslBackend=openssl -c credential.helper= -c "http.extraHeader=Authorization: Basic $auth" push @pushTargets
  exit $LASTEXITCODE
} finally {
  Pop-Location
}
