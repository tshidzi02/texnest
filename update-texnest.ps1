# ============================================================
#  TexNest: one-click updater
#  Finds the newest texnest*.zip in your Downloads folder,
#  backs up your current code, copies the new files in,
#  installs packages if they changed, restarts the local
#  site in a new window, and (if you say Y) deploys it live.
#  Keep this file in your texnest folder.
# ============================================================
$ErrorActionPreference = 'Stop'

# When Windows PowerShell is opened from a PowerShell 7 / VS Code terminal it can
# miss some built-in commands. Resetting the module path fixes that.
if ($PSVersionTable.PSEdition -ne 'Core') {
  $paths = @(
    (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'WindowsPowerShell\Modules'),
    [Environment]::GetEnvironmentVariable('PSModulePath', 'Machine'),
    (Join-Path $PSHOME 'Modules')
  ) | Where-Object { $_ }
  $env:PSModulePath = $paths -join ';'
}
$project = $PSScriptRoot
$downloads = Join-Path $env:USERPROFILE 'Downloads'
$appName = 'TexNest'
$zipPattern = 'texnest*.zip'
$webPort = 5173
$appFolders = 'web', 'compile-service'

function Say($text, $colour = 'White') { Write-Host $text -ForegroundColor $colour }

function Get-Hash($path) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $stream = [System.IO.File]::OpenRead($path)
  try { return [BitConverter]::ToString($sha.ComputeHash($stream)) } finally { $stream.Dispose(); $sha.Dispose() }
}

function Stop-Port($port) {
  $ids = @()
  try {
    $ids = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction Stop | ForEach-Object { $_.OwningProcess })
  } catch {
    # Fallback that works everywhere
    foreach ($line in (netstat -ano)) {
      $p = @($line.Trim() -split '\s+')
      if ($p.Count -ge 5 -and $p[3] -eq 'LISTENING' -and $p[1] -match ":$port$") { $ids += $p[4] }
    }
  }
  foreach ($id in ($ids | Select-Object -Unique)) {
    if ($id -and [int]$id -ne 0) { Stop-Process -Id ([int]$id) -Force -ErrorAction SilentlyContinue }
  }
}

function Test-AppRoot($dir) {
  foreach ($a in $appFolders) { if (Test-Path (Join-Path $dir $a)) { return $true } }
  return $false
}

Say ''
Say '  TEXNEST UPDATER' 'Magenta'
Say '  ---------------' 'Magenta'

# 1. Is this the texnest folder?
if (-not (Test-AppRoot $project)) {
  Say "  This file must sit in your texnest folder (next to the web and compile-service folders)." 'Red'
  Say "  It is in: $project" 'Red'
  Read-Host '  Press Enter to close'
  exit 1
}

# 2. List the update zips in Downloads (newest first) and let you choose
$zips = @(Get-ChildItem -Path $downloads -Filter $zipPattern -File -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending | Select-Object -First 9)
if ($zips.Count -eq 0) {
  Say "  No update found. Download the texnest ... .zip from Claude into your Downloads folder first." 'Yellow'
  Read-Host '  Press Enter to close'
  exit 1
}

$lastFile = Join-Path $project '.last-update'
$last = ''
if (Test-Path $lastFile) { $last = (Get-Content $lastFile -Raw).Trim() }

Say ''
Say '  Updates in your Downloads folder (newest first):' 'Cyan'
Say ''
for ($i = 0; $i -lt $zips.Count; $i++) {
  $z = $zips[$i]
  $tag = ''
  if ($i -eq 0) { $tag = '   <- NEWEST' }
  if ($last -eq "$($z.Name)|$($z.LastWriteTime.ToString('s'))") { $tag += '   (already installed)' }
  Say ("   [{0}]  {1}   ({2}){3}" -f ($i + 1), $z.Name, $z.LastWriteTime.ToString('dd MMM, HH:mm'), $tag) 'White'
}
Say ''
$pick = Read-Host '  Type the NUMBER of the update to install and press Enter (just Enter = [1] newest)'
$n = 1
if ($pick -match '^\s*(\d+)\s*$') { $n = [int]$Matches[1] }
if ($n -lt 1 -or $n -gt $zips.Count) {
  Say "  There is no number $n in the list. Nothing was changed." 'Red'
  Read-Host '  Press Enter to close'
  exit 1
}
$zip = $zips[$n - 1]
$stamp = "$($zip.Name)|$($zip.LastWriteTime.ToString('s'))"
Say ''
Say "  Installing:  $($zip.Name)" 'Green'
Say ''

