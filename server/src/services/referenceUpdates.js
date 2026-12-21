/**
 * Keeping published scores of the latest models up to date.
 *
 *   1. Folder watch: a model-card table added to or changed in eval_dashboard/references/*.yaml is imported
 *      within seconds (scripts/build-reference-tables.py writes them; any text editor works too).
 *   2. Schedule: every `everyHours` (administrators set it on Reference -> Sources) the chosen sources are
 *      imported again: 'cards' (references/*.yaml), 'project' (eval_project configs/references), and the
 *      online leaderboards 'evalplus', 'leaderboard_v2', 'leaderboard_v1' (downloaded again; skipped with an
 *      error entry when there is no network, the cached copy stays).
 *   3. Change log: every run records, per source, the models that are new and the scores added / changed /
 *      removed; new models are announced to open pages (socket event references:updated).
 * Settings and the last 50 runs are kept in the `settings` collection (keys referenceUpdates, referenceUpdateLog).
 * Sources in the Trash are skipped.
 */
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { EntryResult, Setting, Suite } from '../models/index.js';
import { broadcast } from '../socket.js';
import {
  importDashboardReferences, importEvalPlus, importLeaderboardV1, importLeaderboardV2, importProjectReferences, importState,
} from './references.js';

export const UPDATE_SOURCES = ['cards', 'project', 'evalplus', 'leaderboard_v2', 'leaderboard_v1'];
const KEY = 'referenceUpdates';
const LOG_KEY = 'referenceUpdateLog';
const LOG_MAX = 50;
const defaults = () => ({ enabled: false, everyHours: 24, sources: ['cards', 'project', 'evalplus'], watchFolder: true });
let settings = null;
let timer = null;
let watcher = null;
export const updateState = { running: false, trigger: null, startedAt: null, lastRunAt: null, nextRunAt: null };

export async function referenceUpdateSettings() {
  if (!settings) settings = { ...defaults(), ...((await Setting.findOne({ key: KEY }).lean())?.value || {}) };
  return settings;
}

export async function saveReferenceUpdateSettings(patch = {}, user = null) {
  const next = { ...(await referenceUpdateSettings()) };
  const bad = (m) => Object.assign(new Error(m), { status: 400 });
  if (patch.enabled !== undefined) { if (typeof patch.enabled !== 'boolean') throw bad('enabled is true or false'); next.enabled = patch.enabled; }
  if (patch.watchFolder !== undefined) { if (typeof patch.watchFolder !== 'boolean') throw bad('watchFolder is true or false'); next.watchFolder = patch.watchFolder; }
  if (patch.everyHours !== undefined) {
    const h = Number(patch.everyHours);
    if (!Number.isFinite(h) || h < 1 || h > 24 * 30) throw bad('everyHours is a number from 1 to 720');
    next.everyHours = h;
  }
  if (patch.sources !== undefined) {
    if (!Array.isArray(patch.sources) || patch.sources.some((s) => !UPDATE_SOURCES.includes(s))) throw bad(`sources: any of ${UPDATE_SOURCES.join(', ')}`);
    next.sources = [...new Set(patch.sources)];
  }
  await Setting.updateOne({ key: KEY }, { $set: { value: next, updatedBy: user?._id || null } }, { upsert: true });
  settings = next;
  await schedule();
  watchFolder();
  return next;
}

export async function updateLog() {
  return (await Setting.findOne({ key: LOG_KEY }).lean())?.value || [];
}

/* ------------------------------------------------------------------ diff */
async function snapshot() {
  const rows = await EntryResult.find({ 'headline.metric': 'published' }, { modelName: 1, suiteName: 1, entry: 1, 'headline.value': 1 }).lean();
  const scores = new Map();
  for (const r of rows) scores.set(`${r.suiteName}\t${r.modelName}\t${r.entry}`, r.headline?.value);
  return scores;
}

function diff(before, after) {
  const per = new Map();
  const src = (k) => { const s = k.split('\t')[0]; if (!per.has(s)) per.set(s, { source: s, added: 0, changed: 0, removed: 0, newModels: new Set() }); return per.get(s); };
  const modelsBefore = new Set([...before.keys()].map((k) => k.split('\t').slice(0, 2).join('\t')));
  for (const [k, v] of after) {
    if (!before.has(k)) {
      const p = src(k); p.added += 1;
      const sm = k.split('\t').slice(0, 2).join('\t');
      if (!modelsBefore.has(sm)) p.newModels.add(k.split('\t')[1]);
    } else if (Math.abs((before.get(k) ?? 0) - (v ?? 0)) > 1e-9) src(k).changed += 1;
  }
  for (const k of before.keys()) if (!after.has(k)) src(k).removed += 1;
  const sources = [...per.values()].map((p) => ({ ...p, newModels: [...p.newModels].sort() })).filter((p) => p.added || p.changed || p.removed);
  // models no source had before (not just new in one source)
  const anyBefore = new Set([...before.keys()].map((k) => k.split('\t')[1]));
  const newModels = [...new Set([...after.keys()].map((k) => k.split('\t')[1]))].filter((m) => !anyBefore.has(m)).sort();
  return { sources, newModels };
}

