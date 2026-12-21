// Starts `python main.py run` for evaluations, follows them through evalkit's progress
// events and imports results as tasks finish.
//
// Status flow:  pending (created, or queued) -> running -> completed | error
//
// Runs do not depend on this server process. main.py is started detached, with its output going
// straight into runtime/logs/<id>.log; the server follows that file (logTail.js) and keeps how far it
// read in the evaluation (runLog.offset). When the server stops, crashes or restarts, main.py goes on;
// at the next start recover() finds it by its pid (and command line), takes its run slot again and
// continues reading the log where the previous server stopped. A run whose process ended meanwhile is
// settled from its log and job.json (completed, or error with its finished tasks kept).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { Dataset, EntryResult, Evaluation, ModelProfile, Sample, Suite, TaskResult } from '../models/index.js';
import { broadcast, emitEvaluation, toRoom } from '../socket.js';
import { cleanModelConfig, cleanSuite, validateModelConfig, validateSuite } from './evalkitSchema.js';
import {
  importJobResults, importTask, MANIFEST_STATUS, progressFromManifest, readManifest, refreshEntries, refreshSummary,
} from './importer.js';
import { registerLiveJobs } from './liveJobs.js';
import { createTail } from './logTail.js';
import { parseErrorLine, parseProgressLine, parseTqdm } from './progressParser.js';
import { pythonEnv } from './python.js';
import { runSettings } from './runSettings.js';
import { ensureYaml, modelYamlFor, suiteYamlData } from './yamlFiles.js';

const FINISHED = new Set(['done', 'awaiting_sandbox']);
const LOG_RING = 400;

/** evalId -> run state */
const active = new Map();
let watchTimer = null;
const watchSeen = new Map(); // evaluation id -> job.json mtime last read

export const isActive = (id) => active.has(String(id));
// never read job.json of these runs (see liveJobs.js)
registerLiveJobs(() => [...active.values()].filter((s) => s.jobDir && !s.exited)
  .map((s) => ({ jobDir: s.jobDir, manifest: () => syntheticManifest(s), status: 'running', id: s.id })));
export const activeCount = () => active.size;

function publicView(ev) {
  const o = typeof ev.toObject === 'function' ? ev.toObject() : ev;
  return {
    _id: o._id, name: o.name, status: o.status, queued: o.queued, modelName: o.modelName, suiteName: o.suiteName,
    jobId: o.jobId, progress: o.progress, error: o.error, startedAt: o.startedAt, finishedAt: o.finishedAt,
    createdAt: o.createdAt, summary: o.summary, exitCode: o.exitCode, origin: o.origin, watch: o.watch,
    owner: o.owner, visibility: o.visibility || 'public', cancelRequested: Boolean(o.cancelRequested),
  };
}

export function emitUpdate(ev) {
  emitEvaluation(ev._id, 'evaluation:update', publicView(ev));
}

/* ------------------------------------------------------------ preparation */
// Model settings that change what the model is asked or how it answers, with evalkit's defaults
// (evalkit/runner/executor.py GENERATION_SETTINGS): a resumed job must keep them, or its results would
// mix two configurations (evalkit refuses such a resume). Everything else (URLs, concurrency, timeout,
// retries, tokenizer, device, ...) may change between attempts: Resume uses the model's current values.
export const GENERATION_SETTINGS = {
  served_model_name: '', model_path: null, endpoint: 'completions', gen_kwargs: {}, task_gen_kwargs: {}, max_gen_toks: 256,
  max_length: 4096, apply_chat_template: false, chat_template_args: {}, system_instruction: null, chat_extra_body: {},
  thinking: null, think_end_token: '</think>',
};
const IGNORED_FOR_RESUME = new Set(['name', 'description']);
const stable = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
const show = (v) => (v === undefined ? 'unset' : typeof v === 'string' ? v : stable(v));

/** Differences between the model settings of the last attempt and now: {generation: [keys], other: ['key a → b']} */
export function modelSettingChanges(before = {}, after = {}) {
  const generation = [];
  const other = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(after), ...Object.keys(GENERATION_SETTINGS)])) {
    if (IGNORED_FOR_RESUME.has(key)) continue;
    const dflt = Object.hasOwn(GENERATION_SETTINGS, key) ? GENERATION_SETTINGS[key] : undefined;
    const a = before[key] ?? dflt;
    const b = after[key] ?? dflt;
    if (stable(a) === stable(b)) continue;
    if (Object.hasOwn(GENERATION_SETTINGS, key)) generation.push(key);
    else other.push(`${key} ${show(a)} → ${show(b)}`);
  }
  return { generation, other };
}

/**
 * Generation settings that belong to a dataset (task) itself (Datasets page): applied in every suite
 * that uses it, between the suite's defaults and the suite entry's own gen_kwargs (which win). evalkit
 * replaces the suite defaults' gen_kwargs by an entry's, so the defaults are merged in here.
 */
/*
 * Where generation settings come from, later wins (evalkit/generation.py task_overrides + the dashboard):
 *   1. lm-eval defaults (temperature 0, max_gen_toks 256, until = few-shot delimiter) if the task YAML has none
 *   2. the task YAML's generation_kwargs
 *   3. model profile gen_kwargs (tasks designed to sample, YAML do_sample: true, keep their sampling keys
 *      and every key they set)
 *   4. suite entry gen_kwargs. The dashboard builds them here as suite defaults.gen_kwargs < the task's own
 *      settings (Datasets page, Dataset.genKwargs) < the entry's gen_kwargs. Without task settings evalkit's
 *      rule applies unchanged: an entry with its own gen_kwargs replaces the defaults' gen_kwargs.
 *   5. model profile task_gen_kwargs (glob on task / entry name; old profiles)
 *   then: the profile's max_gen_toks only if no layer set a token limit. The evaluation adds none (only
 *   --sampling-seed). Guidance per setting: docs/USER_GUIDE.md "Generation settings: where each belongs".
 */
export async function withTaskSettings(suiteData) {
  const names = suiteData.tasks.map((t) => t.name);
  const docs = await Dataset.find({ name: { $in: names }, genKwargs: { $ne: null } }, { name: 1, genKwargs: 1 }).lean();
  const byName = new Map(docs.filter((d) => d.genKwargs && Object.keys(d.genKwargs).length).map((d) => [d.name, d.genKwargs]));
  if (!byName.size) return { suiteData, applied: [] };
  const base = suiteData.defaults?.gen_kwargs || {};
  const tasks = suiteData.tasks.map((t) => (byName.has(t.name) ? { ...t, gen_kwargs: { ...base, ...byName.get(t.name), ...(t.gen_kwargs || {}) } } : t));
  return { suiteData: { ...suiteData, tasks }, applied: [...byName.keys()] };
}

