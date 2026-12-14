#!/usr/bin/env node
/**
 * Move the dashboard's database between machines / MongoDB versions (e.g. Windows MongoDB 4.4 ->
 * Ubuntu MongoDB 8.0) without mongodump: every collection as Extended JSON lines (types preserved).
 *
 *   node scripts/db-transfer.mjs export <folder> [--uri mongodb://127.0.0.1:27017/eval_dashboard]
 *   node scripts/db-transfer.mjs import <folder> [--uri ...] [--drop] [--map <old prefix>=<new prefix> ...]
 *
 * --map rewrites file paths stored in documents (job folders, logs, model / suite YAML) that start with
 * <old prefix>, e.g. moving from Windows into Docker:
 *   --map D:/cosmos/eval_dashboard=/app --map D:/cosmos/eval_project=/workspace/eval_project
 * (matching ignores case and treats \ and / alike; the rest of the path gets / separators)
 *
 * (run in server/, or: npm --prefix server run db:export -- <folder>)
 * Import refuses to write into a collection that already has documents unless --drop is given.
 * Copy the evalkit job folders (runtime/outputs/jobs, runtime/logs) and .env separately; without --map,
 * paths stored in evaluations (jobDir, logFile) keep pointing to the old machine.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { BSON, MongoClient } from 'mongodb';

const [cmd, dir, ...rest] = process.argv.slice(2);
const opt = (name) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : null; };
const norm = (p) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const maps = rest.flatMap((x, i) => (x === '--map' && rest[i + 1]?.includes('=') ? [rest[i + 1]] : []))
  .map((m) => { const k = m.indexOf('='); return { from: norm(m.slice(0, k)), to: m.slice(k + 1).replace(/\/+$/, '') }; });
let mapped = 0;
const mapPath = (v) => {
  if (typeof v === 'string') {
    const low = v.replace(/\\/g, '/').toLowerCase();
    for (const { from, to } of maps) {
      if (low === from || low.startsWith(`${from}/`)) { mapped += 1; return to + v.slice(from.length).replace(/\\/g, '/'); }
    }
    return v;
  }
  if (Array.isArray(v)) return v.map(mapPath);
  if (v && typeof v === 'object' && v.constructor === Object) {
    for (const k of Object.keys(v)) v[k] = mapPath(v[k]);
  }
  return v;
};
const uri = opt('--uri') || process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/eval_dashboard';
if (!['export', 'import'].includes(cmd) || !dir) {
  console.error('usage: db-transfer.mjs export|import <folder> [--uri <mongodb uri>] [--drop]');
  process.exit(2);
}

const client = await MongoClient.connect(uri);
const db = client.db();
try {
  if (cmd === 'export') {
    fs.mkdirSync(dir, { recursive: true });
    const meta = { exportedAt: new Date().toISOString(), uri: uri.replace(/\/\/[^@]*@/, '//***@'), collections: {} };
    for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) {
      if (name.startsWith('system.')) continue;
      const out = fs.createWriteStream(path.join(dir, `${name}.jsonl`), { encoding: 'utf8' });
      let n = 0;
      for await (const doc of db.collection(name).find()) {
        if (!out.write(`${BSON.EJSON.stringify(doc, { relaxed: false })}\n`)) await new Promise((r) => out.once('drain', r));
        n += 1;
      }
      await new Promise((r) => out.end(r));
      meta.collections[name] = n;
      console.log(`${name}: ${n}`);
    }
    fs.writeFileSync(path.join(dir, 'export.json'), JSON.stringify(meta, null, 2));
    console.log(`exported to ${dir}`);
  } else {
    const drop = rest.includes('--drop');
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl')).sort()) {
      const name = f.replace(/\.jsonl$/, '');
      const coll = db.collection(name);
      if (await coll.estimatedDocumentCount()) {
        if (!drop) { console.error(`${name}: not empty - skipped (use --drop to replace it)`); continue; }
        await coll.deleteMany({});
      }
      let batch = []; let n = 0;
      const rl = readline.createInterface({ input: fs.createReadStream(path.join(dir, f), { encoding: 'utf8' }), crlfDelay: Infinity });
      for await (const line of rl) {
        if (!line.trim()) continue;
        const doc = BSON.EJSON.parse(line, { relaxed: false });
        batch.push(maps.length ? mapPath(doc) : doc);
        if (batch.length >= 1000) { await coll.insertMany(batch, { ordered: false }); n += batch.length; batch = []; }
      }
      if (batch.length) { await coll.insertMany(batch, { ordered: false }); n += batch.length; }
      console.log(`${name}: ${n}`);
    }
    if (maps.length) console.log(`paths rewritten: ${mapped}`);
    console.log('imported; indexes are recreated when the server starts');
  }
} finally {
  await client.close();
}
