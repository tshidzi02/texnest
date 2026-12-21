# ===========================================================================
#  TexNest - FIRST-TIME SETUP, all from the VS Code terminal.
#
#      powershell -ExecutionPolicy Bypass -File .\setup.ps1
#
#  It does everything the Firebase website would make you click through:
#   1. installs Node.js, Google Cloud CLI and Firebase CLI (if missing)
#   2. signs you in
#   3. creates the Firebase project and writes .firebaserc
#   4. links billing (Blaze)
#   5. switches on the Google Cloud services
#   6. creates the database (Firestore) and file storage
#   7. turns on email/password sign-in (+ helps you turn on Google sign-in)
#   8. registers the web app and writes web\.env.local for you
#   9. installs packages + the 'update' / 'dev' commands
#  10. deploys everything
#
#  Safe to run again: every step checks whether it's already done and skips it.
#  The only browser moments: adding a bank card (if you have no billing
#  account yet) and one click to enable Google sign-in.
# ===========================================================================
param(
    [string]$ProjectId = "",
    [string]$Region = "us-central1"
)

$ErrorActionPreference = "Continue"
$Root = $PSScriptRoot
Set-Location $Root
$FirestoreLocation = "nam5"   # US multi-region, close to the Cloud Run compiler

function Say($text, $color = "Cyan") { Write-Host ""; Write-Host "==> $text" -ForegroundColor $color }
function Info($text) { Write-Host "    $text" -ForegroundColor Gray }
function Ok($text) { Write-Host "    OK  $text" -ForegroundColor Green }
function Warn($text) { Write-Host "    !   $text" -ForegroundColor Yellow }
function Fail($text) {
    Write-Host ""
    Write-Host "X  $text" -ForegroundColor Red
    Write-Host "   Fix that, then run setup again - finished steps are skipped." -ForegroundColor Red
    Set-Location $Root
    exit 1
}
function Has($exe) { return [bool](Get-Command $exe -ErrorAction SilentlyContinue) }
function Write-NoBom($path, $text) { [System.IO.File]::WriteAllText($path, $text) }  # UTF-8, no hidden BOM
function Wait-User($text) { Write-Host ""; Read-Host "    $text  (press Enter when done)" | Out-Null }

function Refresh-Path {
    $machine = [Environment]::GetEnvironmentVariable("Path", "Machine")
    $user = [Environment]::GetEnvironmentVariable("Path", "User")
    $extra = @(
        (Join-Path $env:APPDATA "npm"),
        (Join-Path $env:LOCALAPPDATA "Google\Cloud SDK\google-cloud-sdk\bin"),
        "${env:ProgramFiles(x86)}\Google\Cloud SDK\google-cloud-sdk\bin",
        "$env:ProgramFiles\Google\Cloud SDK\google-cloud-sdk\bin",
        "$env:ProgramFiles\nodejs"
    ) | Where-Object { $_ -and (Test-Path $_) }
    $env:Path = (@($machine, $user) + $extra) -join ";"
}

# Call a Google REST API with your gcloud login
function Google-Api($method, $url, $body = $null) {
    $token = (gcloud auth print-access-token 2>$null)
    if (-not $token) { throw "Could not get a gcloud access token" }
    $headers = @{ Authorization = "Bearer $($token.Trim())"; "x-goog-user-project" = $ProjectId }
    $params = @{ Method = $method; Uri = $url; Headers = $headers; ContentType = "application/json" }
    if ($null -ne $body) { $params.Body = ($body | ConvertTo-Json -Depth 10) }
    return Invoke-RestMethod @params
}
function Api-Error($err) {
    if ($err.ErrorDetails -and $err.ErrorDetails.Message) { return $err.ErrorDetails.Message }
    return $err.Exception.Message
}

Write-Host ""
Write-Host "  TEXNEST FIRST-TIME SETUP" -ForegroundColor Magenta
Write-Host "  ------------------------" -ForegroundColor Magenta

# ---------------------------------------------------------------------------
Say "1/10  Tools"
Refresh-Path
if (-not (Has "node")) {
    if (-not (Has "winget")) { Fail "Node.js is missing and winget isn't available. Install Node from https://nodejs.org" }
    Info "Installing Node.js..."
    winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
    Refresh-Path
}
if (-not (Has "node")) { Fail "Node.js still not found. Close VS Code completely, reopen it, and run setup again." }
Ok "Node.js $(node -v)"