/**
 * Validate the model + suite and write their YAML files (skipped when identical files exist).
 * resume: the suite as the job started (its snapshot) and the model's CURRENT settings, provided the
 * settings that change answers are the same as in the last attempt (409 otherwise).
 */
export async function prepareConfigs(ev, { resume = false, useSnapshot = false, dryRun = false } = {}) {
  let modelCfg;
  let modelProjectFile = null;
  let suiteData;
  let suiteProjectFile = null;
  let modelChanges = [];
  if (useSnapshot && ev.modelSnapshot && ev.suiteSnapshot?.tasks) {
    modelCfg = ev.modelSnapshot;
    suiteData = ev.suiteSnapshot;
  } else {
    const model = ev.model ? await ModelProfile.findById(ev.model).lean() : null;
    if (!model && !(resume && ev.modelSnapshot)) throw new Error('the model of this evaluation no longer exists');
    if (model) {
      // a resumed job keeps the model name it was started with (evalkit checks it)
      const name = resume && ev.modelSnapshot?.name ? ev.modelSnapshot.name : model.name;
      modelCfg = cleanModelConfig({ ...model.config, name });
      modelProjectFile = model.source === 'project' && !model.modified && name === model.name ? model.projectFile : null;
    } else {
      modelCfg = ev.modelSnapshot; // deleted since: resume with the settings it ran with
    }
    if (resume && ev.modelSnapshot) {
      const diff = modelSettingChanges(ev.modelSnapshot, modelCfg);
      if (diff.generation.length) {
        throw Object.assign(new Error(`the model's ${diff.generation.join(', ')} changed since this job started. These settings change the answers, `
          + 'so evalkit cannot resume the job (its results would mix two configurations). Use "Run again" to run the evaluation from the start '
          + 'with the new settings, or Copy to keep these results; or change the settings back to resume.'), { status: 409 });
      }
      modelChanges = diff.other;
    }
    if (resume && ev.suiteSnapshot?.tasks) {
      suiteData = ev.suiteSnapshot; // the job's plan: same tasks, limits and generation settings
    } else {
      const suite = await Suite.findById(ev.suite).lean();
      if (!suite) throw new Error('the test suite of this evaluation no longer exists');
      const merged = await withTaskSettings(cleanSuite(suite));
      suiteData = merged.suiteData;
      // the project's file can be reused only when no dataset settings were merged in
      suiteProjectFile = suite.source === 'project' && !suite.modified && !merged.applied.length ? suite.projectFile : null;
    }
  }
  const modelErrors = validateModelConfig(modelCfg);
  if (modelErrors.length) throw new Error(`model '${modelCfg.name}': ${modelErrors.join('; ')}`);
  const suiteErrors = validateSuite(suiteData);
  if (suiteErrors.length) throw new Error(`suite '${suiteData.name}': ${suiteErrors.join('; ')}`);

  const modelYaml = modelYamlFor(modelCfg);
  if (modelYaml.tokenizer.error) throw new Error(`model '${modelCfg.name}': ${modelYaml.tokenizer.error}`);
  const modelFile = await ensureYaml('models', modelCfg.name, modelYaml.data, modelProjectFile, { dryRun });
  const suiteFile = await ensureYaml('suites', suiteData.name, suiteYamlData(suiteData), suiteProjectFile, { dryRun });
  let judgeFile = null;
  if (ev.options?.judge) {
    const judge = await ModelProfile.findOne({ category: { $ne: 'reference' }, $or: [{ name: ev.options.judge }, ...(/^[a-f0-9]{24}$/.test(ev.options.judge) ? [{ _id: ev.options.judge }] : [])] }).lean();
    if (!judge) throw new Error(`judge model '${ev.options.judge}' not found`);
    const jcfg = cleanModelConfig({ ...judge.config, name: judge.name });
    const judgeYaml = modelYamlFor(jcfg);
    if (judgeYaml.tokenizer.error) throw new Error(`judge model '${judge.name}': ${judgeYaml.tokenizer.error}`);
    judgeFile = await ensureYaml('models', judge.name, judgeYaml.data,
      judge.source === 'project' && !judge.modified ? judge.projectFile : null, { dryRun });
  }
  return { modelCfg, suiteData, modelFile, suiteFile, judgeFile, modelChanges };
}

export function buildArgs(ev, files, resumeJobId) {
  const o = ev.options || {};
  const args = ['-u', '-B', path.join(config.pythonDir, 'run_evalkit.py'), config.evalProject, 'run',
    '--model', files.modelFile.path, '--suite', files.suiteFile.path];
  if (o.limit !== undefined && o.limit !== null && o.limit !== '') {
    args.push('--limit', String(o.limit), '--sample', o.sample || 'first');
    if (o.sample === 'random') args.push('--seed', String(o.seed ?? 1234));
  }
  if (o.samplingSeed !== undefined && o.samplingSeed !== null && o.samplingSeed !== '') args.push('--sampling-seed', String(o.samplingSeed));
  if (o.bootstrapIters !== undefined && o.bootstrapIters !== null && o.bootstrapIters !== '') args.push('--bootstrap-iters', String(o.bootstrapIters));
  if (o.tasks?.length) args.push('--tasks', o.tasks.join(','));
  if (o.exclude?.length) args.push('--exclude', o.exclude.join(','));
  if (files.judgeFile) args.push('--judge', files.judgeFile.path);
  if (o.rulerLengths?.length) args.push('--ruler-lengths', o.rulerLengths.join(','));
  if (o.startMock) args.push('--start-mock', '--mock-port', String(o.mockPort || 8765));
  if (resumeJobId) args.push('--resume', resumeJobId);
  return args;
}

/* ---------------------------------------------------------------- running */
/** A line of the run's log for the Log tab: kept in the ring and sent live to room eval:<id>. */
function emitLine(state, text) {
  state.ring.push(text);
  if (state.ring.length > LOG_RING) state.ring.splice(0, state.ring.length - LOG_RING);
  state.pendingLines.push(text);
  if (!state.logTimer) {
    state.logTimer = setTimeout(() => {
      toRoom(`eval:${state.id}`, 'evaluation:log', { id: state.id, lines: state.pendingLines });
      state.pendingLines = [];
      state.logTimer = null;
    }, 250);
  }
}

/**
 * A line of the dashboard's own (`[dashboard] ...`) into the run's log file. While the file is followed
 * it comes back through the tail like main.py's output; afterwards it is shown directly.
 */
