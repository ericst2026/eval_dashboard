/**
 * Runtime folder warmup.
 *
 * `runtime/` holds everything the dashboard generates (MongoDB data, generated YAML, run logs,
 * evalkit job outputs, the dataset catalog). Warmup prepares it before anything else starts:
 *
 *   1. creates every folder of the layout (only folders inside eval_dashboard are created;
 *      folders elsewhere, e.g. EVALKIT_OUTPUT_DIR=project, are only checked, never created),
 *   2. proves each one is writable with a probe file (write + delete),
 *   3. removes leftovers of interrupted writes (stale probe files, *.tmp older than an hour),
 *   4. checks free disk space and that eval_project is where .env says.
 *
 * It does not need MongoDB, so it also runs standalone before mongod (`npm run warmup`).
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { DASHBOARD_ROOT, config as defaultConfig } from '../config.js';

const PROBE_PREFIX = '.warmup-probe-';
const STALE_TMP_MS = 60 * 60 * 1000;
const LOW_DISK_BYTES = 5 * 1024 ** 3;

/** The folders the dashboard writes to. `required`: startup fails when it is not writable. */
export function runtimeLayout(cfg = defaultConfig) {
  return [
    { key: 'runtime', path: cfg.runtimeDir, required: true },
    // MongoDB and evalkit manage their own files: only warmup's own probe files are cleaned there.
    { key: 'mongo', path: path.join(cfg.runtimeDir, 'mongo', 'data'), required: true, cleanTmp: false, note: 'MongoDB data (scripts/start-mongo.ps1)' },
    { key: 'configsModels', path: path.join(cfg.generatedConfigDir, 'models'), required: true, cleanTmp: true, note: 'generated model YAML' },
    { key: 'configsSuites', path: path.join(cfg.generatedConfigDir, 'suites'), required: true, cleanTmp: true, note: 'generated suite YAML' },
    { key: 'logs', path: cfg.logDir, required: true, cleanTmp: true, note: 'one log per evaluation' },
    { key: 'catalog', path: path.dirname(cfg.catalogFile), required: true, cleanTmp: true, note: 'exported dataset catalog' },
    { key: 'jobs', path: cfg.jobsDir, required: true, cleanTmp: false, note: 'evalkit job outputs of dashboard runs' },
    { key: 'datasets', path: cfg.datasetJsonDir, required: false, cleanTmp: false, note: 'your dataset JSON files' },
  ];
}

const inside = (child, parent) => {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

async function exists(p) {
  try { await fs.access(p); return true; } catch { return false; }
}

async function probeWritable(dir) {
  const probe = path.join(dir, `${PROBE_PREFIX}${process.pid}`);
  await fs.writeFile(probe, String(Date.now()));
  await fs.rm(probe, { force: true });
}

/** Remove probe files of crashed warmups and, where allowed, old *.tmp files (top level only). */
async function cleanLeftovers(dir, now, cleanTmp) {
  const removed = [];
  let entries = [];
  try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return removed; }
  for (const e of entries) {
    if (!e.isFile()) continue;
    const isProbe = e.name.startsWith(PROBE_PREFIX);
    const isTmp = cleanTmp && e.name.endsWith('.tmp');
    if (!isProbe && !isTmp) continue;
    const file = path.join(dir, e.name);
    try {
      const st = await fs.stat(file);
      if (isProbe || now - st.mtimeMs > STALE_TMP_MS) {
        await fs.rm(file, { force: true });
        removed.push(file);
      }
    } catch { /* gone already */ }
  }
  return removed;
}

async function freeSpace(dir) {
  try {
    const s = await fs.statfs(dir);
    return { free: s.bavail * s.bsize, total: s.blocks * s.bsize };
  } catch {
    return null;
  }
}

let lastReport = null;
/** Result of the most recent warmup (shown on the System page). */
export const lastWarmup = () => lastReport;

/**
 * Prepare the runtime folders. Returns a report; with `strict`, throws when a required folder
 * cannot be created or written.
 */
export async function warmupRuntime({ cfg = defaultConfig, root = DASHBOARD_ROOT, log, strict = true } = {}) {
  const started = Date.now();
  const dirs = [];
  const warnings = [];
  const cleaned = [];

  // Folders that are not ours (jobs under eval_project with EVALKIT_OUTPUT_DIR=project) are not
  // created here: evalkit creates its own outputs folder when it runs.
  const evalkitOwned = cfg.evalkitOutputDir === null;

  for (const d of runtimeLayout(cfg)) {
    const own = inside(d.path, root);
    const entry = { key: d.key, path: d.path, note: d.note, required: d.required, managed: own, created: false, writable: false };
    try {
      if (!(await exists(d.path))) {
        if (!own) {
          entry.error = evalkitOwned && d.key === 'jobs'
            ? 'not created yet (evalkit creates it on the first run)'
            : 'missing (outside eval_dashboard, not created by warmup)';
          if (d.key === 'jobs' && evalkitOwned) entry.required = false;
          dirs.push(entry);
          continue;
        }
        await fs.mkdir(d.path, { recursive: true });
        entry.created = true;
      }
      if (own) {
        await probeWritable(d.path);
        entry.writable = true;
        cleaned.push(...(await cleanLeftovers(d.path, started, d.cleanTmp)));
      } else {
        entry.writable = null; // not probed: we do not write outside eval_dashboard
      }
    } catch (err) {
      entry.error = err.code ? `${err.code}: ${err.message}` : err.message;
    }
    dirs.push(entry);
  }

  const disk = await freeSpace(cfg.runtimeDir);
  if (disk && disk.free < LOW_DISK_BYTES) {
    warnings.push(`low disk space for runtime/: ${(disk.free / 1024 ** 3).toFixed(1)} GB free (evalkit jobs and samples can take several GB)`);
  }
  if (!(await exists(path.join(cfg.evalProject, 'main.py')))) {
    warnings.push(`eval_project not found: no main.py in ${cfg.evalProject} (EVAL_PROJECT in .env)`);
  }
  for (const d of dirs) if (d.error && !d.required) warnings.push(`${d.key}: ${d.error} (${d.path})`);

  const failed = dirs.filter((d) => d.required && d.error);
  const report = {
    ok: failed.length === 0,
    at: new Date(started).toISOString(),
    ms: Date.now() - started,
    runtimeDir: cfg.runtimeDir,
    dirs,
    created: dirs.filter((d) => d.created).map((d) => d.path),
    cleaned,
    disk,
    warnings,
  };
  lastReport = report;

  if (log) {
    const created = report.created.length ? `, created ${report.created.length} folder(s)` : '';
    const removed = cleaned.length ? `, removed ${cleaned.length} leftover file(s)` : '';
    const free = disk ? `, ${(disk.free / 1024 ** 3).toFixed(1)} GB free` : '';
    log.info(`runtime warmup: ${report.ok ? 'ok' : 'FAILED'} in ${report.ms} ms (${cfg.runtimeDir}${created}${removed}${free})`);
    for (const w of warnings) log.info(`runtime warmup: warning: ${w}`);
    for (const f of failed) log.error(`runtime warmup: ${f.key} ${f.path}: ${f.error}`);
  }
  if (strict && failed.length) {
    throw new Error(`runtime folder not usable: ${failed.map((f) => `${f.path} (${f.error})`).join('; ')}`);
  }
  return report;
}
