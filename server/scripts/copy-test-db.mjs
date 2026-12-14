#!/usr/bin/env node
/**
 * Copy the real database into a throwaway TEST database (the source is only read), for checks that must not
 * touch real data — e.g. scripts/e2e-check.mjs on a second server.
 *
 *   node scripts/copy-test-db.mjs [target=eval_dashboard_uitest] [--uri mongodb://127.0.0.1:27017] [--source eval_dashboard]
 *
 * Skips users / sessions (the test server gets its own account) and samples (large). The target is dropped first;
 * refuses to overwrite the source. Drop the test database afterwards (the script prints the command).
 */
import { MongoClient } from 'mongodb';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const target = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--'))) || 'eval_dashboard_uitest';
const source = opt('--source', 'eval_dashboard');
if (target === source) { console.error('target must differ from the source database'); process.exit(2); }
const client = await MongoClient.connect(opt('--uri', 'mongodb://127.0.0.1:27017'));
try {
  const src = client.db(source);
  const dst = client.db(target);
  await dst.dropDatabase();
  for (const { name } of await src.listCollections().toArray()) {
    if (['users', 'sessions', 'samples'].includes(name) || name.startsWith('system.')) continue;
    const docs = await src.collection(name).find().toArray();
    if (docs.length) await dst.collection(name).insertMany(docs);
    console.log(`${name} ${docs.length}`);
  }
  console.log(`copied ${source} -> ${target}. Remove it later: node -e "require('mongodb').MongoClient.connect('mongodb://127.0.0.1:27017').then(async c=>{await c.db('${target}').dropDatabase();await c.close()})"`);
} finally {
  await client.close();
}