function appendLog(state, text) {
  try { fs.appendFileSync(state.logFile, `${text}\n`); } catch { /* log folder gone: still shown live */ }
  if (!state.tail || state.tailStopped) emitLine(state, text);
}

function scheduleSave(state, immediate = false) {
  const save = async () => {
    state.saveTimer = null;
    if (state.released) return; // force-stopped: the evaluation is no longer "running"
    try {
      const set = { progress: state.progress, jobId: state.jobId, jobDir: state.jobDir, 'runLog.lastOutputAt': state.lastOutputAt };
      if (state.tail) set['runLog.offset'] = state.tail.offset();
      await Evaluation.updateOne({ _id: state.id }, { $set: set });
      emitEvaluation(state.id, 'evaluation:update', { _id: state.id, status: 'running', progress: state.progress, jobId: state.jobId,
        modelName: state.modelName, suiteName: state.suiteName });
    } catch (err) {
      console.error('progress save failed', err.message);
    }
  };
  if (immediate) { clearTimeout(state.saveTimer); state.saveTimer = null; return save(); }
  if (!state.saveTimer) state.saveTimer = setTimeout(save, 1000);
  return null;
}

function findTask(state, name) {
  return state.progress.tasks.find((t) => t.name === name);
}

// Stages of the running task. evalkit only reports task start / done, so the stages in between are
// recognised in lm-eval's and evalkit's log lines. Each stage keeps its start time: the Progress tab
// shows how long every stage took and how long the current one has been running.
//   load (dataset) -> prompts (building contexts) -> requests (model calls) -> scoring -> sandbox (code tasks)
const STAGE_LINES = [
  [/Building contexts for /, 'prompts'],
  [/Running (\w+) requests/, 'requests'],
  [/executing \d+ programs of .* in the sandbox/, 'sandbox'],
];

function setStage(state, stage, extra = {}) {
  const cur = state.progress.current;
  if (!cur) return;
  Object.assign(cur, extra);
  if (cur.stage === stage) return;
  const now = new Date();
  cur.stages = [...(cur.stages || []).map((s) => (s.endedAt ? s : { ...s, endedAt: now })), { stage, startedAt: now }];
  cur.stage = stage;
}

/** The task's stage history, closed at `now` (kept on the task when it ends). */
const closedStages = (cur, now) => (cur?.stages || []).map((s) => (s.endedAt ? s : { ...s, endedAt: now }));

function trackStage(state, line, bar) {
  const cur = state.progress.current;
  if (!cur) return;
  if (bar) {
    // the model calls are finished when their bar completes (not the cache check before it)
    if (cur.stage === 'requests' && bar.done === bar.total && !/cached/i.test(bar.label)) setStage(state, 'scoring');
    return;
  }
  const cached = /Cached requests: (\d+), Requests remaining: (\d+)/.exec(line);
  if (cached) {
    Object.assign(cur, { cached: Number(cached[1]), toRequest: Number(cached[2]) });
    if (Number(cached[2]) === 0) setStage(state, 'scoring');
    return;
  }
  for (const [re, stage] of STAGE_LINES) {
    const m = re.exec(line);
    if (m) { setStage(state, stage, stage === 'requests' ? { requestKind: m[1], requests: null } : {}); return; }
  }
}

/**
 * Finished tasks. evalkit's n_done counts `awaiting_sandbox` as done, but while the sandbox scores a task
 * that task is still being evaluated. It counts as finished only once the run has moved on (code execution
 * disabled: it stays unscored for this run).
 */
const countFinished = (p) => p.tasks.filter((t) => t.status === 'done' || (t.status === 'awaiting_sandbox' && t.name !== p.current?.task)).length;

function applyCounters(state, e) {
  if (typeof e.n_tasks === 'number') state.progress.nTasks = e.n_tasks;
  if (state.progress.tasks.length) state.progress.nDone = countFinished(state.progress);
  else if (typeof e.n_done === 'number') state.progress.nDone = e.n_done;
  if (typeof e.n_failed === 'number') state.progress.nFailed = e.n_failed;
  if (Array.isArray(e.remaining)) state.progress.remaining = e.remaining;
  state.progress.lastEventAt = new Date();
}

/** Import finished tasks one after another (never two imports of the same evaluation at once). */
function queueImport(state, task) {
  state.importChain = state.importChain.then(async () => {
    if (!state.jobDir || state.released) return;
    try {
      // Never read job.json while main.py runs: evalkit replaces it atomically (os.replace), and on
      // Windows a replace fails while another process has the file open. The plan event gives the same data.
      const manifest = syntheticManifest(state);
      const ev = { _id: state.id };
      const r = await importTask(ev, state.jobDir, manifest, task);
      if (r) {
        await refreshEntries(ev, manifest, [r.entry]);
        const summary = await refreshSummary(ev);
        emitEvaluation(state.id, 'evaluation:results', { _id: state.id, task, entry: r.entry, summary });
      }
    } catch (err) {
      appendLog(state, `[dashboard] could not import results of ${task}: ${err.message}`);
    }
  });
}

/** The parts of job.json the importer needs, rebuilt from progress events. */
function syntheticManifest(state) {
  return {
    job_id: state.jobId,
    model: { name: state.modelName },
    suite: { name: state.suiteName },
    tasks: Object.fromEntries(state.progress.tasks.map((t) => [t.name, {
      suite_entry: t.entry, request_type: t.requestType, n_total: t.nDocs, status: t.status }])),
  };
}

