# ===========================================================================
#  Run ONCE:   .\install-commands.ps1
#
#  Adds two commands to every PowerShell window (VS Code terminal included):
#     update   -> runs update.ps1 of the project you're in
#     dev      -> runs dev.ps1 of the project you're in
#  They search the current folder and its parent folders, so they also work
#  from inside web\ or compile-service\, and in any other project that has
#  its own update.ps1 / dev.ps1.
# ===========================================================================

# Allow your own scripts to run, and unblock the ones that came from the zip
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned -Force -ErrorAction SilentlyContinue
Get-ChildItem -Path $PSScriptRoot -Recurse -Filter *.ps1 -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -notmatch '\\node_modules\\' } | Unblock-File

$block = @'
# >>> project commands (update / dev) >>>
function Find-ProjectScript([string]$name) {
    $dir = (Get-Location).Path
    while ($dir) {
        $candidate = Join-Path $dir $name
        if (Test-Path $candidate) { return $candidate }
        $parent = Split-Path $dir -Parent
        if ($parent -eq $dir) { break }
        $dir = $parent
    }
    return $null
}
function update {
    $s = Find-ProjectScript "update.ps1"
    if ($s) { & $s @args } else { Write-Host "No update.ps1 in this folder or above it. cd into your project first." -ForegroundColor Yellow }
}
function dev {
    $s = Find-ProjectScript "dev.ps1"
    if ($s) { & $s @args } else { Write-Host "No dev.ps1 in this folder or above it. cd into your project first." -ForegroundColor Yellow }
}
# <<< project commands (update / dev) <<<
'@

# Both Windows PowerShell 5 and PowerShell 7 profiles (OneDrive-aware Documents path)
$docs = [Environment]::GetFolderPath('MyDocuments')
$profiles = @(
    (Join-Path $docs "WindowsPowerShell\profile.ps1"),
    (Join-Path $docs "PowerShell\profile.ps1")
)

foreach ($p in $profiles) {
    New-Item -ItemType Directory -Force -Path (Split-Path $p) | Out-Null
    $current = if (Test-Path $p) { Get-Content $p -Raw } else { "" }
    if ($null -eq $current) { $current = "" }
    # Replace an older copy of the block if present, otherwise append
    $pattern = '(?s)# >>> project commands \(update / dev\) >>>.*?# <<< project commands \(update / dev\) <<<'
    if ($current -match $pattern) {
        $current = [regex]::Replace($current, $pattern, [System.Text.RegularExpressions.MatchEvaluator]{ param($m) $block })
    } else {
        $current = $current.TrimEnd() + "`r`n`r`n" + $block + "`r`n"
    }
    Set-Content -Path $p -Value $current -Encoding UTF8
    Write-Host "Added 'update' and 'dev' to $p" -ForegroundColor Green
}

Write-Host ""
Write-Host "Done! Close and reopen the terminal (or VS Code), then type:  update" -ForegroundColor Cyan