/* -------------------------------------------------------------------- run */
const IMPORTS = {
  cards: () => importDashboardReferences(),
  project: () => importProjectReferences(),
  evalplus: () => importEvalPlus({ refresh: true }),
  leaderboard_v2: () => importLeaderboardV2({ refresh: true }),
  leaderboard_v1: () => importLeaderboardV1({ refresh: true }),
};

/** Import the given sources again and log what changed. trigger: schedule | manual | folder. */
export async function runReferenceUpdate({ sources, trigger = 'manual', user = null } = {}) {
  if (updateState.running || importState.running) throw Object.assign(new Error('an import is running; try again when it has finished'), { status: 409 });
  const list = sources?.length ? sources : (await referenceUpdateSettings()).sources;
  Object.assign(updateState, { running: true, trigger, startedAt: new Date() });
  Object.assign(importState, { running: true, kind: `update (${trigger})`, message: 'starting', lastError: null });
  broadcast('references:import', { ...importState });
  const results = [];
  let before = null;
  let entry = null;
  try {
    before = await snapshot();
    for (const s of list) {
      importState.message = `importing ${s}`;
      broadcast('references:import', { ...importState });
      const t0 = Date.now();
      try {
        const r = await IMPORTS[s]();
        results.push({ source: s, ok: true, ms: Date.now() - t0, tables: Array.isArray(r) ? r.length : 1 });
      } catch (err) {
        results.push({ source: s, ok: false, ms: Date.now() - t0, error: err.message }); // e.g. offline: the cached copy stays
      }
    }
    const changes = diff(before, await snapshot());
    entry = { at: new Date(), trigger, by: user?.username || null, results, ...changes };
    const log = [entry, ...(await updateLog())].slice(0, LOG_MAX);
    await Setting.updateOne({ key: LOG_KEY }, { $set: { value: log } }, { upsert: true });
    if (changes.newModels.length || changes.sources.length) broadcast('references:updated', { newModels: changes.newModels, sources: changes.sources.map((x) => x.source) });
    importState.lastResult = entry;
    importState.message = 'done';
    return entry;
  } catch (err) {
    importState.lastError = err.message;
    importState.message = 'failed';
    throw err;
  } finally {
    Object.assign(updateState, { running: false, lastRunAt: new Date() });
    Object.assign(importState, { running: false, finishedAt: new Date() });
    broadcast('references:import', { ...importState });
    await schedule();
  }
}

/* --------------------------------------------------------------- schedule */
async function schedule() {
  clearTimeout(timer);
  const s = await referenceUpdateSettings();
  if (!s.enabled) { updateState.nextRunAt = null; return; }
  const last = (await updateLog()).find((e) => e.trigger === 'schedule' || e.trigger === 'manual');
  const due = last ? new Date(last.at).getTime() + s.everyHours * 3600e3 : Date.now() + 60e3; // first run a minute after enabling
  updateState.nextRunAt = new Date(Math.max(due, Date.now() + 60e3));
  // a timer of at most 6 h, so a changed clock or a long interval never overflows setTimeout
  timer = setTimeout(async () => {
    if (Date.now() + 1000 < updateState.nextRunAt.getTime()) { schedule(); return; }
    try { await runReferenceUpdate({ trigger: 'schedule' }); } catch { await schedule(); }
  }, Math.min(updateState.nextRunAt.getTime() - Date.now(), 6 * 3600e3));
  timer.unref?.();
}

function watchFolder() {
  const on = settings?.watchFolder !== false;
  if (!on) { watcher?.close(); watcher = null; return; }
  if (watcher) return;
  try {
    let t = null;
    watcher = fs.watch(config.referencesDir, (_e, file) => {
      if (!file || !/\.ya?ml$/i.test(file)) return;
      clearTimeout(t);
      t = setTimeout(() => {
        runReferenceUpdate({ sources: ['cards'], trigger: 'folder' })
          .catch(() => setTimeout(() => runReferenceUpdate({ sources: ['cards'], trigger: 'folder' }).catch(() => {}), 30e3));
      }, 1500);
    });
  } catch { /* no folder: nothing to watch */ }
}

/** At server start (after autoloadReferences). */
export async function startReferenceUpdates(log = console) {
  const s = await referenceUpdateSettings();
  watchFolder();
  await schedule();
  log.info?.(`references: automatic updates ${s.enabled ? `every ${s.everyHours} h (${s.sources.join(', ')}), next ${updateState.nextRunAt?.toISOString()}` : 'off'}${s.watchFolder ? '; watching references/' : ''}`);
}

/** Newest model-card tables (for the Sources page: how fresh the data is). */
export async function freshness() {
  const cards = await Suite.find({ category: 'reference' }, { name: 1, 'reference.importedAt': 1, 'reference.retrievedAt': 1, 'reference.file': 1 }).lean();
  const files = cards.filter((c) => c.reference?.file?.startsWith('references/')).map((c) => {
    let mtime = null;
    try { mtime = fs.statSync(path.join(config.referencesDir, path.basename(c.reference.file))).mtime; } catch { /* gone */ }
    return { key: c.name, file: c.reference.file, mtime };
  });
  return { nCards: files.length, newestCard: files.sort((a, b) => new Date(b.mtime || 0) - new Date(a.mtime || 0))[0] || null };
}
