// TexNest compile service — runs on Cloud Run, reached through Firebase Hosting at /api/**
import express from 'express';
import archiver from 'archiver';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { installFont, syncSharedFonts } from './shared-fonts.js';
import { compileLatex, ENGINES, safeRelativePath } from './latex.js';

initializeApp({ storageBucket: process.env.STORAGE_BUCKET });
const db = getFirestore();
const bucket = getStorage().bucket();

const app = express();
app.use(express.json({ limit: '2mb' }));

// Allow local Vite dev server to call this directly if you don't use the proxy
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && /^http:\/\/localhost:\d+$/.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

/** Verify the Firebase ID token sent by the web app. */
async function requireUser(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Not signed in' });
  try {
    req.user = await getAuth().verifyIdToken(token);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session — sign in again' });
  }
}

/** Load a project and check the caller may read it (same logic as firestore.rules). */
async function loadProjectFor(user, projectId, { needEdit = false } = {}) {
  if (typeof projectId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(projectId)) {
    const e = new Error('Bad project id');
    e.status = 400;
    throw e;
  }
  const snap = await db.collection('projects').doc(projectId).get();
  if (!snap.exists) {
    const e = new Error('Project not found');
    e.status = 404;
    throw e;
  }
  const p = snap.data();
  const email = (user.email || '').toLowerCase();
  const emails = needEdit ? p.editorEmails : p.memberEmails;
  const allowed = p.ownerId === user.uid || (user.email_verified && (emails || []).includes(email));
  if (!allowed) {
    const e = new Error('You do not have access to this project');
    e.status = 403;
    throw e;
  }
  return p;
}

/** Fetch every file in the project (text from Firestore, binaries from Storage). */
async function loadFiles(projectId) {
  const snap = await db.collection('projects').doc(projectId).collection('files').get();
  return Promise.all(
    snap.docs.map(async (d) => {
      const f = d.data();
      const filePath = safeRelativePath(f.path);
      if (f.kind === 'binary') {
        const [buf] = await bucket.file(f.storagePath).download();
        return { path: filePath, content: buf };
      }
      return { path: filePath, content: f.content ?? '' };
    }),
  );
}

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// ---------------------------------------------------------------------------
// Recruiter demo: /demo?code=... on the website calls this. If the code matches
// the one saved in Firestore (_config/recruiter, written by your installer),
// the demo account's old projects are wiped and a sign-in token is returned,
// so every recruiter starts clean and never sees a login page.
// ---------------------------------------------------------------------------
const DEMO_UID = 'recruiter-demo';
const DEMO_EMAIL = 'recruiter-demo@texnest.app';
const demoHits = new Map();
const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

app.post('/api/demo-login', async (req, res) => {
  try {
    const ip = req.headers['x-forwarded-for'] || req.ip || 'x';
    const now = Date.now();
    const hits = (demoHits.get(ip) || []).filter((t) => now - t < 10 * 60_000);
    hits.push(now);
    demoHits.set(ip, hits);
    if (hits.length > 10) return res.status(429).json({ error: 'Too many tries. Wait a few minutes.' });

    const cfg = await db.collection('_config').doc('recruiter').get();
    const expected = cfg.exists ? norm(cfg.data().code) : '';
    if (!expected || norm(req.body?.code) !== expected) return res.status(401).json({ error: 'This demo link has expired.' });

    const auth = getAuth();
    try {
      await auth.getUser(DEMO_UID);
    } catch {
      await auth.createUser({ uid: DEMO_UID, email: DEMO_EMAIL, emailVerified: true, displayName: 'Recruiter demo' });
    }
    // fresh start: remove the demo account's projects (and their files/versions)
    const old = await db.collection('projects').where('ownerId', '==', DEMO_UID).get();
    for (const d of old.docs) await db.recursiveDelete(d.ref);
    await bucket.deleteFiles({ prefix: `projects-demo/${DEMO_UID}/`, force: true }).catch(() => {});

    const token = await auth.createCustomToken(DEMO_UID, { demo: true });
    res.json({ token });
  } catch (e) {
    console.error('demo-login failed', e);
    res.status(500).json({ error: 'The demo could not start. Please try again in a minute.' });
  }
});

app.post('/api/compile', requireUser, async (req, res) => {
  try {
    const { projectId } = req.body || {};
    const project = await loadProjectFor(req.user, projectId);
    const engine = ENGINES[req.body.engine] ? req.body.engine : project.engine || 'pdflatex';
    const mainFile = req.body.mainFile || project.mainFile || 'main.tex';
    const files = await loadFiles(projectId);
    if (!files.some((f) => f.path === mainFile)) {
      return res.status(400).json({ error: `Main file "${mainFile}" does not exist` });
    }
    // Fonts people added from the website. A Storage hiccup must not stop the compile.
    const fontDir = await syncSharedFonts(bucket).catch((e) => {
      console.error('Could not load added fonts:', e.message);
      return '';
    });
    const result = await compileLatex(files, { mainFile, engine, fontDir });
    res.json({
      status: result.status,
      log: result.log,
      durationMs: result.durationMs,
      pdf: result.pdf ? result.pdf.toString('base64') : null,
    });
  } catch (err) {
    console.error(err);
    res.status(err.status || 500).json({ error: err.message || 'Compile failed' });
  }
});

// Download a missing font from Google Fonts and add it to TexNest for every project
app.post('/api/fonts', requireUser, async (req, res) => {
  try {
    const { projectId, name } = req.body || {};
    await loadProjectFor(req.user, projectId, { needEdit: true });
    res.json(await installFont(bucket, name));
  } catch (err) {
    console.error(err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'The font could not be saved. Run  update -Compiler  once, then try again.' });
  }
});

app.get('/api/zip', requireUser, async (req, res) => {
  try {
    const project = await loadProjectFor(req.user, req.query.projectId);
    const files = await loadFiles(req.query.projectId);
    const name = (project.name || 'project').replace(/[^\w\- ]+/g, '').trim() || 'project';
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${name}.zip"`);
    const zip = archiver('zip', { zlib: { level: 9 } });
    zip.on('error', (e) => res.destroy(e));
    zip.pipe(res);
    for (const f of files) zip.append(f.content, { name: f.path });
    await zip.finalize();
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.status(err.status || 500).json({ error: err.message });
  }
});

const port = process.env.PORT || 8080;
app.listen(port, () => console.log(`TexNest compile service listening on :${port}`));
