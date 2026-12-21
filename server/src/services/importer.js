// Read evalkit job folders (outputs/jobs/<job_id>/, layout in evalkit/storage/files.py)
// into MongoDB: one TaskResult per finished leaf task, one EntryResult per suite entry,
// and (optionally) one Sample per evaluated document.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { config } from '../config.js';
import { EntryResult, Evaluation, Sample, TaskResult } from '../models/index.js';
import { choosePrimary, isNum, isProportion, summarizeEntry } from './stats.js';
import { liveJob } from './liveJobs.js';

const FINISHED = new Set(['done', 'awaiting_sandbox']);

export async function readJson(file) {
  return JSON.parse(await fsp.readFile(file, 'utf8'));
}

export async function readManifest(jobDir) {
  return readJson(path.join(jobDir, 'job.json'));
}

/** Folder of one leaf task: tasks/<task> (flat / no subtasks) or tasks/<entry>/<task>. */
export function taskDir(jobDir, manifest, task) {
  const flat = path.join(jobDir, 'tasks', task);
  const entry = manifest.tasks?.[task]?.suite_entry || task;
  if (entry === task || fs.existsSync(path.join(flat, 'subset.json')) || fs.existsSync(path.join(flat, 'result.json'))) {
    return flat;
  }
  return path.join(jobDir, 'tasks', entry, task);
}

const cut = (value, limit) => {
  if (typeof value === 'string') return value.length > limit ? { v: `${value.slice(0, limit)}…`, t: true } : { v: value, t: false };
  if (Array.isArray(value)) {
    let t = false;
    const v = value.slice(0, 64).map((x) => { const r = cut(x, limit); t = t || r.t; return r.v; });
    return { v, t: t || value.length > 64 };
  }
  return { v: value, t: false };
};

const toDate = (s) => (s ? new Date(s) : undefined);
const quantile = (sorted, q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : null);

const pickRow = (r) => ({
  metric: r.metric, filter: r.filter, value: isNum(r.value) ? r.value : null, stderr: isNum(r.stderr) ? r.stderr : null,
  ci95_low: isNum(r.ci95_low) ? r.ci95_low : null, ci95_high: isNum(r.ci95_high) ? r.ci95_high : null,
  higher_is_better: r.higher_is_better, n_evaluated: r.n_evaluated, n_total: r.n_total, num_fewshot: r.num_fewshot,
});

/** Stream samples.jsonl: stats always, Sample documents when enabled. */
async function importSamples(evaluation, task, entry, file, primary, withSamples) {
  const latencies = [];
  let n = 0; let promptTok = 0; let promptN = 0; let outTok = 0; let outN = 0; let errors = 0; let unfinished = 0;
  let scored = 0; let scoreSum = 0;
  if (withSamples) await Sample.deleteMany({ evaluation: evaluation._id, task });
  let batch = [];
  const flush = async () => {
    if (batch.length) await Sample.insertMany(batch, { ordered: false });
    batch = [];
  };
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    n += 1;
    if (isNum(rec.latency_s)) latencies.push(rec.latency_s);
    if (isNum(rec.prompt_tokens)) { promptTok += rec.prompt_tokens; promptN += 1; }
    if (isNum(rec.output_tokens)) { outTok += rec.output_tokens; outN += 1; }
    if (rec.request_errors?.length) errors += 1;
    if (rec.thinking_finished === false) unfinished += 1;
    const metrics = Object.fromEntries(Object.entries(rec.filters || {}).map(([f, v]) => [f, v?.metrics || {}]));
    const raw = primary ? metrics[primary.filter]?.[primary.metric] : undefined;
    const score = typeof raw === 'boolean' ? Number(raw) : (isNum(raw) ? raw : null);
    if (score !== null) { scored += 1; scoreSum += score; }
    if (!withSamples) continue;
    const limit = config.sampleTextLimit;
    const prompt = cut(rec.prompt ?? '', limit);
    const outputs = cut(rec.outputs, limit);
    const gold = cut(rec.gold, Math.min(limit, 2000));
    const extracted = primary ? rec.filters?.[primary.filter]?.extracted : Object.values(rec.filters || {})[0]?.extracted;
    const ext = cut(extracted, 2000);
    batch.push({
      evaluation: evaluation._id, task, entry, docId: Number(rec.doc_id), requestType: rec.request_type, score, metrics,
      prompt: prompt.v, gold: gold.v, outputs: outputs.v, extracted: ext.v,
      options: rec.options ? rec.options.slice(0, 32).map((o) => ({ ...o, text: cut(o.text, 500).v })) : null,
      promptTokens: rec.prompt_tokens, outputTokens: rec.output_tokens, latencyS: rec.latency_s,
      requestErrors: (rec.request_errors || []).map(String).slice(0, 5), thinkingFinished: rec.thinking_finished,
      docMeta: rec.doc_meta || {}, truncated: prompt.t || outputs.t || gold.t || ext.t,
    });
    if (batch.length >= 1000) await flush();
  }
  await flush();
  latencies.sort((a, b) => a - b);
  return {
    n_samples: n,
    latency_mean: latencies.length ? latencies.reduce((s, x) => s + x, 0) / latencies.length : null,
    latency_p50: quantile(latencies, 0.5),
    latency_p95: quantile(latencies, 0.95),
    latency_total: latencies.reduce((s, x) => s + x, 0),
    prompt_tokens_mean: promptN ? promptTok / promptN : null,
    output_tokens_mean: outN ? outTok / outN : null,
    output_tokens_total: outN ? outTok : null,
    n_request_errors: errors,
    n_thinking_unfinished: unfinished,
    score_mean: scored ? scoreSum / scored : null,
    n_scored: scored,
  };
}

