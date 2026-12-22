# 🪶 TexNest — your own Overleaf

A full LaTeX editor in the browser: write, compile, preview, download and share LaTeX projects.

| Part | Tech | Where it runs |
|---|---|---|
| Web app (`web/`) | React + Vite + TypeScript + Tailwind + CodeMirror 6 | **Firebase Hosting** |
| Sign-in | Google + email/password | **Firebase Authentication** |
| Projects & text files | One doc per project and per file | **Cloud Firestore** |
| Images / binary files | Uploaded files | **Cloud Storage for Firebase** |
| LaTeX compiler (`compile-service/`) | Node + Express + full TeX Live (latexmk) | **Cloud Run** (Firebase Hosting sends `/api/**` to it) |

> **Why Cloud Run and not Cloud Functions?** A real LaTeX compiler (TeX Live) is about 5 GB and has to be installed on the machine. Cloud Functions can't do that, but a Cloud Run container can. Firebase Hosting connects to it with one rewrite in `firebase.json`, so it all sits behind your Firebase site.

## Features

- **Editor:** LaTeX syntax highlighting, line numbers, bracket matching, search/replace (Ctrl+F), undo per file, and Ctrl+/ to comment lines.
- **Autocomplete:** `\commands`, `\begin{env}` snippets, `\ref{}` → your labels, `\cite{}` → your .bib keys, and `\input{}` / `\includegraphics{}` → your files.
- **Formatting toolbar:** bold, italic, section, lists, equation, figure and table. Shortcuts: Ctrl+B and Ctrl+I.
- **Compile:** pdfLaTeX, XeLaTeX or LuaLaTeX, with BibTeX/Biber run automatically through latexmk. Compile with Ctrl+S, Ctrl+Enter, the Recompile button, or turn on **Auto compile**.
- **Live PDF preview:** zoom, page thumbnails and print come from the browser's PDF viewer.
- **Logs panel:** errors, warnings and bad boxes, with file and line. Click an error to jump to that line. You can also view the raw log.
- **Multi-file projects:** folders, `\input` / `\include`, uploading images and `.sty` / `.cls` / `.bib` files, rename/move, delete, and choosing the main file.
- **Autosave:** saves to Firestore 0.8 s after you stop typing, with an "All changes saved" indicator.
- **Downloads:** **PDF**, and the **source as a .zip**.
- **Dashboard:** project list, search, new project from **8 templates** (article, report/thesis, Beamer, CV, maths assignment, XeLaTeX, letter, blank), **upload a .zip** (for example, exported from Overleaf), copy, rename and delete.
- **Sharing:** invite people by email as editor or viewer. Shared projects update live for everyone.
- **History:** save named versions, preview old files, and restore a version.
- **Security:** Firestore and Storage rules restrict access to the owner and invited verified emails. The compile service checks the user's Firebase token and project access. Each compile runs in a temporary folder with a 60 s timeout, with shell-escape restricted and path traversal blocked.

---

## 🖥️ First-time setup, all from the VS Code terminal

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1
```

`setup.ps1` handles everything:
- installs Node, the Google Cloud CLI and the Firebase CLI, and signs you in
- creates the Firebase project and links billing
- creates the database and storage, and turns on email/password sign-in
- registers the web app and writes `.firebaserc` and `web\.env.local` for you
- installs the `update` / `dev` commands and deploys

It only opens the browser to add a bank card (if you have no billing account yet) and for the one click that enables Google sign-in. If it stops part-way, fix the error and run it again. Finished steps are skipped.

## 📦 Getting a new version from Claude

1. Download the new `texnest….zip` into **Downloads**.
2. Double-click **`Update_TexNest.bat`** in your texnest folder.
3. Press Enter to install the newest zip. It backs up your old files to `backups\` and keeps your settings (`web\.env.local`, `.firebaserc`). It runs `npm install` only if packages changed and restarts the local site in a new window.
4. Answer **Y** to also put it live on the internet.

## ⚡ Quick start: the `update` and `dev` commands

After the one-time Firebase setup in section 1, run this once in the project folder:

```powershell
powershell -ExecutionPolicy Bypass -File .\install-commands.ps1
```

Then close and reopen VS Code. From now on, in any terminal inside the project:

| Type | What happens |
|---|---|
| `update` | Builds and deploys the website and security rules. **Redeploys the LaTeX compiler only if its code changed.** Commits and pushes to git if the folder is a git repo. Prints your live link. |
| `update "fixed toolbar"` | Same, with that as the git commit message |
| `update -WebOnly` | Website only (fastest, about 1 min) |
| `update -Compiler` | Force a compiler rebuild |
| `dev` | Runs the site locally at http://localhost:5173, compiling through your deployed compiler. Stop with Ctrl+C. |

The **first** `update` also does all the Google Cloud setup: it enables the APIs, creates the image repository, gives permissions, and builds TeX Live, which takes 10–20 min. That means you can skip section 2 below. Sections 2–3 are the manual version, if you ever need it.

---

## 1. One-time setup (Windows, PowerShell)

Install these tools first:

1. **Node.js 20+** — https://nodejs.org
2. **Firebase CLI**
   ```powershell
   npm install -g firebase-tools
   firebase login
   ```
3. **Google Cloud CLI** (for Cloud Run) — https://cloud.google.com/sdk/docs/install. After installing, open a **new** PowerShell window:
   ```powershell
   gcloud auth login
   ```
4. *(Optional)* **Docker Desktop**, if you want to run the compiler on your own PC.

### Create the Firebase project

1. In https://console.firebase.google.com, click **Add project**.
2. **Upgrade to the Blaze (pay-as-you-go) plan.** Cloud Run and new Storage buckets require it. Small personal use normally stays inside the free tier. **Set a budget alert** (for example, R50) under *Usage and billing*.
3. **Build → Authentication → Sign-in method:** enable **Google** and **Email/Password**.
4. **Build → Firestore Database → Create database.** Production mode is fine, because the rules get deployed below.
5. **Build → Storage → Get started.**
6. **Project settings → General → Your apps → Web (</>):** register an app and copy the config values.

### Configure the code

```powershell
cd texnest

