#!/usr/bin/env node
/**
 * Fill .tools/npm-cache with every package tarball the lockfiles name (server, client, lecture
 * tools), for ALL platforms (esbuild / rollup ship one optional package per OS), so that
 *   npm ci --offline --cache <eval_dashboard>/.tools/npm-cache
 * works on Windows, Linux and inside the Docker build without internet.
 *
 *   node scripts/offline-npm-cache.mjs           fetch what is missing (needs internet)
 *   node scripts/offline-npm-cache.mjs --check   only report what is missing (offline)
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cache = path.join(root, '.tools', 'npm-cache');
const check = process.argv.includes('--check');
const locks = ['server/package-lock.json', 'client/package-lock.json', '.tools/lecture-node/package-lock.json']
  .map((p) => path.join(root, p)).filter((p) => fs.existsSync(p));

const wanted = new Map(); // integrity -> resolved url
for (const lock of locks) {
  const { packages = {} } = JSON.parse(fs.readFileSync(lock, 'utf8'));
  for (const [key, p] of Object.entries(packages)) {
    if (!key || p.link || !p.resolved || !p.integrity) continue;
    wanted.set(p.integrity, p.resolved);
  }
}

// content-addressed lookup: npm's cacache stores data under content-v2/<algo>/<hex>
const have = (integrity) => {
  const [algo, b64] = integrity.split(' ')[0].split('-');
  const hex = Buffer.from(b64, 'base64').toString('hex');
  return fs.existsSync(path.join(cache, '_cacache', 'content-v2', algo, hex.slice(0, 2), hex.slice(2, 4), hex.slice(4)));
};
const missing = [...wanted].filter(([i]) => !have(i)).map(([, url]) => url);
console.log(`lockfiles: ${locks.length}, packages: ${wanted.size}, missing in .tools/npm-cache: ${missing.length}`);
if (check) {
  missing.slice(0, 20).forEach((u) => console.log(`  missing ${u}`));
  process.exit(missing.length ? 1 : 0);
}
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
for (let i = 0; i < missing.length; i += 50) {
  const chunk = missing.slice(i, i + 50);
  execFileSync(npm, ['cache', 'add', '--cache', cache, ...chunk], { stdio: 'inherit', shell: process.platform === 'win32' });
  console.log(`  ${Math.min(i + 50, missing.length)}/${missing.length}`);
}
const still = [...wanted].filter(([i]) => !have(i)).length;
console.log(still ? `still missing: ${still}` : 'npm cache complete');
process.exit(still ? 1 : 0);