/** Suite entries whose results were removed from this evaluation (never imported again). */
export async function excludedEntrySet(evaluationId) {
  const ev = await Evaluation.findById(evaluationId, { excludedEntries: 1 }).lean();
  return new Set((ev?.excludedEntries || []).map((x) => x.entry));
}

/**
 * Remove the stored results of some benchmarks (suite entries) of an evaluation, e.g. because they
 * are wrong, and remember them so that imports skip them. Soft delete: the TaskResult / EntryResult /
 * Sample documents get deletedAt (models/softDelete.js hides them everywhere) and deletedNote
 * EXCLUDED_NOTE, so restoreEntries() brings them back as they were, even when the job folder is gone.
 */
export const EXCLUDED_NOTE = 'benchmark removed from the evaluation';
export async function excludeEntries(evaluation, entries, { reason = '', user = null } = {}) {
  const tasks = (await TaskResult.find({ evaluation: evaluation._id, entry: { $in: entries } }, { task: 1 }).lean()).map((t) => t.task);
  const mark = { $set: { deletedAt: new Date(), deletedBy: user?._id || null, deletedNote: EXCLUDED_NOTE } };
  await Promise.all([
    TaskResult.updateMany({ evaluation: evaluation._id, entry: { $in: entries }, deletedAt: null }, mark),
    EntryResult.updateMany({ evaluation: evaluation._id, entry: { $in: entries }, deletedAt: null }, mark),
    Sample.updateMany({ evaluation: evaluation._id, deletedAt: null, $or: [{ entry: { $in: entries } }, { task: { $in: tasks } }] }, mark),
  ]);
  const have = new Set((evaluation.excludedEntries || []).map((x) => x.entry));
  const add = entries.filter((e) => !have.has(e)).map((entry) => ({ entry, reason: String(reason || '').slice(0, 300),
    by: user?._id || null, byName: user?.displayName || user?.username || null, at: new Date() }));
  await Evaluation.updateOne({ _id: evaluation._id }, { $push: { excludedEntries: { $each: add } } });
  const summary = await refreshSummary(evaluation);
  return { excluded: entries, tasks: tasks.length, summary };
}

/**
 * Undo excludeEntries(): forget the exclusion and show the removed documents again. Results removed before
 * soft delete existed (deleted for good) are imported again from the job folder.
 */
