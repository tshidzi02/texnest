// Turns a LaTeX .log (compiled with -file-line-error) into clickable errors/warnings.
export type IssueLevel = 'error' | 'warning' | 'typesetting';
export interface LogIssue {
  level: IssueLevel;
  file?: string;
  line?: number;
  message: string;
  context?: string;
}

const normaliseFile = (f: string) => f.replace(/^\.\//, '');

/** Fonts the document asked for that the compiler doesn't have, e.g. ["Poppins"]. */
export function findMissingFonts(log: string): string[] {
  // Package errors can wrap onto lines that start with "(fontspec)"
  const text = log.replace(/\r?\n\(fontspec\)\s+/g, ' ');
  const names = [...text.matchAll(/fontspec Error:\s+The font "([^"\n]+)" cannot\s+be\s+found/g)].map((m) => m[1].trim());
  // File names (MyFont.ttf, fonts/x) must be uploaded, not downloaded by name
  return [...new Set(names)].filter((n) => /^[A-Za-z0-9][A-Za-z0-9 -]{0,59}$/.test(n));
}

export function parseLatexLog(log: string): LogIssue[] {
  const issues: LogIssue[] = [];
  const lines = log.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // ./main.tex:12: Undefined control sequence.
    const fileLine = line.match(/^(\.?\/?[^:\s][^:]*?\.(?:tex|sty|cls|bib|bbl|ltx|def)):(\d+):\s*(.*)$/);
    if (fileLine) {
      // Package errors continue on lines like "(fontspec)   LuaTeX."
      while (i + 1 < lines.length && /^\([\w-]+\)\s+/.test(lines[i + 1])) {
        fileLine[3] += ' ' + lines[++i].replace(/^\([\w-]+\)\s+/, '').trim();
      }
      const context = lines.slice(i + 1, i + 4).filter((l) => l.trim()).join('\n');
      issues.push({ level: 'error', file: normaliseFile(fileLine[1]), line: Number(fileLine[2]), message: fileLine[3], context });
      continue;
    }

    // ! LaTeX Error: ... (when the error has no file:line form)
    if (line.startsWith('! ')) {
      let lineNo: number | undefined;
      for (let j = i + 1; j < Math.min(i + 12, lines.length); j++) {
        const m = lines[j].match(/^l\.(\d+)/);
        if (m) {
          lineNo = Number(m[1]);
          break;
        }
      }
      issues.push({ level: 'error', line: lineNo, message: line.slice(2) });
      continue;
    }

    // LaTeX Warning: Reference `x' on page 1 undefined on input line 5.
    // Package hyperref Warning: ...
    const warn = line.match(/^(?:LaTeX|Package [\w-]+|Class [\w-]+|LaTeX Font) Warning: (.*)$/);
    if (warn) {
      let msg = warn[1];
      // Warnings continue on following lines prefixed with "(pkgname)   "
      while (i + 1 < lines.length && /^\([\w-]+\)\s+/.test(lines[i + 1])) {
        msg += ' ' + lines[++i].replace(/^\([\w-]+\)\s+/, '');
      }
      const ln = msg.match(/on input line (\d+)/);
      issues.push({ level: 'warning', line: ln ? Number(ln[1]) : undefined, message: msg.trim() });
      continue;
    }

    // Overfull \hbox (12.3pt too wide) in paragraph at lines 10--12
    const box = line.match(/^((?:Over|Under)full \\[hv]box .*?)(?: at lines? (\d+))?(?:--\d+)?$/);
    if (box) {
      issues.push({ level: 'typesetting', line: box[2] ? Number(box[2]) : undefined, message: box[1] });
      continue;
    }

    // BibTeX / Biber
    const bib = line.match(/^(Warning--.*|I couldn't open .*|I found no .*)$/);
    if (bib) issues.push({ level: bib[1].startsWith('Warning') ? 'warning' : 'error', message: bib[1] });
  }

  // De-duplicate identical messages
  const seen = new Set<string>();
  return issues.filter((x) => {
    const key = `${x.level}|${x.file}|${x.line}|${x.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
