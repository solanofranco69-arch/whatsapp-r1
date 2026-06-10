# One-command runner for the WhatsApp R1 bridge (Windows).
#   .\run.ps1          docker (recommended)
#   .\run.ps1 local    node directly (needs Node 20+ and ffmpeg on PATH)
param([string]$Mode = "docker")
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Test-Path .env)) {
  Copy-Item .env.example .env
  Write-Host "Created .env from .env.example - set BRIDGE_TOKEN before exposing this service."
}

if ($Mode -eq "local") {
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Node 20+ required" }
  if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) { Write-Warning "ffmpeg not found on PATH (voice notes will fail)." }
  npm install
  npm start
} else {
  docker compose up --build
}