export async function restoreEntries(evaluation, entries) {
  await Evaluation.updateOne({ _id: evaluation._id }, { $pull: { excludedEntries: { entry: { $in: entries } } } });
  const q = { evaluation: evaluation._id, deletedNote: EXCLUDED_NOTE };
  const unmark = { $set: { deletedAt: null, deletedBy: null }, $unset: { deletedNote: 1 } };
  const back = await TaskResult.updateMany({ ...q, entry: { $in: entries } }, unmark);
  const tasks0 = (await TaskResult.find({ evaluation: evaluation._id, entry: { $in: entries } }, { task: 1 }).lean()).map((t) => t.task);
  await Promise.all([
    EntryResult.updateMany({ ...q, entry: { $in: entries } }, unmark),
    Sample.updateMany({ ...q, $or: [{ entry: { $in: entries } }, { task: { $in: tasks0 } }] }, unmark),
  ]);
  if (back.modifiedCount) {
    await refreshSummary(evaluation);
    return { restored: entries, imported: back.modifiedCount };
  }
  if (!evaluation.jobDir || !fs.existsSync(path.join(evaluation.jobDir, 'job.json'))) {
    return { restored: entries, imported: 0, note: 'the evalkit job folder is gone: the results cannot be read again' };
  }
  const manifest = await readManifest(evaluation.jobDir);
  const tasks = Object.entries(manifest.tasks || {}).filter(([n, t]) => entries.includes(t.suite_entry || n)).map(([n]) => n);
  const r = await importJobResults(evaluation, evaluation.jobDir, { force: true, tasks, manifest });
  return { restored: entries, imported: r.imported };
}

/** Import one finished leaf task. Returns the TaskResult or null if it has no result yet (or its benchmark was removed). */
export async function importTask(evaluation, jobDir, manifest, task) {
  const entryName = manifest.tasks?.[task]?.suite_entry || task;
  if ((await excludedEntrySet(evaluation._id)).has(entryName)) return null;
  const dir = taskDir(jobDir, manifest, task);
  const resultFile = path.join(dir, 'result.json');
  if (!fs.existsSync(resultFile)) return null;
  const result = await readJson(resultFile);
  const rows = (result.rows || []).filter((r) => isNum(r.value)).map(pickRow);
  const primary = choosePrimary(rows);
  const ctx = result.context || {};
  const info = manifest.tasks?.[task] || {};
  const started = toDate(ctx.started_at);
  const finished = toDate(ctx.finished_at);
  const samplesFile = path.join(dir, 'samples.jsonl');
  const stats = fs.existsSync(samplesFile)
    ? await importSamples(evaluation, task, info.suite_entry || task, samplesFile, primary, config.importSamples)
    : null;
  return TaskResult.findOneAndUpdate(
    { evaluation: evaluation._id, task },
    {
      $set: {
        jobId: manifest.job_id, modelName: manifest.model?.name, suiteName: manifest.suite?.name, task,
        entry: info.suite_entry || task, requestType: ctx.request_type || info.request_type, dataset: ctx.dataset || info.dataset,
        rows, primary, scoring: (result.rows?.[0]?.scoring) || ctx.scoring, generation: ctx.generation, subset: ctx.subset,
        startedAt: started, finishedAt: finished,
        durationS: started && finished ? (finished - started) / 1000 : null, stats,
      },
    },
    { upsert: true, new: true },
  );
}

/** Recompute the EntryResult of each given suite entry from its TaskResults. */
export async function refreshEntries(evaluation, manifest, entries) {
  const tasksByEntry = new Map();
  for (const [task, info] of Object.entries(manifest.tasks || {})) {
    const entry = info.suite_entry || task;
    if (!tasksByEntry.has(entry)) tasksByEntry.set(entry, []);
    tasksByEntry.get(entry).push(task);
  }
  for (const entry of entries) {
    const tasks = tasksByEntry.get(entry) || [];
    const results = await TaskResult.find({ evaluation: evaluation._id, task: { $in: tasks } }).lean();
    if (!results.length) { await EntryResult.deleteOne({ evaluation: evaluation._id, entry }); continue; }
    const summary = summarizeEntry(results, tasks.length);
    await EntryResult.findOneAndUpdate(
      { evaluation: evaluation._id, entry },
      {
        $set: {
          jobId: manifest.job_id, modelName: manifest.model?.name, suiteName: manifest.suite?.name, entry,
          requestTypes: [...new Set(results.map((r) => r.requestType).filter(Boolean))],
          ...summary,
          finishedAt: results.reduce((m, r) => (r.finishedAt && (!m || r.finishedAt > m) ? r.finishedAt : m), null),
        },
      },
      { upsert: true },
    );
  }
}

