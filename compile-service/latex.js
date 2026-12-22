// Pure LaTeX compile logic — no Firebase here, so it can be tested on its own.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const ENGINES = {
  pdflatex: '-pdf',
  xelatex: '-xelatex',
  lualatex: '-lualatex',
};

const MAX_LOG_BYTES = 1024 * 1024; // 1 MB of log is plenty for the UI

/** Reject absolute paths and anything that tries to escape the project folder. */
export function safeRelativePath(p) {
  if (typeof p !== 'string' || !p.trim()) throw new Error('Empty file path');
  const normalised = path.posix.normalize(p.replace(/\\/g, '/')).replace(/^\.\/+/, '');
  if (normalised.startsWith('/') || normalised.startsWith('..') || normalised.includes('/../')) {
    throw new Error(`Unsafe file path: ${p}`);
  }
  return normalised;
}

function run(cmd, args, { cwd, timeoutMs, env = {} }) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env: { ...process.env, openout_any: 'p', max_print_line: '10000', error_line: '254', half_error_line: '238', ...env } });
    let output = '';
    let timedOut = false;
    const collect = (d) => {
      if (output.length < MAX_LOG_BYTES) output += d.toString();
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, output, timedOut });
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: -1, output: output + `\n${err.message}`, timedOut });
    });
  });
}

/**
 * Compile a project.
 * @param {{path: string, content: Buffer|string}[]} files
 * @param {{mainFile: string, engine: keyof ENGINES, timeoutMs?: number, keepDir?: boolean}} opts
 * @returns {Promise<{status: 'success'|'partial'|'failure'|'timeout', pdf: Buffer|null, log: string, durationMs: number}>}
 */
export async function compileLatex(files, { mainFile, engine = 'pdflatex', timeoutMs = 50_000, fontDir = '' }) {
  const started = Date.now();
  const flag = ENGINES[engine];
  if (!flag) throw new Error(`Unknown engine: ${engine}`);
  const main = safeRelativePath(mainFile);
  if (!main.endsWith('.tex')) throw new Error('Main file must be a .tex file');

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'texnest-'));
  try {
    for (const f of files) {
      const rel = safeRelativePath(f.path);
      const full = path.join(dir, rel);
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, f.content);
    }

    // Overleaf-style: keep going past errors (-f, nonstopmode) so you still get a PDF when possible.
    // Shell escape stays at TeX Live's safe default (restricted), so \write18 can't run arbitrary commands.
    const args = [flag, '-f', '-interaction=nonstopmode', '-file-line-error', '-synctex=1', main];
    const result = await run('latexmk', args, {
      cwd: dir,
      timeoutMs,
      // Trailing colon = then look in the normal TeX folders
      env: fontDir ? { TEXINPUTS: `.:${fontDir}:` } : {},
    });

    const base = path.basename(main, '.tex');
    const pdfPath = path.join(dir, `${base}.pdf`);
    const logPath = path.join(dir, `${base}.log`);

    let pdf = null;
    try {
      pdf = await fs.readFile(pdfPath);
    } catch {
      /* no PDF produced */
    }

    let log = '';
    try {
      log = (await fs.readFile(logPath, 'utf8')).slice(-MAX_LOG_BYTES);
    } catch {
      /* fall back to latexmk output */
    }
    if (!log) log = result.output;

    // Append bibtex/biber logs so citation problems are visible too
    for (const ext of ['blg']) {
      try {
        const extra = await fs.readFile(path.join(dir, `${base}.${ext}`), 'utf8');
        log += `\n\n===== ${base}.${ext} =====\n${extra}`;
      } catch {
        /* none */
      }
    }

    const hasErrors = /^(?:! |.*?:\d+: )/m.test(log);
    let status;
    if (result.timedOut) status = 'timeout';
    else if (!pdf) status = 'failure';
    else status = hasErrors ? 'partial' : 'success';

    return { status, pdf, log, durationMs: Date.now() - started };
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
