#!/usr/bin/env node
/**
 * Load eval_dashboard/references/*.yaml (published-score tables) into a database without restarting the
 * server — the same import the server runs at every start (importDashboardReferences).
 *
 *   node scripts/import-references.mjs [--uri mongodb://127.0.0.1:27017/eval_dashboard]
 *   (npm --prefix server run refs:import -- --uri …)
 *
 * Existing tables are updated in place; nothing else in the database is touched.
 */
import mongoose from 'mongoose';
import { config } from '../src/config.js';
import { connectDb } from '../src/db.js';
import { importDashboardReferences } from '../src/services/references.js';

const i = process.argv.indexOf('--uri');
const uri = i >= 0 ? process.argv[i + 1] : config.mongoUri;
await connectDb(uri);
try {
  const results = await importDashboardReferences();
  console.log(`${uri.replace(/\/\/[^@]*@/, '//***@')}: ${results.length} reference table(s) imported from references/`);
  for (const r of results) if (r && typeof r === 'object') console.log(' ', JSON.stringify(r).slice(0, 160));
} finally {
  await mongoose.disconnect();
}
