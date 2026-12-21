// Background on each benchmark for the Datasets page: authors, release, paper, what it measures, how its
// data is split into subjects, the settings its authors (or the model cards) use, and whether this
// project's setup matches them. Kept in datasets/info/benchmarks.json (reviewed by hand; see the
// developer guide, "Dataset background"), keyed by dataset name; read again when the file changes.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

const FILE = path.join(config.datasetJsonDir, 'info', 'benchmarks.json');
let cache = { mtime: 0, byName: new Map(), meta: null };

function load() {
  let stat;
  try { stat = fs.statSync(FILE); } catch { return cache; }
  if (stat.mtimeMs === cache.mtime) return cache;
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    const list = Array.isArray(raw) ? raw : raw.datasets || [];
    cache = { mtime: stat.mtimeMs, byName: new Map(list.map((d) => [d.name, d])), meta: Array.isArray(raw) ? null : raw.meta || null };
  } catch (e) {
    console.error(`[eval_dashboard] ${FILE}: ${e.message}`);
  }
  return cache;
}

/** Background of one dataset, or null. */
export function datasetInfo(name) {
  return load().byName.get(name) || null;
}

/** Names that have background (for the list). */
export function datasetInfoNames() {
  return [...load().byName.keys()];
}