if (-not (Has "gcloud")) {
    if (-not (Has "winget")) { Fail "Google Cloud CLI is missing. Install it from https://cloud.google.com/sdk/docs/install" }
    Info "Installing Google Cloud CLI (a few minutes)..."
    winget install -e --id Google.CloudSDK --accept-package-agreements --accept-source-agreements
    Refresh-Path
}
if (-not (Has "gcloud")) { Fail "gcloud still not found. Close VS Code completely, reopen it, and run setup again." }
Ok "Google Cloud CLI"

if (-not (Has "firebase")) {
    Info "Installing Firebase CLI..."
    npm install -g firebase-tools
    Refresh-Path
}
if (-not (Has "firebase")) { Fail "firebase still not found. Close VS Code completely, reopen it, and run setup again." }
Ok "Firebase CLI $(firebase --version)"

# ---------------------------------------------------------------------------
Say "2/10  Signing in (a browser tab may open - pick your Google account)"
$account = gcloud auth list --filter "status:ACTIVE" --format "value(account)" 2>$null
if (-not $account) {
    gcloud auth login
    $account = gcloud auth list --filter "status:ACTIVE" --format "value(account)" 2>$null
}
if (-not $account) { Fail "gcloud sign-in didn't complete." }
Ok "gcloud: $account"
firebase login
if ($LASTEXITCODE -ne 0) { Fail "Firebase sign-in didn't complete." }

# ---------------------------------------------------------------------------
Say "3/10  Firebase project"
$rcPath = Join-Path $Root ".firebaserc"
if (-not $ProjectId -and (Test-Path $rcPath)) {
    try {
        $existing = (Get-Content $rcPath -Raw | ConvertFrom-Json).projects.default
        if ($existing -and $existing -notlike "YOUR-*") { $ProjectId = $existing }
    } catch { }
}

$projectReady = $false
if ($ProjectId) {
    gcloud projects describe $ProjectId --format "value(projectId)" 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { $projectReady = $true; Ok "Using existing project $ProjectId" }
}

while (-not $projectReady) {
    $suggest = "texnest-" + (Get-Random -Minimum 1000 -Maximum 9999)
    Write-Host ""
    Write-Host "    Choose a project ID: lowercase letters, numbers and dashes, 6-30 characters." -ForegroundColor White
    Write-Host "    Your website will be https://<id>.web.app" -ForegroundColor White
    $answer = Read-Host "    Project ID (Enter = $suggest)"
    $ProjectId = if ($answer.Trim()) { $answer.Trim().ToLower() } else { $suggest }
    if ($ProjectId -notmatch '^[a-z][a-z0-9-]{4,28}[a-z0-9]$') { Warn "That ID isn't allowed. Try again."; continue }

    Info "Creating $ProjectId ..."
    firebase projects:create $ProjectId --display-name "TexNest"
    if ($LASTEXITCODE -eq 0) { $projectReady = $true; Ok "Created $ProjectId"; break }

    Warn "Creating the project failed (scroll up for the reason)."
    Write-Host "    Common causes: the ID is taken (pick another), or you've never used Firebase" -ForegroundColor Yellow
    Write-Host "    and need to accept its terms once. Opening the Firebase console for that..." -ForegroundColor Yellow
    Start-Process "https://console.firebase.google.com/"
    Wait-User "Accept the terms if asked (you don't need to create anything there)"
}

Write-NoBom $rcPath "{`n  `"projects`": {`n    `"default`": `"$ProjectId`"`n  }`n}`n"
Ok ".firebaserc written"
gcloud config set project $ProjectId --quiet 2>$null | Out-Null

