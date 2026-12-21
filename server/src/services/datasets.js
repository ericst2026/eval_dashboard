// Dataset catalog: everything eval_project can evaluate, loaded from JSON files.
//
//  * runtime/catalog/datasets.json  written by server/python/export_catalog.py ("Sync from project")
//  * datasets/*.json                your own files; loaded at start and whenever a file changes
//  * uploads from the Datasets page
//
// File format (see datasets/README.md): {"datasets": [{"name": "gsm8k", ...}, ...]} or a plain array.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { Dataset } from '../models/index.js';
import { runPythonJson } from './python.js';
import { broadcast } from '../socket.js';
import { refreshInventory } from './inventory.js';

const FIELD_MAP = {
  kind: 'kind', family: 'family', status: 'status', top_level: 'topLevel', topLevel: 'topLevel',
  request_types: 'requestTypes', requestTypes: 'requestTypes', output_type: 'outputType', outputType: 'outputType',
  dataset_path: 'datasetPath', datasetPath: 'datasetPath', dataset_name: 'datasetName', datasetName: 'datasetName',
  license: 'license', revision: 'revision', default_num_fewshot: 'defaultNumFewshot', defaultNumFewshot: 'defaultNumFewshot',
  n_docs: 'nDocs', nDocs: 'nDocs', n_subtasks: 'nSubtasks', nSubtasks: 'nSubtasks', n_available: 'nAvailable',
  nAvailable: 'nAvailable', subtasks: 'subtasks', tags: 'tags', in_suites: 'inSuites', inSuites: 'inSuites',
  detail: 'detail', needs_judge: 'needsJudge', needsJudge: 'needsJudge', yaml_path: 'yamlPath', yamlPath: 'yamlPath',
  description: 'description', unavailable_subtasks: 'unavailableSubtasks', unavailableSubtasks: 'unavailableSubtasks',
  verified: 'verified',
};
const KINDS = ['task', 'group', 'tag', 'evaluation'];
const STATUSES = ['ok', 'partial', 'unavailable'];

let syncing = null;
export const syncState = { running: false, phase: null, lastSync: null, lastError: null, lastResult: null };

export function normalizeDataset(raw) {
  if (typeof raw === 'string') raw = { name: raw };
  if (!raw || typeof raw !== 'object' || !raw.name) throw new Error('every dataset needs a "name"');
  const doc = { name: String(raw.name).trim() };
  for (const [key, value] of Object.entries(raw)) {
    const field = FIELD_MAP[key];
    if (field && value !== undefined) doc[field] = value;
  }
  if (doc.kind && !KINDS.includes(doc.kind)) throw new Error(`${doc.name}: kind must be one of ${KINDS.join(', ')}`);
  if (doc.status && !STATUSES.includes(doc.status)) throw new Error(`${doc.name}: status must be one of ${STATUSES.join(', ')}`);
  return doc;
}

function parsePayload(payload) {
  const list = Array.isArray(payload) ? payload : payload?.datasets;
  if (!Array.isArray(list)) throw new Error('expected {"datasets": [...]} or a JSON array');
  return list.map(normalizeDataset);
}

/**
 * Upsert datasets from a parsed JSON payload.
 * source 'catalog' replaces the whole catalog (entries gone from eval_project are removed);
 * other sources only add or enrich entries.
 */
export async function loadDatasets(payload, source) {
  const docs = parsePayload(payload);
  if (source === 'catalog') syncState.verifiedAt = payload?.verified_at || null;
  const now = new Date();
  const ops = docs.map((doc) => ({
    updateOne: {
      filter: { name: doc.name },
      update: source === 'catalog'
        ? { $set: { ...doc, source: 'catalog', syncedAt: now, deletedAt: null } }
        : { $set: { ...doc, syncedAt: now, deletedAt: null }, $setOnInsert: { source, ...(doc.topLevel === undefined ? { topLevel: true } : {}) } },
      upsert: true,
    },
  }));
  for (let i = 0; i < ops.length; i += 500) await Dataset.bulkWrite(ops.slice(i, i + 500), { ordered: false });
  let removed = 0;
  if (source === 'catalog') {
    const res = await Dataset.deleteMany({ source: 'catalog', name: { $nin: docs.map((d) => d.name) } });
    removed = res.deletedCount;
  }
  return { loaded: docs.length, removed, source };
}