/** Evaluation-level summary for lists: number of entries and the mean of proportion headlines. */
export async function refreshSummary(evaluation) {
  const entries = await EntryResult.find({ evaluation: evaluation._id }).lean();
  const props = entries.map((e) => e.headline).filter((h) => h && isNum(h.value) && isProportion(h.metric));
  const summary = {
    nEntries: entries.length,
    nComplete: entries.filter((e) => e.complete).length,
    meanScore: props.length ? props.reduce((s, h) => s + h.value, 0) / props.length : null,
    nTaskResults: await TaskResult.countDocuments({ evaluation: evaluation._id }),
  };
  await Evaluation.updateOne({ _id: evaluation._id }, { $set: { summary } });
  return summary;
}

/** Import every finished task of a job that is not imported yet (or all with `force`). */
export async function importJobResults(evaluation, jobDir, { force = false, tasks = null, manifest: given = null } = {}) {
  if (!given && liveJob(jobDir)) throw Object.assign(new Error('this job is running: its results are imported as tasks finish'), { status: 409 });
  const manifest = given || await readManifest(jobDir);
  // a task still `awaiting_sandbox` in a running job gets its files rewritten by the scoring: wait for it
  const ready = manifest.status === 'running' ? new Set(['done']) : FINISHED;
  const done = Object.entries(manifest.tasks || {}).filter(([, t]) => ready.has(t.status)).map(([n]) => n);
  let wanted = tasks ? done.filter((t) => tasks.includes(t)) : done;
  if (!force && !tasks) {
    const have = new Set((await TaskResult.find({ evaluation: evaluation._id }, { task: 1 }).lean()).map((r) => r.task));
    wanted = wanted.filter((t) => !have.has(t));
  }
  const entries = new Set();
  let imported = 0;
  for (const task of wanted) {
    const r = await importTask(evaluation, jobDir, manifest, task);
    if (r) { entries.add(r.entry); imported += 1; }
  }
  if (entries.size) await refreshEntries(evaluation, manifest, [...entries]);
  await refreshSummary(evaluation);
  return { imported, entries: entries.size, manifest };
}

export const MANIFEST_STATUS = { finished: 'completed', failed: 'error', running: 'running' };

/** Progress block of an Evaluation from a job manifest. */
export function progressFromManifest(manifest) {
  const tasks = Object.entries(manifest.tasks || {}).map(([name, t], i) => ({
    name, entry: t.suite_entry, requestType: t.request_type, nDocs: t.n_total, status: t.status || 'pending',
    index: i + 1, error: t.error || undefined,
  }));
  const nDone = tasks.filter((t) => FINISHED.has(t.status)).length;
  const running = tasks.find((t) => t.status === 'running');
  return {
    nTasks: tasks.length, nDone, nFailed: tasks.filter((t) => t.status === 'failed').length,
    current: running ? { task: running.name, entry: running.entry, index: running.index, nDocs: running.nDocs } : null,
    remaining: tasks.filter((t) => !FINISHED.has(t.status)).map((t) => t.name), tasks, lastEventAt: new Date(),
  };
}

/** Create (or refresh) an Evaluation for an existing evalkit job folder. */
export async function importJobFolder(jobDir, { force = false } = {}) {
  const manifest = await readManifest(jobDir);
  let evaluation = await Evaluation.findOne({ jobId: manifest.job_id });
  const status = MANIFEST_STATUS[manifest.status] || 'error';
  if (!evaluation) {
    evaluation = await Evaluation.create({
      name: manifest.job_id, origin: 'imported', jobId: manifest.job_id, jobDir,
      modelName: manifest.model?.name, suiteName: manifest.suite?.name, modelSnapshot: manifest.model,
      suiteSnapshot: manifest.suite, options: { subset: manifest.subset, settings: manifest.settings },
      status, createdAt: toDate(manifest.created_at) || new Date(), startedAt: toDate(manifest.created_at),
      finishedAt: toDate(manifest.finished_at), progress: progressFromManifest(manifest),
      error: status === 'error' ? Object.values(manifest.tasks || {}).find((t) => t.error)?.error || 'job failed' : undefined,
    });
  } else if (evaluation.origin === 'imported' || force) {
    evaluation.set({ status: evaluation.origin === 'imported' ? status : evaluation.status, jobDir,
      progress: progressFromManifest(manifest), finishedAt: toDate(manifest.finished_at) });
    await evaluation.save();
  }
  const res = await importJobResults(evaluation, jobDir, { force, manifest });
  if (evaluation.origin === 'imported') await fillTimesFromResults(evaluation, jobDir, manifest);
  return { evaluation, imported: res.imported, jobId: manifest.job_id };
}

