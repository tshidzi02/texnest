// Calls to the compile service (Cloud Run, mounted at /api by Firebase Hosting)
import { auth } from './firebase';
import type { Engine } from './types';

export type CompileStatus = 'success' | 'partial' | 'failure' | 'timeout';
export interface CompileResult {
  status: CompileStatus;
  log: string;
  durationMs: number;
  pdf: Blob | null;
}

async function authHeader() {
  const user = auth.currentUser;
  if (!user) throw new Error('Not signed in');
  return { Authorization: `Bearer ${await user.getIdToken()}` };
}

async function readError(res: Response) {
  if (res.status === 502 || res.status === 503 || res.status === 504) {
    return `${res.status}: the compiler took longer than 60 s or crashed. Try Recompile once more (a cold start is slower). If it keeps happening, switch to XeLaTeX, or look for an endless loop or a huge image.`;
  }
  try {
    const j = await res.json();
    return j.error || res.statusText;
  } catch {
    return `${res.status} ${res.statusText} — is the compile service running?`;
  }
}

export async function compileProject(projectId: string, opts: { engine?: Engine; mainFile?: string } = {}): Promise<CompileResult> {
  const res = await fetch('/api/compile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
    body: JSON.stringify({ projectId, ...opts }),
  });
  if (!res.ok) throw new Error(await readError(res));
  const data = await res.json();
  let pdf: Blob | null = null;
  if (data.pdf) {
    const bytes = Uint8Array.from(atob(data.pdf), (c) => c.charCodeAt(0));
    pdf = new Blob([bytes], { type: 'application/pdf' });
  }
  return { status: data.status, log: data.log, durationMs: data.durationMs, pdf };
}

/** Ask the server to download a font from Google Fonts and add it for every project. */
export async function addFont(projectId: string, name: string): Promise<void> {
  const res = await fetch('/api/fonts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
    body: JSON.stringify({ projectId, name }),
  });
  if (!res.ok) throw new Error(await readError(res));
}

export async function downloadSourceZip(projectId: string, name: string) {
  const res = await fetch(`/api/zip?projectId=${encodeURIComponent(projectId)}`, { headers: await authHeader() });
  if (!res.ok) throw new Error(await readError(res));
  saveBlob(await res.blob(), `${name}.zip`);
}

export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
