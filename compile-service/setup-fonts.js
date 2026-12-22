// Runs once while the compiler image is being built (as root).
//  1. Lets XeLaTeX find TeX Live's own fonts by name (LuaLaTeX already can).
//  2. Teaches fontspec what to use for Microsoft / Apple fonts that can't be
//     installed here, so \setmainfont{Arial} or {Calibri} just works.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const sh = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const texVar = (name) => sh('kpsewhich', `-var-value=${name}`).trim();

// ---- 1. TeX Live fonts -> fontconfig ----
const roots = [texVar('TEXMFDIST'), '/usr/share/texmf'];
const dirs = roots
  .flatMap((r) => [`${r}/fonts/opentype`, `${r}/fonts/truetype`])
  .filter((d) => fs.existsSync(d));
fs.writeFileSync(
  '/etc/fonts/conf.d/09-texlive.conf',
  `<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig>\n${dirs.map((d) => `  <dir>${d}</dir>`).join('\n')}\n</fontconfig>\n`,
);
// Web-only fonts (.woff) make XeLaTeX fail; the same families are installed as .ttf/.otf too
fs.rmSync('/usr/share/fonts/woff', { recursive: true, force: true });
sh('fc-cache', '-fs');

// ---- 2. stand-ins: requested name -> first installed family wins ----
const STAND_INS = {
  'Arial': ['Liberation Sans'],
  'Arial Narrow': ['Liberation Sans Narrow'],
  'Helvetica': ['TeX Gyre Heros', 'Liberation Sans'],
  'Helvetica Neue': ['TeX Gyre Heros', 'Liberation Sans'],
  'Times New Roman': ['Liberation Serif'],
  'Times': ['TeX Gyre Termes', 'Liberation Serif'],
  'Courier New': ['Liberation Mono'],
  'Courier': ['TeX Gyre Cursor', 'Liberation Mono'],
  'Calibri': ['Carlito'],
  'Cambria': ['Caladea'],
  'Georgia': ['Gelasio', 'TeX Gyre Schola', 'DejaVu Serif'],
  'Verdana': ['DejaVu Sans'],
  'Tahoma': ['DejaVu Sans Condensed', 'DejaVu Sans'],
  'Segoe UI': ['Open Sans', 'Noto Sans'],
  'Trebuchet MS': ['Fira Sans', 'Open Sans'],
  'Consolas': ['Inconsolata', 'DejaVu Sans Mono'],
  'Comic Sans MS': ['Comic Neue'],
  'Garamond': ['EB Garamond'],
  'Palatino Linotype': ['TeX Gyre Pagella'],
  'Palatino': ['TeX Gyre Pagella'],
  'Book Antiqua': ['TeX Gyre Pagella'],
  'Century Gothic': ['TeX Gyre Adventor'],
  'Century Schoolbook': ['TeX Gyre Schola'],
  'Bookman Old Style': ['TeX Gyre Bonum'],
};

// family (lower case) -> [{ file, style }]
const installed = new Map();
for (const line of sh('fc-list', '--format', '%{file}\t%{family}\t%{style}\n').split('\n')) {
  const [file, families, styles] = line.split('\t');
  if (!styles || !/\.(ttf|otf)$/i.test(file)) continue;
  if (/\[|variable|-VF\b/i.test(file)) continue; // variable fonts lose bold/italic in LaTeX
  for (const fam of families.split(',')) {
    const key = fam.trim().toLowerCase();
    if (!installed.has(key)) installed.set(key, []);
    installed.get(key).push({ file, styles: styles.toLowerCase().split(',').map((s) => s.trim()) });
  }
}
// Light, condensed etc. files often call themselves "Regular" too: use them last
const odd = (file, family) => (/cond|narrow/i.test(family) ? 0 : Number(/cond|narrow|light|thin|medium|semi|extra|black|heavy/i.test(path.basename(file))));
const pick = (family, dir, ...styles) => {
  const list = (installed.get(family.toLowerCase()) || []).filter((f) => !dir || path.dirname(f.file) === dir);
  for (const s of styles) {
    const hit = list.filter((f) => f.styles.includes(s)).sort((a, b) => odd(a.file, family) - odd(b.file, family) || a.file.localeCompare(b.file))[0];
    if (hit) return hit.file;
  }
  return null;
};

const outDir = path.join(texVar('TEXMFLOCAL').split(':')[0], 'tex/latex/texnest-fonts');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
let made = 0;
for (const [name, families] of Object.entries(STAND_INS)) {
  const family = families.find((f) => pick(f, null, 'regular', 'book', 'roman', 'condensed'));
  if (!family) {
    console.log(`  no stand-in installed for ${name}`);
    continue;
  }
  const regular = pick(family, null, 'regular', 'book', 'roman', 'condensed');
  const dir = path.dirname(regular);
  const faces = {
    UprightFont: regular,
    BoldFont: pick(family, dir, 'bold', 'condensed bold'),
    ItalicFont: pick(family, dir, 'italic', 'oblique', 'condensed oblique'),
    BoldItalicFont: pick(family, dir, 'bold italic', 'bold oblique', 'condensed bold oblique'),
  };
  const options = Object.entries(faces).filter(([, f]) => f).map(([k, f]) => `  ${k} = {${path.basename(f)}},`);
  // fontspec reads <name without spaces>.fontspec whenever that font is asked for
  fs.writeFileSync(
    path.join(outDir, `${name.replace(/ /g, '')}.fontspec`),
    `% ${name} -> ${family}\n\\defaultfontfeatures[${name}]{\n  Path = {${dir}/},\n${options.join('\n')}\n}\n`,
  );
  console.log(`  ${name} -> ${family}`);
  made++;
}
sh('mktexlsr');
console.log(`Fonts ready: ${installed.size} font families, ${made} stand-ins.`);
