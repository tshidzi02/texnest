# ===========================================================================
#  TexNest - one-command deploy.   Just type:   update
#
#  update                  -> build + deploy website, rules; redeploys the
#                             LaTeX compiler ONLY if its code changed
#  update "fixed toolbar"  -> same, and uses that as the git commit message
#  update -Compiler        -> force a compiler redeploy too
#  update -WebOnly         -> website only (fastest)
#  update -NoGit           -> skip git commit/push
#
#  First run does the one-time Google Cloud setup automatically.
# ===========================================================================
param(
    [Parameter(Position = 0)] [string]$Message = "",
    [switch]$Compiler,
    [switch]$WebOnly,
    [switch]$NoGit
)

# ---- settings (change if you want) ----------------------------------------
$Region      = "us-central1"      # must match "region" in firebase.json
$ServiceName = "latex-compiler"   # must match "serviceId" in firebase.json
$RepoName    = "texnest"          # Artifact Registry folder for the Docker image
# ---------------------------------------------------------------------------

$ErrorActionPreference = "Continue"
$Root = $PSScriptRoot
Set-Location $Root
$started = Get-Date

function Say($text, $color = "Cyan") { Write-Host ""; Write-Host "==> $text" -ForegroundColor $color }
function Fail($text) {
    Write-Host ""
    Write-Host "X  $text" -ForegroundColor Red
    Set-Location $Root
    exit 1
}
# Run a native command; stop the script if it fails
function Run([string]$what, [scriptblock]$cmd) {
    & $cmd
    if ($LASTEXITCODE -ne 0) { Fail "$what failed (exit code $LASTEXITCODE). Scroll up for the red error." }
}
function Has($exe) { return [bool](Get-Command $exe -ErrorAction SilentlyContinue) }

# ---- 1. tools --------------------------------------------------------------
Say "Checking tools"
if (-not (Has "node"))     { Fail "Node.js not found. Install it from https://nodejs.org then reopen VS Code." }
if (-not (Has "npm"))      { Fail "npm not found. Reinstall Node.js." }
if (-not (Has "firebase")) {
    Write-Host "Installing Firebase CLI..."
    Run "Installing firebase-tools" { npm install -g firebase-tools }
}
$needCloud = -not $WebOnly
if ($needCloud -and -not (Has "gcloud")) {
    Fail ("gcloud not found. Install Google Cloud CLI: https://cloud.google.com/sdk/docs/install" +
          "  then FULLY close and reopen VS Code (not just the terminal).")
}

# ---- 2. project id + bucket -----------------------------------------------
try {
    $rc = Get-Content (Join-Path $Root ".firebaserc") -Raw | ConvertFrom-Json
    $ProjectId = $rc.projects.default
} catch { Fail ".firebaserc is not valid JSON. Delete it and create it again by typing (not pasting)." }
if (-not $ProjectId -or $ProjectId -like "YOUR-*") { Fail "Put your Firebase project id in .firebaserc first." }

$envFile = Join-Path $Root "web\.env.local"
if (-not (Test-Path $envFile)) { Fail "web\.env.local is missing. Copy web\.env.example to web\.env.local and fill it in." }
$Bucket = ""
foreach ($line in Get-Content $envFile) {
    if ($line -match '^\s*VITE_FIREBASE_STORAGE_BUCKET\s*=\s*(.+?)\s*$') { $Bucket = $Matches[1].Trim('"') }
    if ($line -match '^\s*VITE_USE_EMULATORS\s*=\s*true') {
        Fail "VITE_USE_EMULATORS=true in web\.env.local - set it to false before deploying."
    }
}
if (-not $Bucket) { Fail "VITE_FIREBASE_STORAGE_BUCKET is empty in web\.env.local." }
Write-Host "Project: $ProjectId   Bucket: $Bucket"

# ---- 3. dependencies ------------------------------------------------------
if (-not (Test-Path (Join-Path $Root "web\node_modules"))) {
    Say "Installing website packages (first time only)"
    Push-Location (Join-Path $Root "web")
    Run "npm install" { npm install }
    Pop-Location
}

# ---- 4. LaTeX compiler (Cloud Run) ----------------------------------------
$stateDir = Join-Path $Root ".deploy-state"
$hashFile = Join-Path $stateDir "compiler.hash"
New-Item -ItemType Directory -Force -Path $stateDir | Out-Null