# 3. Unzip into a temporary folder
$temp = Join-Path $env:TEMP ("texnest-update-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Force -Path $temp | Out-Null
tar -xf $zip.FullName -C $temp

# The zip may hold web/compile-service at the top, or inside one folder (texnest\)
$root = $temp
if (-not (Test-AppRoot $root)) {
  $inner = Get-ChildItem $temp -Directory | Where-Object { Test-AppRoot $_.FullName } | Select-Object -First 1
  if ($inner) { $root = $inner.FullName }
}
if (-not (Test-AppRoot $root)) {
  Say '  This zip has no web or compile-service folder, so there is nothing to install.' 'Red'
  Read-Host '  Press Enter to close'
  exit 1
}
$root = (Resolve-Path $root).Path.TrimEnd('\')

# 4. Work out which files to copy.
#    Everything in web\ and compile-service\, plus the helper files next to them.
#    Your Firebase settings (web\.env.local, .firebaserc), deploy state, backups,
#    git history and installed packages (node_modules) are never touched.
$newFiles = @()
foreach ($f in (Get-ChildItem $root -Recurse -File -Force)) {
  $rel = $f.FullName.Substring($root.Length + 1)
  $isAppFile = $rel -match '^(web|compile-service)\\'
  $isRootFile = $rel -notmatch '\\'
  if (-not ($isAppFile -or $isRootFile)) { continue }
  if ($rel -match '(^|\\)node_modules\\' -or $rel -match '^web\\dist\\') { continue }
  if ($rel -match '(^|\\)\.env(\.local)?$' -or $rel -eq '.last-update') { continue }
  # .firebaserc only on the very first install (later it holds YOUR project id)
  if ($rel -eq '.firebaserc' -and (Test-Path (Join-Path $project '.firebaserc'))) { continue }
  $newFiles += [pscustomobject]@{ Source = $f.FullName; Rel = $rel }
}

# Did the website's package list change? (then we need "npm install")
$newPkg = Join-Path $root 'web\package.json'
$oldPkg = Join-Path $project 'web\package.json'
$needInstall = $false
if (-not (Test-Path (Join-Path $project 'web\node_modules')) -or -not (Test-Path $oldPkg)) { $needInstall = $true }
elseif ((Test-Path $newPkg) -and ((Get-Hash $newPkg) -ne (Get-Hash $oldPkg))) { $needInstall = $true }

# 5. Back up every file that is about to be replaced
$backup = Join-Path $project ("backups\" + (Get-Date -Format 'yyyy-MM-dd_HH-mm'))
$replaced = 0
$added = 0
$same = 0
foreach ($f in $newFiles) {
  $target = Join-Path $project $f.Rel
  if (Test-Path $target) {
    if ((Get-Hash $target) -eq (Get-Hash $f.Source)) { $same++; continue }
    $copy = Join-Path $backup $f.Rel
    New-Item -ItemType Directory -Force -Path (Split-Path $copy) | Out-Null
    Copy-Item $target $copy -Force
    $replaced++
  } else { $added++ }
}

# 6. Stop the running local site (port 5173)
Say '  Stopping the local site...' 'Gray'
Stop-Port $webPort
Start-Sleep -Seconds 1

# 7. Copy the new files in
foreach ($f in $newFiles) {
  $target = Join-Path $project $f.Rel
  New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null
  Copy-Item -Path $f.Source -Destination $target -Force
}
Set-Content -Path $lastFile -Value $stamp
Get-ChildItem -Path $project -Filter *.ps1 -File | Unblock-File -ErrorAction SilentlyContinue

# Keep backups out of git
$gitignore = Join-Path $project '.gitignore'
if ((Test-Path $gitignore) -and -not (Select-String -Path $gitignore -Pattern '^backups' -Quiet)) {
  Add-Content -Path $gitignore -Value 'backups/'
}

# First time? Make the settings file from the example
$envFile = Join-Path $project 'web\.env.local'
$firstTime = $false
if (-not (Test-Path $envFile) -and (Test-Path (Join-Path $project 'web\.env.example'))) {
  Copy-Item (Join-Path $project 'web\.env.example') $envFile
  $firstTime = $true
  Say '  Made web\.env.local for your Firebase settings. Open it in VS Code and fill it in.' 'Yellow'
}
$rc = Get-Content (Join-Path $project '.firebaserc') -Raw -ErrorAction SilentlyContinue
if ($rc -match 'YOUR-FIREBASE-PROJECT-ID') {
  $firstTime = $true
  Say '  Put your Firebase project id in .firebaserc (type it, do not paste).' 'Yellow'
}

# 8. New packages? (only when package.json changed or packages are missing)
if ($needInstall) {
  Say '  Installing website packages (this can take a minute)...' 'Gray'
  Push-Location (Join-Path $project 'web')
  npm install
  Pop-Location
} else {
  Say '  Website packages are up to date.' 'DarkGray'
}

Remove-Item $temp -Recurse -Force -ErrorAction SilentlyContinue

Say ''
Say '  DONE! The update is installed.' 'Green'
Say "  $replaced files replaced, $added new files added, $same unchanged." 'Green'
if ($replaced -gt 0) { Say "  Your old files are saved in: backups\$(Split-Path $backup -Leaf)" 'Gray' }
Say ''

if ($firstTime) {
  Say '  Fill in web\.env.local and .firebaserc first (see README.md), then run this again.' 'Yellow'
  Read-Host '  Press Enter to close'
  exit 0
}

# 9. Start the local site again in its own window
Start-Process powershell -ArgumentList '-NoExit', '-ExecutionPolicy', 'Bypass', '-Command', "`$host.UI.RawUI.WindowTitle = '$appName LOCAL SITE'; Set-Location '$project'; & '.\dev.ps1'"
Say "  A new window opened: $appName LOCAL SITE  ->  http://localhost:$webPort" 'White'
Say ''

# 10. Put it on the internet too?
$deploy = Read-Host '  Deploy this update to your live website now? (Y/N)'
if ($deploy -match '^\s*[yY]') {
  Start-Process powershell -ArgumentList '-NoExit', '-ExecutionPolicy', 'Bypass', '-Command', "`$host.UI.RawUI.WindowTitle = '$appName DEPLOY'; Set-Location '$project'; & '.\update.ps1'"
  Say "  A new window opened: $appName DEPLOY. It prints your live link when it's finished." 'White'
  Say '  (Only the website is redeployed, unless the LaTeX compiler code changed.)' 'Gray'
} else {
  Say '  Not deployed. Type  update  in VS Code (or run this again) when you are ready.' 'Gray'
}
Say ''
Read-Host '  Press Enter to close this window'
