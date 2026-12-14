#!/usr/bin/env node
/**
 * Lists UI texts that have no Japanese translation yet.
 *
 *   node scripts/i18n-check.mjs            # missing keys, grouped by file
 *   node scripts/i18n-check.mjs --unused   # also keys in the dictionary that no file uses
 *   node scripts/i18n-check.mjs --strict   # exit 1 when something is missing (for CI)
 *
 * A "key" is the first argument of t('...') / t("...") or of the tk('...') marker (plain string literals only; a key built at
 * runtime, such as t(variable), cannot be checked statically). Dictionaries: src/i18n/ja/*.js,
 * merged by src/i18n/ja.js.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'src');
const args = new Set(process.argv.slice(2));

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'i18n') walk(p); } else if (/\.(jsx?|tsx?)$/.test(e.name) && e.name !== 'i18n.jsx') files.push(p);
  }
}(src));

// t('...'), t("..."): handles escaped quotes inside the literal
const RE = /\b(?:t|tk)\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1/g;
const unescape = (s) => s.replace(/\\(['"\\])/g, '$1').replace(/\\n/g, '\n');

const { default: ja } = await import(pathToFileURL(path.join(src, 'i18n', 'ja.js')).href);
const used = new Map(); // key -> [file]
for (const f of files) {
  const text = fs.readFileSync(f, 'utf8');
  for (const m of text.matchAll(RE)) {
    const key = unescape(m[2]);
    if (!used.has(key)) used.set(key, new Set());
    used.get(key).add(path.relative(root, f).split(path.sep).join('/'));
  }
}

const missing = [...used.keys()].filter((k) => !(k in ja));
const byFile = new Map();
for (const k of missing) for (const f of used.get(k)) { if (!byFile.has(f)) byFile.set(f, []); byFile.get(f).push(k); }
for (const [f, keys] of [...byFile].sort()) {
  console.log(`\n${f} (${keys.length})`);
  for (const k of keys) console.log(`  ${JSON.stringify(k)}`);
}
// placeholders must survive translation: {n} in the key needs {n} in the text
const badVars = Object.entries(ja).filter(([k, v]) => {
  const vars = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  return vars(k) !== vars(v);
});
for (const [k] of badVars) console.log(`placeholder mismatch: ${JSON.stringify(k)}`);
// the same English key translated differently in two area files: the later file silently wins
const conflicts = [];
const firstSeen = new Map();
const areaDir = path.join(src, 'i18n', 'ja');
for (const f of fs.readdirSync(areaDir).filter((n) => n.endsWith('.js')).sort()) {
  const { default: d } = await import(pathToFileURL(path.join(areaDir, f)).href);
  for (const [k, v] of Object.entries(d)) {
    const prev = firstSeen.get(k);
    if (prev && prev.v !== v) conflicts.push(`${JSON.stringify(k)}: ${prev.f} "${prev.v}" vs ${f} "${v}"`);
    else if (!prev) firstSeen.set(k, { f, v });
  }
}
for (const c of conflicts) console.log(`conflicting translations: ${c}`);
if (args.has('--unused')) {
  const unused = Object.keys(ja).filter((k) => !used.has(k));
  console.log(`\nunused dictionary keys (${unused.length}):`);
  for (const k of unused) console.log(`  ${JSON.stringify(k)}`);
}
console.log(`\n${used.size} keys used, ${used.size - missing.length} translated, ${missing.length} missing, ${badVars.length} placeholder mismatches, ${conflicts.length} conflicts`);
if (args.has('--strict') && (missing.length || badVars.length || conflicts.length)) process.exit(1);
