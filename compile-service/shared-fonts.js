// Fonts added from the website ("Download and add it"). They come from Google Fonts,
// are kept in Cloud Storage under fonts/, and work by name in every project.
// No Firebase import here: the bucket is passed in, so this can be tested on its own.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const PREFIX = 'fonts/';
const LOCAL = path.join(os.tmpdir(), 'texnest-shared-fonts');
const MAX_FONT_BYTES = 25 * 1024 * 1024;
const FACES = { UprightFont: 'Regular.ttf', BoldFont: 'Bold.ttf', ItalicFont: 'Italic.ttf', BoldItalicFont: 'BoldItalic.ttf' };

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

/** Font names end up in a URL, a file path and TeX code, so only plain names are allowed. */
export function cleanFontName(name) {
  const n = typeof name === 'string' ? name.trim().replace(/ +/g, ' ') : '';
  if (!/^[A-Za-z0-9][A-Za-z0-9 -]{0,59}$/.test(n)) throw httpError(400, 'That does not look like a font name');
  return n;
}

/** "opensans bold" style guesses: as typed, Title Case, and CamelCase split into words. */
export function nameGuesses(name) {
  const title = (s) => s.replace(/(^| )([a-z])/g, (_, a, b) => a + b.toUpperCase());
  const split = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');
  return [...new Set([name, title(name), split, title(split)])];
}

/** Google's CSS -> { UprightFont: url, BoldFont: url, ... } (TrueType files only). */
export function parseGoogleCss(css) {
  const out = {};
  for (const block of css.match(/@font-face\s*{[^}]*}/g) || []) {
    const url = block.match(/url\(["']?(https:\/\/fonts\.gstatic\.com\/[^)"']+\.(?:ttf|otf))["']?\)/)?.[1];
    if (!url) continue;
    const italic = /font-style:\s*italic/.test(block);
    const bold = Number(block.match(/font-weight:\s*(\d+)/)?.[1] || 400) >= 600;
    const face = bold ? (italic ? 'BoldItalicFont' : 'BoldFont') : italic ? 'ItalicFont' : 'UprightFont';
    out[face] ??= url;
  }
  return out;
}

async function findOnGoogle(name, fetchFn) {
  for (const family of nameGuesses(name)) {
    // Not every family has all four styles; Google leaves out the ones that don't exist.
    // Display fonts with no regular weight need the plain request.
    for (const styles of [':400,700,400italic,700italic', '']) {
      const url = `https://fonts.googleapis.com/css?family=${encodeURIComponent(family)}${styles}`;
      // A non-browser user agent makes Google send full .ttf files instead of web-only .woff2
      const res = await fetchFn(url, { headers: { 'User-Agent': 'curl/8.0' }, signal: AbortSignal.timeout(10_000) });
      if (res.status >= 500 || res.status === 429) throw httpError(502, 'Google Fonts is not answering right now. Try again in a minute.');
      if (!res.ok) continue;
      const faces = parseGoogleCss(await res.text());
      if (!faces.UprightFont) {
        const first = faces.BoldFont || faces.ItalicFont || faces.BoldItalicFont;
        if (first) faces.UprightFont = first;
      }
      if (faces.UprightFont) return { family, faces };
    }
  }
  return null;
}

const isFontFile = (buf) =>
  buf.length > 1000 && (buf.readUInt32BE(0) === 0x00010000 || ['OTTO', 'true'].includes(buf.toString('latin1', 0, 4)));

/** Download a font from Google Fonts and save it for every project. */
export async function installFont(bucket, rawName, fetchFn = fetch) {
  const name = cleanFontName(rawName);
  const found = await findOnGoogle(name, fetchFn);
  if (!found) {
    throw httpError(404, `"${name}" isn't on Google Fonts, so TexNest can't download it. Check the spelling, or upload its .ttf or .otf file into this project.`);
  }
  const folder = `${PREFIX}${name.replace(/ /g, '')}/`;
  const files = await Promise.all(
    Object.entries(found.faces).map(async ([face, url]) => {
      const res = await fetchFn(url, { signal: AbortSignal.timeout(20_000) });
      const buf = res.ok ? Buffer.from(await res.arrayBuffer()) : Buffer.alloc(0);
      if (!isFontFile(buf) || buf.length > MAX_FONT_BYTES) throw httpError(502, `Downloading "${name}" failed. Try again.`);
      return [face, buf];
    }),
  );
  for (const [face, buf] of files) {
    await bucket.file(folder + FACES[face]).save(buf, { contentType: 'font/ttf', resumable: false });
  }
  // Written last: a font only counts as installed once font.json is there
  const meta = { name, family: found.family, faces: files.map(([f]) => f), addedAt: new Date().toISOString() };
  await bucket.file(`${folder}font.json`).save(JSON.stringify(meta), { contentType: 'application/json', resumable: false });
  return { name, family: found.family };
}

/** fontspec reads <Name>.fontspec whenever that font is asked for. */
const fontspecFile = (meta, dir) =>
  `\\defaultfontfeatures[${meta.name}]{\n  Path = {${dir}/},\n${meta.faces.map((f) => `  ${f} = {${FACES[f]}},`).join('\n')}\n}\n`;

let syncing = null;
/** Copy added fonts from Storage to this machine (only ones it doesn't have). Returns the folder. */
export function syncSharedFonts(bucket) {
  syncing ??= doSync(bucket).finally(() => { syncing = null; });
  return syncing;
}
async function doSync(bucket) {
  await fs.mkdir(LOCAL, { recursive: true });
  const have = new Set(await fs.readdir(LOCAL));
  const [objects] = await bucket.getFiles({ prefix: PREFIX });
  const keys = objects.map((o) => o.name.match(/^fonts\/([A-Za-z0-9-]+)\/font\.json$/)?.[1]).filter((k) => k && !have.has(`${k}.fontspec`));
  await Promise.all(
    keys.map(async (key) => {
      const [json] = await bucket.file(`${PREFIX}${key}/font.json`).download();
      const raw = JSON.parse(json.toString());
      const meta = { name: cleanFontName(raw.name), faces: raw.faces.filter((f) => FACES[f]) };
      const dir = path.join(LOCAL, key);
      await fs.mkdir(dir, { recursive: true });
      for (const f of meta.faces) {
        const [buf] = await bucket.file(`${PREFIX}${key}/${FACES[f]}`).download();
        await fs.writeFile(path.join(dir, FACES[f]), buf);
      }
      await fs.writeFile(path.join(LOCAL, `${key}.fontspec`), fontspecFile(meta, dir));
    }),
  );
  return LOCAL;
}