function handleEvent(state, e) {
  state.lastEvent = e;
  if (e.job_id && !state.jobId) {
    state.jobId = e.job_id;
    state.jobDir = path.join(config.jobsDir, e.job_id);
  }
  const now = new Date();
  switch (e.event) {
    case 'plan': {
      const previous = new Map(state.progress.tasks.map((t) => [t.name, t]));
      state.progress.tasks = (e.tasks || []).map((t, i) => ({
        ...(previous.get(t.name) || {}), name: t.name, entry: t.entry, requestType: t.request_type, nDocs: t.n_docs,
        status: t.status || 'pending', index: i + 1,
      }));
      state.progress.phase = 'running';
      break;
    }
    case 'task_start': {
      const t = findTask(state, e.task);
      if (t) Object.assign(t, { status: 'running', startedAt: now, nDocs: e.n_docs ?? t.nDocs, error: undefined });
      state.progress.current = { task: e.task, entry: e.entry, index: e.index, nDocs: e.n_docs, startedAt: now, requests: null,
        stage: 'load', stages: [{ stage: 'load', startedAt: now }] };
      break;
    }
    case 'task_done':
    case 'task_skip': {
      const t = findTask(state, e.task);
      const cur = state.progress.current?.task === e.task ? state.progress.current : null;
      // code tasks: generation is done, the sandbox now runs the programs; the task stays "current" until scored
      if (cur && e.event === 'task_done' && e.status === 'awaiting_sandbox') {
        if (t) Object.assign(t, { status: 'awaiting_sandbox' });
        setStage(state, 'sandbox', { requests: null });
        break;
      }
      if (t) Object.assign(t, { status: e.status || 'done', finishedAt: now, skipped: e.event === 'task_skip',
        ...(cur ? { stages: closedStages(cur, now) } : {}) });
      if (cur) state.progress.current = null;
      // Code (EXEC) tasks report `awaiting_sandbox` first; their result.json and samples.jsonl are
      // rewritten by the sandbox scoring, which then reports `done`. Import only final files.
      // Skipped tasks (resume) are picked up by the final import.
      if (e.event === 'task_done' && (e.status || 'done') === 'done') queueImport(state, e.task);
      break;
    }
    case 'task_failed': {
      const t = findTask(state, e.task);
      const cur = state.progress.current?.task === e.task ? state.progress.current : null;
      if (t) Object.assign(t, { status: 'failed', finishedAt: now, error: e.error, ...(cur ? { stages: closedStages(cur, now) } : {}) });
      if (state.progress.current?.task === e.task) state.progress.current = null;
      state.lastError = `task ${e.task} failed: ${e.error}`;
      break;
    }
    case 'job_done':
      state.progress.jobStatus = e.status;
      state.progress.phase = 'finishing';
      state.progress.current = null;
      break;
    default:
      break;
  }
  applyCounters(state, e);
  scheduleSave(state, true);
}

function handleLine(state, line, cr) {
  if (state.released) return; // force-stopped: ignore whatever the dying process still prints
  if (line.startsWith('[dashboard]')) { emitLine(state, line); return; } // our own notes in the log file
  state.lastOutputAt = new Date();
  const event = parseProgressLine(line);
  if (event) {
    emitLine(state, line);
    handleEvent(state, event);
    return;
  }
  const bar = parseTqdm(line);
  if (bar) {
    if (state.progress.current) {
      state.progress.current.requests = { ...bar, stage: state.progress.current.stage };
      trackStage(state, line, bar);
      const nowMs = Date.now();
      if (nowMs - state.lastBarEmit > 700) {
        state.lastBarEmit = nowMs;
        emitEvaluation(state.id, 'evaluation:update', { _id: state.id, status: 'running', progress: state.progress,
          modelName: state.modelName, suiteName: state.suiteName, jobId: state.jobId });
      }
      scheduleSave(state);
    }
    // keep the live log readable: one progress bar line every few seconds, plus the final one
    if (bar.done === bar.total || Date.now() - state.lastBarLog > 5000) {
      state.lastBarLog = Date.now();
      emitLine(state, line);
    }
    return;
  }
  if (cr && !line.trim()) return;
  const stageBefore = state.progress.current?.stage;
  trackStage(state, line, null);
  if (state.progress.current && state.progress.current.stage !== stageBefore) {
    emitEvaluation(state.id, 'evaluation:update', { _id: state.id, status: 'running', progress: state.progress,
      modelName: state.modelName, suiteName: state.suiteName, jobId: state.jobId });
    scheduleSave(state);
  }
  const err = parseErrorLine(line);
  if (err) state.lastError = err;
  if (/^\w*(Error|Exception)\b.*:/.test(line.trim())) state.lastTraceback = line.trim();
  if (state.progress.phase === 'starting' && /evalkit/.test(line)) state.progress.phase = 'planning';
  emitLine(state, line);
}

/** Stop following a run: no more log reading or process checks. */
function stopFollowing(state) {
  state.tail?.stop();
  state.tailStopped = true;
  clearInterval(state.monitor);
  state.monitor = null;
}

/**
 * main.py ended. `code` is its exit code, or null when this server did not start it (followed again
 * after a restart: the exit code is lost) or noticed the end only through the pid.
 */
/**
 * Files of the Windows hand-off (python/run_evalkit.py): the process the server starts runs main.py in a new
 * hidden console process, writes that process's pid to <log>.pid and exits, so no process holding the
 * server's inherited handles (its listening port) outlives the start. <log>.exit: main.py's exit code.
 */
const handoffFiles = (logFile) => ({ pidFile: `${logFile}.pid`, exitFile: `${logFile}.exit` });
function takeFile(file) {
  try {
    const text = fs.readFileSync(file, 'utf8').trim();
    fs.rmSync(file, { force: true });
    return /^-?\d+$/.test(text) ? Number(text) : null;
  } catch { return null; }
}

async function finish(state, code, signal) {
  if (state.finishing) return;
  state.finishing = true;
  // the code main.py wrote itself (after a hand-off, or when the run was followed again after a restart)
  const written = state.logFile ? takeFile(handoffFiles(state.logFile).exitFile) : null;
  if (code == null && written != null) code = written;
  state.exited = true; // main.py is gone: job.json is safe to read again (liveJobs.js)
  if (state.released) return; // force-stopped: the run slot was freed and the evaluation saved already
  try {
    await state.ready?.catch(() => {}); // launch() is still saving the start
    try { await state.tail?.drain({ final: true }); } catch { /* the log is gone */ }
    stopFollowing(state);
    await finishRun(state, code, signal);
  } finally {
    // whatever happened above, the run slot is free again and the queue moves on
    if (!state.released) {
      state.released = true;
      active.delete(state.id);
    }
    stopFollowing(state);
    pump().catch((e) => console.error('queue', e));
  }
}

