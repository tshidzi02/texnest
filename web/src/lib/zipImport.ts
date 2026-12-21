// Import a .zip (e.g. downloaded from Overleaf) into a list of project files.
import JSZip from 'jszip';
import { isTextPath, type NewFile } from './types';

export async function readZip(file: File): Promise<{ files: NewFile[]; mainFile: string }> {
  const zip = await JSZip.loadAsync(file);
  let entries = Object.values(zip.files).filter(
    (e) => !e.dir && !e.name.startsWith('__MACOSX/') && !e.name.split('/').pop()!.startsWith('.DS_Store'),
  );

  // If everything sits inside one top-level folder, strip it.
  const tops = new Set(entries.map((e) => e.name.split('/')[0]));
  const strip = tops.size === 1 && entries.every((e) => e.name.includes('/')) ? [...tops][0] + '/' : '';

  const files: NewFile[] = [];
  for (const e of entries) {
    const path = e.name.slice(strip.length);
    if (!path) continue;
    if (isTextPath(path)) files.push({ path, kind: 'text', content: await e.async('string') });
    else files.push({ path, kind: 'binary', blob: await e.async('blob') });
  }
  entries = [];

  return { files, mainFile: guessMainFile(files) };
}

export function guessMainFile(files: NewFile[]) {
  const tex = files.filter((f) => f.kind === 'text' && f.path.endsWith('.tex'));
  const withClass = tex.filter((f) => /\\documentclass/.test(f.content || ''));
  return (
    withClass.find((f) => f.path === 'main.tex')?.path ||
    withClass.sort((a, b) => a.path.split('/').length - b.path.split('/').length)[0]?.path ||
    tex[0]?.path ||
    'main.tex'
  );
}
