// Regenerates sw.js: lists every app file to cache offline and sets the cache version to a
// hash of their contents, so installed copies update automatically after a change.
// Usage (from the project folder): node tools/build-sw.mjs
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const include = ['index.html', 'manifest.json', 'css', 'js', 'icons'];
const files = [];
function walk(p) {
  const full = join(root, p);
  if (statSync(full).isDirectory()) readdirSync(full).sort().forEach((f) => walk(join(p, f)));
  else files.push(relative(root, full).split('\\').join('/'));
}
include.forEach(walk);
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(readFileSync(join(root, f)));
const version = hash.digest('hex').slice(0, 12);
const template = readFileSync(join(root, 'tools/sw.template.js'), 'utf8');
const out = template
  .replace('__VERSION__', version)
  .replace('__ASSETS__', ['./', ...files.map((f) => `./${f}`)].map((f) => `  '${f}',`).join('\n'));
writeFileSync(join(root, 'sw.js'), out);
console.log(`sw.js written: ${files.length} files, cache version ${version}`);