async function finishRun(state, code, signal) {
  clearTimeout(state.saveTimer);
  clearTimeout(state.logTimer);
  if (state.pendingLines.length) toRoom(`eval:${state.id}`, 'evaluation:log', { id: state.id, lines: state.pendingLines });
  state.pendingLines = [];
  await state.importChain;
  const ev = await Evaluation.findById(state.id);
  if (!ev || state.released) return; // deleted, or force-stopped while the imports ran
  // without an exit code, job.json says how the job ended (safe to read: main.py is gone)
  let manifest = null;
  if (code == null && state.jobDir) { try { manifest = await readManifest(state.jobDir); } catch { /* none */ } }
  const jobFinished = code == null ? (manifest?.status === 'finished' || (state.progress.jobStatus && state.progress.jobStatus !== 'failed' && !manifest))
    : code === 0;
  let status;
  let error = null;
  if (ev.cancelRequested) {
    status = 'error';
    error = 'cancelled by the user';
  } else if (jobFinished && state.progress.jobStatus !== 'failed' && manifest?.status !== 'failed') {
    status = 'completed';
  } else {
    status = 'error';
    error = state.lastError || state.lastTraceback || (code == null
      ? (state.unfollowed
        ? 'main.py stopped while no dashboard server was running (e.g. the computer restarted); finished tasks are kept, use Resume to continue'
        : 'main.py ended without finishing the job (its exit code is unknown: it was followed again after a dashboard restart); finished tasks are kept, use Resume to continue')
      : `main.py exited with code ${code}${signal ? ` (${signal})` : ''}`);
  }
  state.progress.phase = null;
  state.progress.current = null;
  if (status === 'error') {
    for (const t of state.progress.tasks) if (t.status === 'running') t.status = 'failed';
  }
  try {
    if (state.jobDir && fs.existsSync(path.join(state.jobDir, 'job.json'))) {
      await importJobResults(ev, state.jobDir); // anything missed (e.g. tasks scored in the sandbox at the end)
    }
  } catch (err) {
    appendLog(state, `[dashboard] final import failed: ${err.message}`);
  }
  if (state.released) return; // force-stopped during the final import
  ev.set({ status, error, exitCode: code, finishedAt: new Date(), pid: null, progress: state.progress,
    cancelRequested: false, jobId: state.jobId || ev.jobId, jobDir: state.jobDir || ev.jobDir });
  ev.markModified('progress');
  await ev.save();
  appendLog(state, `[dashboard] ${status}${error ? `: ${error}` : ''} (exit code ${code ?? 'unknown'})`);
  state.released = true;
  active.delete(state.id);
  emitUpdate(ev);
  if (status === 'completed') notifyCheckpointChanges(ev._id);
}

/** Tell the users who can see a finished evaluation what changed since the model's previous checkpoint. */
function notifyCheckpointChanges(id) {
  import('./progress.js')
    .then(({ checkpointAlert }) => checkpointAlert(id))
    .then((alert) => { if (alert) emitEvaluation(id, 'evaluation:alert', alert); })
    .catch((err) => console.error('checkpoint alert', err.message));
}

/** Run state kept while an evaluation holds a run slot (this server started it, or follows it again after a restart). */
function newState({ id, logFile, progress, jobId, jobDir, modelName, suiteName, startedAt = new Date(), attached = false }) {
  return {
    id, logFile, progress, jobId, jobDir, modelName, suiteName, startedAt, attached, attachedAt: attached ? new Date() : null,
    lastOutputAt: null, released: false, exited: false, finishing: false, pid: null, child: null, tail: null, tailStopped: false, monitor: null,
    ring: [], pendingLines: [], logTimer: null, saveTimer: null, importChain: Promise.resolve(), lastBarEmit: 0, lastBarLog: 0,
    lastError: null, lastTraceback: null,
  };
}

const MONITOR_MS = 3000;
/**
 * Follow a run: read its log file from `offset` and check its process every few seconds. When this server
 * started main.py, its 'exit' event finishes the run; the process check is what notices the end of a run
 * followed again after a restart (and of one whose exit event got lost).
 */
function followRun(state, offset) {
  state.tail = createTail(state.logFile, offset, (line, cr) => handleLine(state, line, cr));
  state.tail.start();
  let goneSince = null;
  state.monitor = setInterval(() => {
    if (state.released || state.finishing) return;
    if (pidAlive(state.pid)) { goneSince = null; return; }
    goneSince ??= Date.now();
    // own child: give its exit event a moment; followed again: the pid is all there is
    if (!state.child || Date.now() - goneSince > 2 * MONITOR_MS) finish(state, null, null).catch((e) => console.error('finish failed', e));
  }, MONITOR_MS);
  state.monitor.unref?.();
}

async function launch(ev, { resume = false } = {}) {
  const id = String(ev._id);
  const files = await prepareConfigs(ev, { resume });
  const args = buildArgs(ev, files, resume ? ev.jobId : null);
  await fsp.mkdir(config.logDir, { recursive: true });
  const logFile = path.join(config.logDir, `${id}.log`);
  const offset = fs.existsSync(logFile) ? fs.statSync(logFile).size : 0; // this attempt's lines start here

  const progress = resume && ev.progress
    ? { ...(ev.progress.toObject?.() ?? ev.progress), phase: 'starting', current: null, jobStatus: null }
    : { phase: 'starting', jobStatus: null, nTasks: 0, nDone: 0, nFailed: 0, current: null, remaining: [], tasks: [], lastEventAt: new Date() };
  const state = newState({ id, logFile, progress, jobId: resume ? ev.jobId : null, jobDir: resume ? ev.jobDir : null,
    modelName: files.modelCfg.name, suiteName: files.suiteData.name });
  active.set(id, state);

  const header = [
    `[dashboard] ${new Date().toISOString()} ${resume ? `resume ${ev.jobId}` : 'start'}`,
    `[dashboard] model YAML: ${files.modelFile.path} (${files.modelFile.generated ? 'generated' : `identical file exists, ${files.modelFile.reused}`})`,
    `[dashboard] suite YAML: ${files.suiteFile.path} (${files.suiteFile.generated ? 'generated' : `identical file exists, ${files.suiteFile.reused}`})`,
    `[dashboard] ${config.python} ${args.join(' ')}`,
    ...(files.modelChanges?.length ? [`[dashboard] resume with the model's current settings: ${files.modelChanges.join('; ')}`] : []),
  ];
  header.forEach((l) => appendLog(state, l));

  let child;
  let fd = null;
  try {
    // Detached, output straight into the log file: main.py does not depend on this server (it keeps running
    // when the server stops or crashes; on Windows a child that is not detached is killed with the server).
    // Linux / macOS: also its own process group, so Cancel (killTree -> kill(-pid)) stops evalkit's children.
    const { pidFile, exitFile } = handoffFiles(logFile);
    for (const f of [pidFile, exitFile]) fs.rmSync(f, { force: true }); // from an earlier attempt
    fd = fs.openSync(logFile, 'a');
    child = spawn(config.python, args, { cwd: config.evalProject, windowsHide: true, detached: true, stdio: ['ignore', fd, fd],
      env: pythonEnv({ TQDM_MININTERVAL: '1', EVD_PID_FILE: pidFile, EVD_EXIT_FILE: exitFile }) });
  } catch (err) {
    active.delete(id);
    throw err;
  } finally {
    if (fd !== null) fs.closeSync(fd); // the child has its own handle
  }
  child.unref(); // the server may exit while main.py runs
  state.child = child;
  state.pid = child.pid;
  child.on('error', (e) => {
    state.lastError = `cannot start ${config.python}: ${e.message}`;
    finish(state, null, null).catch((er) => console.error('finish failed', er));
  });
  child.on('exit', (code, signal) => {
    // Windows hand-off: the started process only launched main.py's own process; follow that one from now on
    const handedTo = takeFile(handoffFiles(logFile).pidFile);
    if (handedTo && code === 0 && !state.finishing) {
      state.child = null;
      state.pid = handedTo;
      if (pidAlive(handedTo)) {
        Promise.resolve(state.ready).then(() => Evaluation.updateOne({ _id: id }, { $set: { pid: handedTo } }))
          .catch((e) => console.error('save pid', e));
        return;
      }
      code = null; // ended already: finish() reads the code it wrote
    }
    finish(state, code, signal).catch((e) => console.error('finish failed', e));
  });
  followRun(state, offset);

  ev.set({
    status: 'running', queued: false, error: null, exitCode: null, startedAt: new Date(), finishedAt: null,
    pid: child.pid, attempts: (ev.attempts || 0) + 1, logFile, command: [config.python, ...args],
    runLog: { offset, startOffset: offset, lastOutputAt: null }, cancelRequested: false,
    modelYaml: files.modelFile.path, suiteYaml: files.suiteFile.path, progress,
    modelName: files.modelCfg.name, suiteName: files.suiteData.name,
    modelSnapshot: files.modelCfg, // resume: the settings this attempt uses (what the next resume compares with)
    ...(resume ? {} : { suiteSnapshot: files.suiteData, jobId: null, jobDir: null }),
  });
  ev.markModified('progress');
  state.ready = ev.save();
  await state.ready;
  emitUpdate(ev);
  return ev;
}