if ($needCloud) {
    Run "Selecting gcloud project" { gcloud config set project $ProjectId --quiet }

    # Fingerprint of the compiler code, so we only rebuild when it changed
    $files = "Dockerfile", "package.json", "package-lock.json", "server.js", "latex.js", "shared-fonts.js", "fonts.txt", "setup-fonts.js" |
        ForEach-Object { Join-Path $Root "compile-service\$_" } | Where-Object { Test-Path $_ }
    $newHash = ($files | ForEach-Object { (Get-FileHash $_ -Algorithm SHA256).Hash }) -join ""
    $oldHash = if (Test-Path $hashFile) { (Get-Content $hashFile -Raw).Trim() } else { "" }

    $existing = gcloud run services describe $ServiceName --region $Region --format "value(status.url)" 2>$null
    $firstTime = -not $existing

    if ($firstTime) {
        Say "First deploy: switching on Google Cloud services (one time, ~1 min)"
        Run "Enabling APIs" { gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com firestore.googleapis.com storage.googleapis.com }

        gcloud artifacts repositories describe $RepoName --location $Region 2>$null | Out-Null
        if ($LASTEXITCODE -ne 0) {
            Run "Creating image repository" { gcloud artifacts repositories create $RepoName --repository-format=docker --location $Region --quiet }
        }

        # Let Cloud Run read Firestore + Storage
        $projectNumber = gcloud projects describe $ProjectId --format "value(projectNumber)"
        $sa = "serviceAccount:$projectNumber-compute@developer.gserviceaccount.com"
        foreach ($role in "roles/datastore.user", "roles/storage.objectViewer") {
            gcloud projects add-iam-policy-binding $ProjectId --member $sa --role $role --condition None --quiet | Out-Null
        }
    }

    if ($firstTime -or $Compiler -or ($newHash -ne $oldHash)) {
        $image = "$Region-docker.pkg.dev/$ProjectId/$RepoName/$($ServiceName):latest"
        Say "Building the LaTeX compiler image (first time 10-20 min, later ~2-5 min)" "Yellow"
        Push-Location (Join-Path $Root "compile-service")
        Run "Cloud Build" { gcloud builds submit --tag $image --timeout 3600s --quiet . }
        Pop-Location

        # Let the compiler save fonts you add from the website (this bucket only)
        $projectNumber = gcloud projects describe $ProjectId --format "value(projectNumber)"
        $sa = "serviceAccount:$projectNumber-compute@developer.gserviceaccount.com"
        gcloud storage buckets add-iam-policy-binding "gs://$Bucket" --member $sa --role "roles/storage.objectUser" --quiet | Out-Null
        if ($LASTEXITCODE -ne 0) { Write-Host "(Could not give the compiler permission to save fonts. Compiling still works, but 'Download and add' may fail.)" -ForegroundColor Yellow }

        Say "Deploying the compiler to Cloud Run"
        Run "Cloud Run deploy" {
            gcloud run deploy $ServiceName --image $image --region $Region `
                --memory 2Gi --cpu 2 --timeout 120 --concurrency 4 `
                --min-instances 0 --max-instances 3 `
                --allow-unauthenticated `
                --set-env-vars "STORAGE_BUCKET=$Bucket" --quiet
        }
        Set-Content -Path $hashFile -Value $newHash
    } else {
        Say "Compiler code unchanged - skipping Cloud Run (use 'update -Compiler' to force)" "DarkGray"
    }
}

# ---- 5. website + rules (Firebase) ----------------------------------------
Say "Building and deploying the website + security rules"
$targets = if ($WebOnly) { "hosting" } else { "hosting,firestore:rules,storage" }
Run "firebase deploy" { firebase deploy --only $targets --project $ProjectId }

# ---- 6. git (optional) ----------------------------------------------------
if (-not $NoGit -and (Has "git") -and (Test-Path (Join-Path $Root ".git"))) {
    $changes = git status --porcelain
    if ($changes) {
        if (-not $Message) { $Message = "update " + (Get-Date -Format "yyyy-MM-dd HH:mm") }
        Say "Saving to git: $Message"
        git add -A
        git commit -m $Message | Out-Null
        $remote = git remote
        if ($remote) {
            git push
            if ($LASTEXITCODE -ne 0) { Write-Host "(git push failed - your deploy still worked)" -ForegroundColor Yellow }
        }
    }
}

# ---- done -----------------------------------------------------------------
$mins = [math]::Round(((Get-Date) - $started).TotalMinutes, 1)
Write-Host ""
Write-Host "Done in $mins min.  Live at: https://$ProjectId.web.app" -ForegroundColor Green
Write-Host "(Hard-refresh with Ctrl+Shift+R if you still see the old version.)" -ForegroundColor DarkGray
Set-Location $Root
