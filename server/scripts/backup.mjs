#!/usr/bin/env node
/**
 * Backups of the dashboard: the MongoDB database (every collection as Extended JSON, via db-transfer.mjs)
 * plus, optionally, the runtime files the database points to (job folders, logs, generated YAML, catalog).
 * Works with any MongoDB version (Windows 4.4 bundle, Linux / Docker 8.0) - no mongodump needed.
 *
 *   node scripts/backup.mjs create  [--uri <mongodb uri>] [--dir <backups folder>] [--files] [--keep <n>] [--label <text>]
 *   node scripts/backup.mjs list    [--dir <backups folder>]
 *   node scripts/backup.mjs verify  <backup folder>
 *   node scripts/backup.mjs restore <backup folder> [--uri <mongodb uri>] [--files] [--map <old>=<new> ...] --yes
 *
 * (run in server/, or: npm --prefix server run db:backup -- --files)
 * Defaults: --uri from MONGO_URI (.env), --dir <eval_dashboard>/runtime/backups, --keep 0 (= keep all).
 * A backup folder: eval_dashboard-<db>-<YYYYMMDD-HHMMSS>[-label]/ with db/*.jsonl, db/export.json,
 * files/ (with --files) and backup.json (counts, sizes, sha256 of every file) used by verify / restore.
 * restore REPLACES the collections in the target database (it first takes a safety backup of it).
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { config } from '../src/config.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const transfer = path.join(here, 'db-transfer.mjs');
const [cmd, ...rest] = process.argv.slice(2);
const opt = (n, d = null) => { const i = rest.indexOf(n); return i >= 0 && rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[i + 1] : d; };
const flag = (n) => rest.includes(n);
const positional = rest[0] && !rest[0].startsWith('--') ? rest[0] : null; // verify / restore <folder>
const uri = opt('--uri', process.env.MONGO_URI || config.mongoUri);
const backupsDir = path.resolve(opt('--dir', path.join(root, 'runtime', 'backups')));
const runtimeDir = path.join(root, 'runtime');
const FILE_DIRS = ['outputs', 'logs', 'configs', 'catalog'];

const sha256 = (file) => new Promise((resolve, reject) => {
  const h = crypto.createHash('sha256');
  fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
});
const walk = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? walk(p) : [p];
}) : []);
const human = (n) => (n > 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e3).toFixed(0)} kB`);
const dbName = (u) => { try { return new URL(u).pathname.replace(/^\//, '') || 'test'; } catch { return 'db'; } };
const redact = (u) => u.replace(/\/\/[^@/]*@/, '//***@');
const node = (args) => execFileSync(process.execPath, [transfer, ...args], { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
const lines = async (file) => {
  let n = 0;
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const l of rl) if (l.trim()) n += 1;
  return n;
};

async function create({ label = opt('--label'), files = flag('--files'), keep = Number(opt('--keep', '0')), quiet = false } = {}) {
  const t = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  const stamp = `${t.getFullYear()}${p2(t.getMonth() + 1)}${p2(t.getDate())}-${p2(t.getHours())}${p2(t.getMinutes())}${p2(t.getSeconds())}`; // local time
  const name = `eval_dashboard-${dbName(uri)}-${stamp}${label ? `-${label.replace(/[^\w.-]+/g, '_')}` : ''}`;
  const dir = path.join(backupsDir, name);
  fs.mkdirSync(path.join(dir, 'db'), { recursive: true });
  if (!quiet) console.log(`backup ${redact(uri)} -> ${dir}`);
  node(['export', path.join(dir, 'db'), '--uri', uri]);
  if (files) {
    for (const d of FILE_DIRS) {
      const src = path.join(runtimeDir, d);
      if (fs.existsSync(src)) fs.cpSync(src, path.join(dir, 'files', d), { recursive: true });
    }
  }
  const manifest = { format: 'eval_dashboard.backup/1', createdAt: new Date().toISOString(), uri: redact(uri), database: dbName(uri),
    files: files ? FILE_DIRS.filter((d) => fs.existsSync(path.join(runtimeDir, d))) : [], collections: {}, checksums: {}, bytes: 0 };
  manifest.collections = JSON.parse(fs.readFileSync(path.join(dir, 'db', 'export.json'), 'utf8')).collections;
  for (const f of walk(dir)) {
    const rel = path.relative(dir, f).split(path.sep).join('/');
    manifest.checksums[rel] = await sha256(f);
    manifest.bytes += fs.statSync(f).size;
  }
  fs.writeFileSync(path.join(dir, 'backup.json'), JSON.stringify(manifest, null, 2));
  const total = Object.values(manifest.collections).reduce((a, b) => a + b, 0);
  if (!quiet) console.log(`done: ${Object.keys(manifest.collections).length} collections, ${total} documents, ${human(manifest.bytes)}${files ? ` (incl. ${manifest.files.join(', ')})` : ''}`);
  await verify(dir, { quiet });
  if (keep > 0) {
    // same database name AND same label (so e.g. "-windows" and "-docker" backups are kept separately)
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const lab = label ? `-${esc(label.replace(/[^\w.-]+/g, '_'))}` : '';
    const same = new RegExp(`^eval_dashboard-${esc(dbName(uri))}-\\d{8}-\\d{6}${lab}$`);
    const mine = fs.readdirSync(backupsDir).filter((n) => same.test(n)).sort();
    for (const old of mine.slice(0, Math.max(0, mine.length - keep))) {
      fs.rmSync(path.join(backupsDir, old), { recursive: true, force: true });
      if (!quiet) console.log(`removed old backup ${old} (--keep ${keep})`);
    }
  }
  return dir;
}

async function verify(dir, { quiet = false } = {}) {
  const mf = path.join(dir, 'backup.json');
  if (!fs.existsSync(mf)) throw new Error(`${dir} is not a backup (no backup.json)`);
  const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
  const problems = [];
  for (const [rel, sum] of Object.entries(m.checksums)) {
    const f = path.join(dir, rel);
    if (!fs.existsSync(f)) problems.push(`missing ${rel}`);
    else if (await sha256(f) !== sum) problems.push(`changed ${rel}`);
  }
  for (const [coll, n] of Object.entries(m.collections)) {
    const f = path.join(dir, 'db', `${coll}.jsonl`);
    if (fs.existsSync(f) && await lines(f) !== n) problems.push(`${coll}: ${n} documents expected`);
  }
  if (problems.length) throw new Error(`backup ${path.basename(dir)} is damaged:\n  ${problems.slice(0, 20).join('\n  ')}`);
  if (!quiet) console.log(`verified: ${Object.keys(m.checksums).length} files match their sha256, document counts match`);
  return m;
}

async function restore(dir) {
  const m = await verify(dir);
  if (!flag('--yes')) {
    console.error(`restore would REPLACE ${Object.keys(m.collections).length} collections in ${redact(uri)}${flag('--files') ? ` and copy ${m.files.join(', ')} into ${runtimeDir}` : ''}.\nStop the dashboard server first, then repeat with --yes.`);
    process.exit(2);
  }
  console.log('safety backup of the current target database first:');
  const safety = await create({ label: 'pre-restore', files: false, keep: 0, quiet: true });
  console.log(`  ${safety}`);
  const maps = rest.flatMap((a, i) => (a === '--map' && rest[i + 1] ? ['--map', rest[i + 1]] : []));
  process.stdout.write(node(['import', path.join(dir, 'db'), '--uri', uri, '--drop', ...maps]));
  if (flag('--files')) {
    for (const d of m.files) {
      fs.cpSync(path.join(dir, 'files', d), path.join(runtimeDir, d), { recursive: true });
      console.log(`files: ${d} -> ${path.join(runtimeDir, d)}`);
    }
  }
  console.log('restored; start the dashboard server again');
}

try {
  if (cmd === 'create') await create();
  else if (cmd === 'verify' && positional) await verify(path.resolve(positional));
  else if (cmd === 'restore' && positional) await restore(path.resolve(positional));
  else if (cmd === 'list') {
    const all = fs.existsSync(backupsDir) ? fs.readdirSync(backupsDir).filter((n) => fs.existsSync(path.join(backupsDir, n, 'backup.json'))).sort() : [];
    if (!all.length) console.log(`no backups in ${backupsDir}`);
    for (const n of all) {
      const m = JSON.parse(fs.readFileSync(path.join(backupsDir, n, 'backup.json'), 'utf8'));
      const docs = Object.values(m.collections).reduce((a, b) => a + b, 0);
      console.log(`${n}  ${m.createdAt}  ${docs} docs  ${human(m.bytes)}${m.files.length ? `  +files` : ''}`);
    }
  } else {
    console.error('usage: backup.mjs create [--uri U] [--dir D] [--files] [--keep N] [--label L] | list [--dir D] | verify <folder> | restore <folder> [--uri U] [--files] [--map old=new] --yes');
    process.exit(2);
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