/* ------------------------------------------------------------------ queue */
/** Start (or queue) an evaluation. */
export async function startEvaluation(id, { resume = false } = {}) {
  const ev = await Evaluation.findById(id);
  if (!ev) throw Object.assign(new Error('evaluation not found'), { status: 404 });
  if (ev.status === 'running' || isActive(id)) throw Object.assign(new Error('the evaluation is already running'), { status: 409 });
  if (ev.status === 'completed' && !resume) throw Object.assign(new Error('the evaluation is completed; create a new one (or "Run again")'), { status: 409 });
  if (resume && !ev.jobId) throw Object.assign(new Error('nothing to resume: evalkit never created a job for this evaluation'), { status: 409 });
  if (ev.origin === 'imported' && !ev.model) {
    throw Object.assign(new Error('imported evaluations can only be resumed with their original settings'), { status: 409 });
  }
  // validate now so the user sees config errors immediately (files are written only when it launches)
  await prepareConfigs(ev, { resume, dryRun: true });
  if (runSettings().paused || active.size >= maxRuns()) {
    ev.set({ status: 'pending', queued: true, queuedAt: new Date(), error: null, options: { ...ev.options, resumeRequested: resume } });
    ev.markModified('options');
    await ev.save();
    emitUpdate(ev);
    return ev;
  }
  return launch(ev, { resume });
}

/** Run slots (administrators set the number on the Run queue page; MAX_CONCURRENT_RUNS is the starting value). */
export const maxRuns = () => runSettings().maxConcurrent;

let pumping = null;
/** Start queued evaluations (oldest queuedAt first) while slots are free and the queue is not paused. */
export function pump() {
  if (!pumping) pumping = pumpOnce().finally(() => { pumping = null; });
  return pumping;
}
async function pumpOnce() {
  while (!runSettings().paused && active.size < maxRuns()) {
    const next = await Evaluation.findOne({ status: 'pending', queued: true }).sort({ queuedAt: 1 });
    if (!next) return;
    try {
      await launch(next, { resume: Boolean(next.options?.resumeRequested) });
    } catch (err) {
      next.set({ status: 'error', queued: false, error: String(err.message || err), finishedAt: new Date() });
      await next.save();
      emitUpdate(next);
    }
  }
}

/**
 * Move a queued evaluation: to 'top' | 'up' | 'down' | 'bottom' of the queue. The order is queuedAt;
 * the queue is renumbered from its oldest time, so evaluations queued later still come after it.
 */
export async function moveInQueue(id, to) {
  const queue = await Evaluation.find({ status: 'pending', queued: true }, { _id: 1, queuedAt: 1 }).sort({ queuedAt: 1 }).lean();
  const i = queue.findIndex((e) => String(e._id) === String(id));
  if (i < 0) throw Object.assign(new Error('this evaluation is not in the queue'), { status: 409 });
  const j = { top: 0, up: Math.max(0, i - 1), down: Math.min(queue.length - 1, i + 1), bottom: queue.length - 1 }[to];
  if (j === undefined) throw Object.assign(new Error('to is top, up, down or bottom'), { status: 400 });
  const [item] = queue.splice(i, 1);
  queue.splice(j, 0, item);
  const base = Math.min(...queue.map((e) => new Date(e.queuedAt || Date.now()).getTime()));
  await Evaluation.bulkWrite(queue.map((e, k) => ({ updateOne: { filter: { _id: e._id }, update: { $set: { queuedAt: new Date(base + k) } } } })));
  broadcast('runs:changed', { queue: true });
  return queue.map((e) => e._id);
}

function killTree(pid) {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      const k = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
      k.on('close', resolve);
      k.on('error', resolve);
    } else {
      // whole process group first (spawned detached), then the process itself; SIGKILL whatever is left after 10 s
      try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ } }
      setTimeout(() => { try { process.kill(-pid, 'SIGKILL'); } catch { /* gone */ } }, 10000).unref();
      resolve();
    }
  });
}

/** Stop a running evaluation (kills main.py and its children), or take a queued one out of the queue. */
export async function cancelEvaluation(id) {
  const ev = await Evaluation.findById(id);
  if (!ev) throw Object.assign(new Error('evaluation not found'), { status: 404 });
  const state = active.get(String(id));
  if (state) {
    ev.cancelRequested = true;
    state.cancelRequested = true;
    await ev.save();
    emitUpdate(ev);
    appendLog(state, '[dashboard] cancel requested: stopping main.py');
    await killTree(state.pid);
    return ev;
  }
  if (ev.status === 'pending' && ev.queued) {
    ev.set({ queued: false });
  } else if (ev.status === 'running') {
    // followed through job.json only (started by an earlier server process or the CLI)
    if (ev.pid) await killTree(ev.pid);
    ev.set({ status: 'error', error: 'stopped by the user', watch: false, finishedAt: new Date() });
  }
  await ev.save();
  emitUpdate(ev);
  return ev;
}

