# ===========================================================================
#  TexNest - run locally.   Just type:   dev
#
#  dev                 -> website on http://localhost:5173, compiling through
#                         your deployed Cloud Run compiler (no Docker needed)
#  dev -LocalCompiler  -> use a compiler on http://localhost:8080 instead
#                         (e.g. the Docker container from README.md)
#
#  Stop it with Ctrl + C.
# ===========================================================================
param([switch]$LocalCompiler)

$Region      = "us-central1"
$ServiceName = "latex-compiler"

$Root = $PSScriptRoot
Set-Location $Root

if (-not (Test-Path (Join-Path $Root "web\.env.local"))) {
    Write-Host "web\.env.local is missing. Copy web\.env.example to web\.env.local and fill it in." -ForegroundColor Red
    exit 1
}

if (-not (Test-Path (Join-Path $Root "web\node_modules"))) {
    Write-Host "Installing website packages (first time only)..." -ForegroundColor Cyan
    npm --prefix web install
    if ($LASTEXITCODE -ne 0) { Write-Host "npm install failed" -ForegroundColor Red; exit 1 }
}

if ($LocalCompiler) {
    $env:API_PROXY_TARGET = "http://localhost:8080"
} elseif (Get-Command gcloud -ErrorAction SilentlyContinue) {
    $url = gcloud run services describe $ServiceName --region $Region --format "value(status.url)" 2>$null
    if ($url) {
        $env:API_PROXY_TARGET = $url.Trim()
        Write-Host "Compiling through: $url" -ForegroundColor DarkGray
    } else {
        Write-Host "Compiler not deployed yet - run 'update' once, or the Recompile button won't work." -ForegroundColor Yellow
    }
}

Start-Process "http://localhost:5173"
npm --prefix web run dev