export async function loadJsonFile(file, source) {
  const payload = JSON.parse(await fsp.readFile(file, 'utf8'));
  return loadDatasets(payload, source);
}

/**
 * Re-export the catalog from eval_project and load it. With `verify` (or when no verification
 * exists yet) every leaf task is first built offline by verify_datasets.py (~5 min), so only
 * datasets that really load count as runnable.
 */
export function syncCatalog({ verify = false } = {}) {
  if (syncing) return syncing;
  syncState.running = true;
  syncing = (async () => {
    try {
      if (verify || !fs.existsSync(config.verifiedFile)) {
        syncState.phase = 'verifying';
        broadcast('datasets:sync', { ...syncState });
        syncState.lastVerify = await runPythonJson('verify_datasets.py', [config.verifiedFile, '--workers', '4'], { timeoutMs: 90 * 60 * 1000 });
      }
      syncState.phase = 'exporting';
      broadcast('datasets:sync', { ...syncState });
      const out = await runPythonJson('export_catalog.py', [config.catalogFile, '--verified', config.verifiedFile]);
      const result = await loadJsonFile(config.catalogFile, 'catalog');
      Object.assign(syncState, { lastSync: new Date(), lastError: null, lastResult: { ...out, ...result, inventory: await refreshInventory() } });
      return syncState.lastResult;
    } catch (err) {
      syncState.lastError = String(err.message || err);
      throw err;
    } finally {
      syncState.running = false;
      syncState.phase = null;
      syncing = null;
      broadcast('datasets:sync', { ...syncState });
    }
  })();
  return syncing;
}

async function loadUserJsonFiles() {
  const results = [];
  let files = [];
  try {
    files = (await fsp.readdir(config.datasetJsonDir)).filter((f) => f.endsWith('.json'));
  } catch {
    return results;
  }
  for (const f of files) {
    try {
      results.push({ file: f, ...(await loadJsonFile(path.join(config.datasetJsonDir, f), `json:${f}`)) });
    } catch (err) {
      results.push({ file: f, error: String(err.message || err) });
    }
  }
  return results;
}

/** At server start: load the catalog (exporting it first if it is missing) and datasets/*.json; watch the folder. */
export async function autoloadDatasets(log = console) {
  try {
    if (fs.existsSync(config.catalogFile)) {
      const r = await loadJsonFile(config.catalogFile, 'catalog');
      syncState.lastResult = r;
      log.info?.(`datasets: ${r.loaded} loaded from ${path.relative(process.cwd(), config.catalogFile)}`);
    } else {
      log.info?.('datasets: no catalog yet, exporting from eval_project in the background');
      syncCatalog().then((r) => log.info?.(`datasets: catalog exported (${r.loaded})`))
        .catch((e) => log.error?.(`datasets: export failed: ${e.message}`));
    }
  } catch (err) {
    log.error?.(`datasets: cannot load catalog: ${err.message}`);
  }
  for (const r of await loadUserJsonFiles()) {
    log.info?.(`datasets: ${r.file}: ${r.error ? `ERROR ${r.error}` : `${r.loaded} loaded`}`);
  }
  try {
    await fsp.mkdir(config.datasetJsonDir, { recursive: true });
    let timer = null;
    fs.watch(config.datasetJsonDir, (_event, file) => {
      if (!file || !file.endsWith('.json')) return;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const full = path.join(config.datasetJsonDir, file);
        if (!fs.existsSync(full)) return;
        try {
          const r = await loadJsonFile(full, `json:${file}`);
          log.info?.(`datasets: ${file} changed, ${r.loaded} loaded`);
          broadcast('datasets:changed', { file, ...r });
        } catch (err) {
          log.error?.(`datasets: ${file}: ${err.message}`);
        }
      }, 400);
    });
  } catch { /* watching is a convenience */ }
}

/** Build a dataset offline (python) for its exact leaf tasks, types and document counts. */
export async function inspectDataset(name) {
  const result = await runPythonJson('inspect_dataset.py', [name], { timeoutMs: 15 * 60 * 1000 });
  const ok = result.tasks.filter((t) => t.status === 'ok');
  const update = {
    inspected: { at: new Date(), tasks: result.tasks },
    nDocs: ok.reduce((s, t) => s + (t.n_docs || 0), 0),
    requestTypes: [...new Set(ok.map((t) => t.request_type).filter(Boolean))].sort(),
  };
  return Dataset.findOneAndUpdate({ name }, { $set: update }, { new: true });
}