# 1) your project id
notepad .firebaserc            # replace YOUR-FIREBASE-PROJECT-ID

# 2) web config
cd web
copy .env.example .env.local
notepad .env.local             # paste the values from step 6
npm install
cd ..
```

---

## 2. Deploy the LaTeX compiler to Cloud Run

```powershell
cd compile-service
gcloud config set project YOUR-FIREBASE-PROJECT-ID

gcloud run deploy latex-compiler `
  --source . `
  --region us-central1 `
  --memory 2Gi --cpu 2 `
  --timeout 120 --concurrency 4 `
  --min-instances 0 --max-instances 3 `
  --allow-unauthenticated `
  --set-env-vars STORAGE_BUCKET=YOUR-FIREBASE-PROJECT-ID.firebasestorage.app
cd ..
```

- Get the bucket name from **Firebase console → Storage**. Older projects use `…appspot.com`.
- The **first build takes 10–20 min**, because it downloads the full TeX Live. Later deploys are faster.
- If it asks to enable APIs (Cloud Run, Cloud Build, Artifact Registry), answer **Y**.
- `--allow-unauthenticated` is required so Firebase Hosting can reach the service. The service still rejects any request without a valid Firebase login.
- If you get *permission denied* reading Firestore or Storage, give the Cloud Run service account access:
  ```powershell
  $PN = gcloud projects describe YOUR-FIREBASE-PROJECT-ID --format="value(projectNumber)"
  gcloud projects add-iam-policy-binding YOUR-FIREBASE-PROJECT-ID --member="serviceAccount:$PN-compute@developer.gserviceaccount.com" --role="roles/datastore.user"
  gcloud projects add-iam-policy-binding YOUR-FIREBASE-PROJECT-ID --member="serviceAccount:$PN-compute@developer.gserviceaccount.com" --role="roles/storage.objectViewer"
  ```

> Want a smaller, faster-starting image? In `compile-service/Dockerfile`, change `texlive/texlive:latest` to `texlive/texlive:latest-medium`. Some rarer packages will then be missing.

> If you change the region, also change it in `firebase.json` → `rewrites` → `"region"`.

---

## 3. Deploy the website, rules and storage rules

```powershell
firebase deploy
```

This builds `web/` and deploys Hosting, Firestore rules and Storage rules. If it asks to let Storage rules read Firestore, answer **Y**. This is needed because the Storage rules check project membership.

Then open `https://YOUR-FIREBASE-PROJECT-ID.web.app`. 🎉

Later deploys:
```powershell
firebase deploy --only hosting                          # just the website
cd compile-service; gcloud run deploy latex-compiler --source . --region us-central1; cd ..   # just the compiler
```

*Optional:* the **Copy project** button downloads images in the browser, which needs CORS on the bucket. Edit `cors.json` with your project id, then run:
```powershell
gcloud storage buckets update gs://YOUR-BUCKET --cors-file=cors.json
```

---

## 4. Local development

```powershell
cd web
npm run dev        # http://localhost:5173
```