/**
 * Force stop: kill main.py and its child processes and free the run slot at once, without waiting for
 * the process to report back (a run whose process hangs, or whose end is never noticed, would keep
 * the slot forever). The evaluation becomes `error`; tasks finished so far can be read with
 * "Read the job folder again" or continued with Resume. Also stops a run followed through job.json.
 */
export async function forceStopEvaluation(id, { reason = 'force-stopped by the user' } = {}) {
  const key = String(id);
  const state = active.get(key);
  const ev = await Evaluation.findById(id);
  if (!state && !ev) throw Object.assign(new Error('evaluation not found'), { status: 404 });
  if (!state && ev.status !== 'running') {
    throw Object.assign(new Error('this evaluation is not running'), { status: 409 });
  }
  const pid = state?.pid ?? ev?.pid;
  if (state) {
    appendLog(state, `[dashboard] force stop: killing main.py${pid ? ` (pid ${pid})` : ''} and freeing its run slot`);
    // released first: a 'close' arriving during the kill must not run finish() over this
    state.released = true;
    active.delete(key);
    stopFollowing(state);
    clearTimeout(state.saveTimer);
    clearTimeout(state.logTimer);
    if (state.pendingLines.length) toRoom(`eval:${key}`, 'evaluation:log', { id: key, lines: state.pendingLines });
  }
  if (pid && (state || pidAlive(pid))) await killTree(pid);
  if (ev) {
    const progress = state ? state.progress : (ev.progress?.toObject?.() ?? ev.progress ?? {});
    progress.phase = null;
    progress.current = null;
    for (const t of progress.tasks || []) if (t.status === 'running' || t.status === 'awaiting_sandbox') t.status = 'failed';
    ev.set({ status: 'error', error: reason, queued: false, watch: false, cancelRequested: false, pid: null,
      finishedAt: new Date(), progress, jobId: state?.jobId || ev.jobId, jobDir: state?.jobDir || ev.jobDir });
    ev.markModified('progress');
    await ev.save();
    emitUpdate(ev);
  }
  pump().catch((e) => console.error('queue', e));
  return ev;
}

/** What holds the run slots now: one entry per run (started by this server, or followed again after a restart). */
export function runSlots() {
  return [...active.values()].map((s) => ({
    id: s.id, pid: s.pid ?? null, processAlive: pidAlive(s.pid), exited: Boolean(s.exited),
    attached: Boolean(s.attached), attachedAt: s.attachedAt,
    startedAt: s.startedAt, lastOutputAt: s.lastOutputAt, lastEventAt: s.progress?.lastEventAt ?? null,
    phase: s.progress?.phase ?? null, currentTask: s.progress?.current?.task ?? null,
    nDone: s.progress?.nDone ?? 0, nTasks: s.progress?.nTasks ?? 0, cancelRequested: Boolean(s.cancelRequested),
  }));
}

/**
 * Prepare a finished evaluation to run again from the start, in place: its results so far are deleted
 * and the next start creates a new evalkit job (the old job folder stays on disk).
 */
export async function resetForRerun(ev) {
  await Promise.all([TaskResult.deleteMany({ evaluation: ev._id }), EntryResult.deleteMany({ evaluation: ev._id }),
    Sample.deleteMany({ evaluation: ev._id })]);
  const options = { ...(ev.options || {}) };
  delete options.resumeRequested;
  ev.set({ status: 'pending', queued: false, error: null, exitCode: null, startedAt: null, finishedAt: null, pid: null,
    cancelRequested: false, watch: false, jobId: null, jobDir: null, summary: null, excludedEntries: [], options,
    progress: { phase: null, jobStatus: null, nTasks: 0, nDone: 0, nFailed: 0, current: null, remaining: [], tasks: [] } });
  ev.markModified('options');
  ev.markModified('progress');
  await ev.save();
  emitEvaluation(ev._id, 'evaluation:results', { _id: ev._id, summary: null });
  return ev;
}

export function logRing(id) {
  return active.get(String(id))?.ring ?? null;
}

/* --------------------------------------------- jobs not started by us now */
function pidAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

/** Follow evaluations whose process this server does not own, through their job.json. */
async function watchTick() {
  const watched = await Evaluation.find({ status: 'running', watch: true });
  for (const ev of watched) {
    if (isActive(ev._id) || !ev.jobDir) continue;
    try {
      // Read job.json only when it changed AND has been quiet for a while: evalkit replaces it at task
      // boundaries, and a read at that moment would make its os.replace fail on Windows.
      const st = await fsp.stat(path.join(ev.jobDir, 'job.json'));
      const key = String(ev._id);
      if (watchSeen.get(key) === st.mtimeMs || Date.now() - st.mtimeMs < 5000) continue;
      watchSeen.set(key, st.mtimeMs);
      const manifest = await readManifest(ev.jobDir);
      const before = ev.progress?.nDone;
      ev.progress = { ...progressFromManifest(manifest), phase: 'running' };
      const status = MANIFEST_STATUS[manifest.status] || 'error';
      const orphanDied = ev.origin === 'dashboard' && ev.pid && !pidAlive(ev.pid) && status === 'running';
      if (status !== 'running' || orphanDied) {
        ev.set({ status: orphanDied ? 'error' : status, watch: false, finishedAt: manifest.finished_at ? new Date(manifest.finished_at) : new Date(),
          error: orphanDied ? 'main.py stopped while the dashboard was not watching it; use Resume to continue' : (status === 'error' ? 'job failed' : null) });
        ev.progress.phase = null;
      }
      ev.markModified('progress');
      await ev.save();
      if (ev.progress.nDone !== before || ev.status !== 'running') {
        await importJobResults(ev, ev.jobDir, { manifest });
      }
      emitUpdate(ev);
    } catch { /* manifest being rewritten; next tick */ }
  }
}

/**
 * Command lines of running processes, by pid (null when the system does not tell: then only "alive" is known).
 * Windows: one CIM query; Linux: /proc; elsewhere: ps.
 */