# ---------------------------------------------------------------------------
Say "4/10  Billing (Blaze plan - needed for the LaTeX compiler)"
$billingOn = gcloud billing projects describe $ProjectId --format "value(billingEnabled)" 2>$null
while ("$billingOn".Trim() -ne "True") {
    $accounts = @(gcloud billing accounts list --filter "open=true" --format "value(name,displayName)" 2>$null | Where-Object { $_ })
    if ($accounts.Count -eq 0) {
        Warn "You don't have a billing account yet. Opening the page to add one (card needed)."
        Info "Small personal use normally stays inside the free tier."
        Start-Process "https://console.cloud.google.com/billing/create"
        Wait-User "Finish creating the billing account in the browser"
        continue
    }
    $pickIndex = 0
    if ($accounts.Count -gt 1) {
        for ($i = 0; $i -lt $accounts.Count; $i++) { Write-Host ("    [{0}] {1}" -f ($i + 1), $accounts[$i]) }
        $p = Read-Host "    Which billing account? (Enter = 1)"
        if ($p -match '^\d+$' -and [int]$p -ge 1 -and [int]$p -le $accounts.Count) { $pickIndex = [int]$p - 1 }
    }
    $accountId = ($accounts[$pickIndex] -split '\s+')[0] -replace '^billingAccounts/', ''
    Info "Linking billing account $accountId ..."
    gcloud billing projects link $ProjectId --billing-account $accountId
    $billingOn = gcloud billing projects describe $ProjectId --format "value(billingEnabled)" 2>$null
    if ("$billingOn".Trim() -ne "True") {
        Warn "Linking didn't work (scroll up). Opening the billing page for this project."
        Start-Process "https://console.cloud.google.com/billing/linkedaccount?project=$ProjectId"
        Wait-User "Link a billing account to $ProjectId"
        $billingOn = gcloud billing projects describe $ProjectId --format "value(billingEnabled)" 2>$null
    }
}
Ok "Billing is on"
Info "Tip: set a spending alert (e.g. R50) at https://console.cloud.google.com/billing/budgets"

# ---------------------------------------------------------------------------
Say "5/10  Switching on Google Cloud services (about a minute)"
gcloud services enable `
    firebase.googleapis.com firestore.googleapis.com firebasestorage.googleapis.com storage.googleapis.com `
    identitytoolkit.googleapis.com firebasehosting.googleapis.com firebaserules.googleapis.com `
    run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com --project $ProjectId
if ($LASTEXITCODE -ne 0) { Fail "Enabling services failed (scroll up for the reason)." }
Ok "Services enabled"

# ---------------------------------------------------------------------------
Say "6/10  Database (Firestore) and file storage"
gcloud firestore databases describe --database "(default)" --project $ProjectId --format "value(name)" 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    gcloud firestore databases create --database "(default)" --location $FirestoreLocation --type firestore-native --project $ProjectId
    if ($LASTEXITCODE -ne 0) { Fail "Creating the Firestore database failed." }
}
Ok "Firestore database"

$Bucket = "$ProjectId.firebasestorage.app"
gcloud storage buckets describe "gs://$Bucket" --format "value(name)" 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    try {
        Google-Api "POST" "https://firebasestorage.googleapis.com/v1alpha/projects/$ProjectId/defaultBucket" @{ location = $Region.ToUpper() } | Out-Null
    } catch {
        Warn ("Couldn't create storage automatically: " + (Api-Error $_))
    }
    Start-Sleep -Seconds 3
    gcloud storage buckets describe "gs://$Bucket" --format "value(name)" 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Warn "Opening the Storage page - click 'Get started', keep the defaults, and choose location US-CENTRAL1."
        Start-Process "https://console.firebase.google.com/project/$ProjectId/storage"
        Wait-User "Create the default Storage bucket"
        # Older projects use .appspot.com
        gcloud storage buckets describe "gs://$Bucket" --format "value(name)" 2>$null | Out-Null
        if ($LASTEXITCODE -ne 0) { $Bucket = "$ProjectId.appspot.com" }
    }
}
Ok "Storage bucket: $Bucket"

# ---------------------------------------------------------------------------
Say "7/10  Sign-in methods"
$authBody = @{
    signIn = @{ email = @{ enabled = $true; passwordRequired = $true } }
    authorizedDomains = @("localhost", "$ProjectId.firebaseapp.com", "$ProjectId.web.app")
}
$authUrl = "https://identitytoolkit.googleapis.com/admin/v2/projects/$ProjectId/config?updateMask=signIn.email,authorizedDomains"
$authOk = $false
try {
    Google-Api "PATCH" $authUrl $authBody | Out-Null
    $authOk = $true
} catch {
    $msg = Api-Error $_
    if ($msg -match "CONFIGURATION_NOT_FOUND|not found|NOT_FOUND") {
        try {
            Google-Api "POST" "https://identitytoolkit.googleapis.com/v2/projects/$ProjectId/identityPlatform:initializeAuth" @{} | Out-Null
            Start-Sleep -Seconds 3
            Google-Api "PATCH" $authUrl $authBody | Out-Null
            $authOk = $true
        } catch { Warn ("Auto setup of sign-in failed: " + (Api-Error $_)) }
    } else { Warn "Auto setup of sign-in failed: $msg" }
}
if ($authOk) { Ok "Email/password sign-in is on" }

Write-Host ""
Write-Host "    Google sign-in needs ONE click in the browser (Google doesn't allow it from the terminal):" -ForegroundColor White
if ($authOk) {
    Write-Host "      Sign-in method -> Add new provider -> Google -> Enable -> pick your email -> Save" -ForegroundColor White
} else {
    Write-Host "      Get started -> Email/Password -> Enable -> Save, then Add new provider -> Google -> Enable -> Save" -ForegroundColor White
}
$g = Read-Host "    Open that page now? (Y = open, S = skip; email/password login still works)"
if ($g -notmatch '^\s*[sS]') {
    Start-Process "https://console.firebase.google.com/project/$ProjectId/authentication/providers"
    Wait-User "Enable Google (and Email/Password if it isn't on yet)"
}

# ---------------------------------------------------------------------------
Say "8/10  Registering the web app and writing web\.env.local"
$appId = $null
$listJson = firebase apps:list WEB --project $ProjectId --json 2>$null | Out-String
try {
    $apps = @(($listJson | ConvertFrom-Json).result)
    $found = $apps | Where-Object { $_.appId } | Select-Object -First 1
    if ($found) { $appId = $found.appId }
} catch { }
if (-not $appId) {
    $createJson = firebase apps:create WEB "TexNest" --project $ProjectId --json 2>$null | Out-String
    try { $appId = ($createJson | ConvertFrom-Json).result.appId } catch { }
}
if (-not $appId) { Fail "Couldn't register the web app. Run: firebase apps:create WEB TexNest --project $ProjectId" }
Ok "Web app $appId"

$cfgJson = firebase apps:sdkconfig WEB $appId --project $ProjectId --json 2>$null | Out-String
$cfg = $null
try {
    $res = ($cfgJson | ConvertFrom-Json).result
    if ($res.sdkConfig) { $cfg = $res.sdkConfig }
    elseif ($res.fileContents) {
        $txt = $res.fileContents
        $cfg = [pscustomobject]@{}
        foreach ($k in "apiKey", "authDomain", "projectId", "storageBucket", "messagingSenderId", "appId") {
            if ($txt -match "[`"']?$k[`"']?\s*:\s*[`"']([^`"']+)[`"']") { $cfg | Add-Member -NotePropertyName $k -NotePropertyValue $Matches[1] }
        }
    }
} catch { }
if (-not $cfg -or -not $cfg.apiKey) { Fail "Couldn't read the web app config. Run: firebase apps:sdkconfig WEB $appId" }