/**
 * Imported jobs: per-task start/finish times come from result.json (job.json has none), and a job
 * that stopped without `finished_at` (failed / interrupted) ends at its last write, not "now".
 */
async function fillTimesFromResults(evaluation, jobDir, manifest) {
  const results = await TaskResult.find({ evaluation: evaluation._id }, { task: 1, startedAt: 1, finishedAt: 1 }).lean();
  const byTask = new Map(results.map((r) => [r.task, r]));
  const tasks = (evaluation.progress?.tasks || []).map((t) => {
    const r = byTask.get(t.name);
    const plain = typeof t.toObject === 'function' ? t.toObject() : t;
    return r ? { ...plain, startedAt: r.startedAt, finishedAt: r.finishedAt } : plain;
  });
  let finishedAt = evaluation.finishedAt;
  if (!finishedAt && manifest.status !== 'running') {
    const last = results.reduce((m, r) => (r.finishedAt && (!m || r.finishedAt > m) ? r.finishedAt : m), null);
    try {
      const st = await fsp.stat(path.join(jobDir, 'job.json'));
      finishedAt = last && last > st.mtime ? last : st.mtime;
    } catch {
      finishedAt = last;
    }
  }
  await Evaluation.updateOne({ _id: evaluation._id }, { $set: { 'progress.tasks': tasks, finishedAt } });
}

/** All job folders under the configured import roots (and the dashboard's own job folder). */
export async function listJobFolders() {
  const roots = [...new Set([...config.importJobDirs, config.jobsDir])];
  const out = [];
  for (const root of roots) {
    let names = [];
    try { names = await fsp.readdir(root); } catch { continue; }
    for (const name of names) {
      const dir = path.join(root, name);
      if (!fs.existsSync(path.join(dir, 'job.json'))) continue;
      try {
        const live = liveJob(dir); // running in this server: use its in-memory manifest, never the file
        const m = live ? { ...live.manifest(), status: 'running' } : await readManifest(dir);
        const done = Object.values(m.tasks || {}).filter((t) => FINISHED.has(t.status)).length;
        out.push({ jobId: m.job_id, dir, root, model: m.model?.name, suite: m.suite?.name, status: m.status,
          createdAt: m.created_at, finishedAt: m.finished_at, nTasks: Object.keys(m.tasks || {}).length, nDone: done,
          subset: m.subset });
      } catch { /* half-written manifest */ }
    }
  }
  const known = new Set((await Evaluation.find({ jobId: { $in: out.map((j) => j.jobId) } }, { jobId: 1 }).lean()).map((e) => e.jobId));
  return out.map((j) => ({ ...j, imported: known.has(j.jobId) })).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

/** Read the full (untruncated) record of one document from samples.jsonl. */
export async function readFullSample(evaluation, task, docId) {
  if (!evaluation.jobDir) return null;
  const live = liveJob(evaluation.jobDir);
  const manifest = live ? live.manifest() : await readManifest(evaluation.jobDir);
  const file = path.join(taskDir(evaluation.jobDir, manifest, task), 'samples.jsonl');
  if (!fs.existsSync(file)) return null;
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.includes(`"doc_id": ${docId},`) && !line.includes(`"doc_id":${docId},`)) continue;
    const rec = JSON.parse(line);
    if (Number(rec.doc_id) === Number(docId)) { rl.close(); return rec; }
  }
  return null;
}