`/api/*` requests are proxied to whatever `API_PROXY_TARGET` is set to in `web/.env.local`:

- **Easiest:** set it to your Cloud Run URL, printed by `gcloud run deploy`, for example `https://latex-compiler-xxxx-uc.a.run.app`.
- **Fully local compiler (Docker):**
  ```powershell
  cd compile-service
  docker build -t texnest-compiler .
  gcloud auth application-default login
  docker run -p 8080:8080 -e STORAGE_BUCKET=YOUR-BUCKET -e GOOGLE_CLOUD_PROJECT=YOUR-FIREBASE-PROJECT-ID `
    -v "$env:APPDATA\gcloud:/home/compiler/.config/gcloud" texnest-compiler
  ```
  Then use `API_PROXY_TARGET=http://localhost:8080`.

**Firebase emulators** (needs Java 11+): run `firebase emulators:start` and set `VITE_USE_EMULATORS=true` in `.env.local`. This tests login, the database and storage without touching the real project.

Test the compiler on its own (needs TeX installed, e.g. MiKTeX + Perl, or WSL with `sudo apt install texlive-full latexmk`):
```powershell
cd compile-service; npm install; npm test
```

---

## 🔤 Fonts

The compiler has every font in full TeX Live, plus the packages in `compile-service/fonts.txt`. Pick XeLaTeX or LuaLaTeX and use any of them by name: `\setmainfont{Montserrat}`.

- **Microsoft and Apple fonts** (Arial, Calibri, Times New Roman, Georgia...) can't be installed on the server, so asking for one uses a free look-alike. The list is in `compile-service/setup-fonts.js`.
- **Missing font?** TexNest asks "Download and add it?". Say yes and it fetches the font from Google Fonts, saves it in Storage under `fonts/` for every project, and recompiles.
- **Build a font into the compiler:** add a line to `fonts.txt`, then run `update`.
- **Use your own font file in one project:** upload the `.ttf` or `.otf` next to `main.tex`, then `\setmainfont{MyFont.ttf}`.

---

## Project structure

```
texnest/
├─ firebase.json            Hosting + /api → Cloud Run rewrite, emulators
├─ firestore.rules          who can read/write projects, files, versions
├─ storage.rules            who can read/upload images (checks Firestore)
├─ cors.json                optional bucket CORS (for "Copy project")
├─ compile-service/         Cloud Run LaTeX compiler
│  ├─ Dockerfile            TeX Live + Node + fonts
│  ├─ shared-fonts.js       fonts added from the website (Google Fonts -> Storage)
│  ├─ fonts.txt             extra font packages to install
│  ├─ setup-fonts.js        font lookup + stand-ins for Arial, Calibri...
│  ├─ server.js             /api/compile, /api/zip, /api/health (auth + access checks)
│  ├─ latex.js              latexmk runner (engines, timeout, logs, safe paths)
│  └─ test-compile.js       local test
└─ web/                     React app
   └─ src/
      ├─ pages/             Login, Dashboard, Editor
      ├─ components/        CodeEditor, FileTree, LogPanel, SplitPane, ShareModal, HistoryModal, Modal
      └─ lib/               firebase, auth, projects (Firestore/Storage), api, logParser,
                            latexCompletions, templates, zipImport, types
```

## Data model (Firestore)

```
projects/{projectId}
  name, ownerId, ownerEmail, engine, mainFile, createdAt, updatedAt
  memberEmails[]   everyone with access (lower-case, includes owner)
  editorEmails[]   who can edit
  files/{fileId}     path, kind: "text" | "binary", content (text) | storagePath (binary), size
  versions/{id}      label, createdBy, createdAt, files: [{path, content}]
```

Text files live in Firestore (limit about 1 MB each). Images and other binaries live in Storage at `projects/{projectId}/files/{fileId}`.

## Ideas for v2 (what Overleaf has that this doesn't yet)

- **True real-time co-editing** of the *same* file, with cursors. Today, edits sync live, but two people typing in one file at the same moment is "last save wins." Add **Yjs** + `y-codemirror.next` with a WebSocket server on Cloud Run, or the `y-fire` Firestore provider.
- **SyncTeX** (click in the PDF → jump to source). The compile already writes `.synctex.gz`. Return it and use **pdf.js** instead of the iframe viewer.
- **Track changes and comments.**
- **Spell-check**, a word count, and a visual (rich-text) editor mode.
- **Git / GitHub sync and Dropbox**, plus **compile caching** by keeping a warm folder per project for faster compiles.
- **Shell escape** (for `minted`), enabled only for trusted users. It's off on purpose.