$bucketForWeb = if ($cfg.storageBucket) { $cfg.storageBucket } else { $Bucket }
$envText = @"
VITE_FIREBASE_API_KEY=$($cfg.apiKey)
VITE_FIREBASE_AUTH_DOMAIN=$($cfg.authDomain)
VITE_FIREBASE_PROJECT_ID=$ProjectId
VITE_FIREBASE_STORAGE_BUCKET=$bucketForWeb
VITE_FIREBASE_MESSAGING_SENDER_ID=$($cfg.messagingSenderId)
VITE_FIREBASE_APP_ID=$($cfg.appId)

# Where 'dev' sends /api requests (dev.ps1 fills in your Cloud Run URL automatically)
API_PROXY_TARGET=http://localhost:8080

VITE_USE_EMULATORS=false
"@
Write-NoBom (Join-Path $Root "web\.env.local") ($envText -replace "`r`n", "`n")
Ok "web\.env.local written"

# ---------------------------------------------------------------------------
Say "9/10  Packages and the 'update' / 'dev' commands"
if (-not (Test-Path (Join-Path $Root "web\node_modules"))) {
    npm --prefix web install
    if ($LASTEXITCODE -ne 0) { Fail "npm install failed." }
}
Ok "Website packages installed"
& (Join-Path $Root "install-commands.ps1")

# ---------------------------------------------------------------------------
Say "10/10  Deploy"
$d = Read-Host "    Deploy now? First time takes 10-20 min (builds the LaTeX compiler). (Y/N, Enter = Y)"
if ($d -match '^\s*[nN]') {
    Write-Host ""
    Write-Host "Setup finished. Deploy any time by typing:  update" -ForegroundColor Green
    exit 0
}
& (Join-Path $Root "update.ps1") -NoGit