export async function processTable(pids) {
  const alive = [...new Set(pids.filter(Boolean).map(Number))].filter(pidAlive);
  const out = new Map(alive.map((p) => [p, null]));
  if (!alive.length) return out;
  try {
    if (process.platform === 'win32') {
      const filter = alive.map((p) => `ProcessId=${p}`).join(' OR ');
      const text = await new Promise((resolve) => {
        const ps = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command',
          `Get-CimInstance Win32_Process -Filter "${filter}" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress`], { windowsHide: true });
        let s = '';
        ps.stdout.on('data', (d) => { s += d; });
        ps.on('close', () => resolve(s));
        ps.on('error', () => resolve(''));
        setTimeout(() => { try { ps.kill(); } catch { /* gone */ } resolve(s); }, 15000).unref();
      });
      const rows = text.trim() ? [].concat(JSON.parse(text)) : [];
      for (const r of rows) out.set(Number(r.ProcessId), r.CommandLine ?? null);
    } else if (fs.existsSync('/proc')) {
      for (const p of alive) {
        try { out.set(p, fs.readFileSync(`/proc/${p}/cmdline`, 'utf8').replace(/\0/g, ' ').trim()); } catch { /* gone or hidden */ }
      }
    }
  } catch { /* unknown: alive only */ }
  return out;
}

/** Is this live process the evaluation's main.py (and not another program that got the same pid)? */
const isRunProcess = (cmd) => cmd == null || /run_evalkit\.py/.test(cmd);

/**
 * Take an evaluation whose main.py is still running back into a run slot: read its log from where the
 * previous server stopped, watch its process, import its tasks as they finish.
 */
function reattach(ev) {
  const id = String(ev._id);
  const progress = { ...(ev.progress?.toObject?.() ?? ev.progress ?? {}) };
  progress.tasks = progress.tasks || [];
  const state = newState({ id, logFile: ev.logFile, progress, jobId: ev.jobId, jobDir: ev.jobDir, modelName: ev.modelName,
    suiteName: ev.suiteName, startedAt: ev.startedAt || new Date(), attached: true });
  state.pid = ev.pid;
  state.cancelRequested = Boolean(ev.cancelRequested);
  state.lastOutputAt = ev.runLog?.lastOutputAt || null;
  active.set(id, state);
  let offset = Number(ev.runLog?.offset);
  if (!Number.isFinite(offset)) offset = fs.existsSync(ev.logFile) ? fs.statSync(ev.logFile).size : 0; // started by an older version
  appendLog(state, `[dashboard] ${new Date().toISOString()} the dashboard server restarted; main.py (pid ${ev.pid}) is still running: following it again`);
  followRun(state, offset);
  return state;
}

/** main.py of a "running" evaluation is gone and no server followed it: settle it from its log and job.json. */
async function settleEnded(ev) {
  const id = String(ev._id);
  const progress = { ...(ev.progress?.toObject?.() ?? ev.progress ?? {}) };
  progress.tasks = progress.tasks || [];
  const state = newState({ id, logFile: ev.logFile, progress, jobId: ev.jobId, jobDir: ev.jobDir, modelName: ev.modelName,
    suiteName: ev.suiteName, startedAt: ev.startedAt || new Date(), attached: true });
  state.pid = ev.pid;
  state.unfollowed = true;
  active.set(id, state);
  // the lines main.py wrote after the last save (task results, the end of the job, its last error)
  if (ev.logFile && Number.isFinite(Number(ev.runLog?.offset))) {
    state.tail = createTail(ev.logFile, Number(ev.runLog.offset), (line, cr) => handleLine(state, line, cr));
    state.tailStopped = false;
  }
  appendLog(state, `[dashboard] ${new Date().toISOString()} main.py (pid ${ev.pid || '?'}) ended while no dashboard server followed it`);
  await finish(state, null, null);
}

/**
 * Bring "running" evaluations (origin dashboard) up to date when no server follows them: followed again
 * if main.py still runs, settled otherwise. Used at server start, and by "Check status".
 */
async function recoverRuns(evs) {
  const procs = await processTable(evs.map((e) => e.pid));
  const result = [];
  for (const ev of evs) {
    if (isActive(ev._id)) { result.push({ id: String(ev._id), state: 'followed' }); continue; }
    const running = procs.has(Number(ev.pid)) && isRunProcess(procs.get(Number(ev.pid)));
    if (running && ev.logFile) {
      reattach(ev);
      result.push({ id: String(ev._id), state: 'reattached' });
    } else {
      try { await settleEnded(ev); } catch (err) { console.error('settle', ev._id, err.message); }
      const after = await Evaluation.findById(ev._id, { status: 1 }).lean();
      result.push({ id: String(ev._id), state: after?.status || 'gone' });
    }
  }
  return result;
}

/**
 * "Check status" of one evaluation: is its main.py still running? Followed again or settled as above;
 * for a run this server follows, the process is checked now.
 */
export async function checkEvaluation(id) {
  const ev = await Evaluation.findById(id);
  if (!ev) throw Object.assign(new Error('evaluation not found'), { status: 404 });
  const state = active.get(String(id));
  if (state) {
    const alive = pidAlive(state.pid);
    if (!alive && !state.finishing) await finish(state, null, null);
    return { state: alive ? 'running' : 'ended', evaluation: publicView(await Evaluation.findById(id)) };
  }
  if (ev.status !== 'running' || ev.origin !== 'dashboard') return { state: ev.status, evaluation: publicView(ev) };
  const [r] = await recoverRuns([ev]);
  return { state: r.state, evaluation: publicView(await Evaluation.findById(id)) };
}

/** At server start: evaluations left "running" by a previous server process. */
export async function recover() {
  const stale = await Evaluation.find({ status: 'running', origin: 'dashboard' });
  const result = await recoverRuns(stale);
  for (const r of result) console.log(`[eval_dashboard] evaluation ${r.id}: ${r.state === 'reattached' ? 'main.py still running, followed again' : `ended while the server was down -> ${r.state}`}`);
  // Imported jobs that are still running (e.g. started from the CLI) are followed only when the user
  // switches "Follow" on (POST /api/evaluations/:id/watch): reading job.json can collide with evalkit's writes.
  clearInterval(watchTimer);
  watchTimer = setInterval(() => watchTick().catch(() => {}), 20000);
  await pump();
}

/** Server shutdown: stop following; main.py keeps running and is followed again by the next server. */
export function shutdownRunner() {
  clearInterval(watchTimer);
  for (const s of active.values()) {
    stopFollowing(s);
    clearTimeout(s.saveTimer);
    if (s.tail && !s.released) {
      Evaluation.updateOne({ _id: s.id }, { $set: { progress: s.progress, 'runLog.offset': s.tail.offset(), jobId: s.jobId, jobDir: s.jobDir } }).catch(() => {});
    }
  }
}

export const _internal = { handleLine, handleEvent, finish, active, FINISHED };
