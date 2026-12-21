// Starts `python main.py run` for evaluations, follows them through evalkit's progress
// events and imports results as tasks finish.
//
// Status flow:  pending (created, or queued) -> running -> completed | error
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { EntryResult, Evaluation, ModelProfile, Sample, Suite, TaskResult } from '../models/index.js';
import { emitEvaluation, toRoom } from '../socket.js';
import { cleanModelConfig, cleanSuite, validateModelConfig, validateSuite } from './evalkitSchema.js';
import {
  importJobResults, importTask, MANIFEST_STATUS, progressFromManifest, readManifest, refreshEntries, refreshSummary,
} from './importer.js';
import { registerLiveJobs } from './liveJobs.js';
import { lineSplitter, parseErrorLine, parseProgressLine, parseTqdm } from './progressParser.js';
import { pythonEnv } from './python.js';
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
/** Validate the model + suite and write their YAML files (skipped when identical files exist). */
export async function prepareConfigs(ev, { useSnapshot = false, dryRun = false } = {}) {
  let modelCfg;
  let modelProjectFile = null;
  let suiteData;
  let suiteProjectFile = null;
  if (useSnapshot && ev.modelSnapshot && ev.suiteSnapshot?.tasks) {
    modelCfg = ev.modelSnapshot;
    suiteData = ev.suiteSnapshot;
  } else {
    const model = await ModelProfile.findById(ev.model).lean();
    const suite = await Suite.findById(ev.suite).lean();
    if (!model) throw new Error('the model of this evaluation no longer exists');
    if (!suite) throw new Error('the test suite of this evaluation no longer exists');
    modelCfg = cleanModelConfig({ ...model.config, name: model.name });
    modelProjectFile = model.source === 'project' && !model.modified ? model.projectFile : null;
    suiteData = cleanSuite(suite);
    suiteProjectFile = suite.source === 'project' && !suite.modified ? suite.projectFile : null;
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
  return { modelCfg, suiteData, modelFile, suiteFile, judgeFile };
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
async function appendLog(state, text) {
  state.ring.push(text);
  if (state.ring.length > LOG_RING) state.ring.splice(0, state.ring.length - LOG_RING);
  if (!state.log.writableEnded) state.log.write(`${text}\n`); // a force-stopped run's log is closed already
  state.pendingLines.push(text);
  if (!state.logTimer) {
    state.logTimer = setTimeout(() => {
      toRoom(`eval:${state.id}`, 'evaluation:log', { id: state.id, lines: state.pendingLines });
      state.pendingLines = [];
      state.logTimer = null;
    }, 250);
  }
}

function scheduleSave(state, immediate = false) {
  const save = async () => {
    state.saveTimer = null;
    if (state.released) return; // force-stopped: the evaluation is no longer "running"
    try {
      await Evaluation.updateOne({ _id: state.id }, { $set: { progress: state.progress, jobId: state.jobId, jobDir: state.jobDir } });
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
  state.lastOutputAt = new Date();
  const event = parseProgressLine(line);
  if (event) {
    appendLog(state, line);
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
    // keep the log readable: one progress bar line every few seconds, plus the final one
    if (bar.done === bar.total || Date.now() - state.lastBarLog > 5000) {
      state.lastBarLog = Date.now();
      appendLog(state, line);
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
  appendLog(state, line);
}

async function finish(state, code, signal) {
  state.exited = true; // main.py is gone: job.json is safe to read again (liveJobs.js)
  if (state.released) return; // force-stopped: the run slot was freed and the evaluation saved already
  try {
    await finishRun(state, code, signal);
  } finally {
    // whatever happened above, the run slot is free again and the queue moves on
    if (!state.released) {
      state.released = true;
      active.delete(state.id);
      if (!state.log.writableEnded) state.log.end();
    }
    pump().catch((e) => console.error('queue', e));
  }
}

async function finishRun(state, code, signal) {
  clearTimeout(state.saveTimer);
  clearTimeout(state.logTimer);
  if (state.pendingLines.length) toRoom(`eval:${state.id}`, 'evaluation:log', { id: state.id, lines: state.pendingLines });
  await state.importChain;
  const ev = await Evaluation.findById(state.id);
  if (!ev || state.released) return; // deleted, or force-stopped while the imports ran
  let status;
  let error = null;
  if (ev.cancelRequested) {
    status = 'error';
    error = 'cancelled by the user';
  } else if (code === 0 && state.progress.jobStatus !== 'failed') {
    status = 'completed';
  } else {
    status = 'error';
    error = state.lastError || state.lastTraceback || `main.py exited with code ${code}${signal ? ` (${signal})` : ''}`;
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
  appendLog(state, `[dashboard] ${status}${error ? `: ${error}` : ''} (exit code ${code})`);
  state.log.end();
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

async function launch(ev, { resume = false } = {}) {
  const id = String(ev._id);
  const files = await prepareConfigs(ev, { useSnapshot: resume });
  const args = buildArgs(ev, files, resume ? ev.jobId : null);
  await fsp.mkdir(config.logDir, { recursive: true });
  const logFile = path.join(config.logDir, `${id}.log`);
  const log = fs.createWriteStream(logFile, { flags: 'a', encoding: 'utf8' });

  const progress = resume && ev.progress
    ? { ...(ev.progress.toObject?.() ?? ev.progress), phase: 'starting', current: null, jobStatus: null }
    : { phase: 'starting', jobStatus: null, nTasks: 0, nDone: 0, nFailed: 0, current: null, remaining: [], tasks: [], lastEventAt: new Date() };
  const state = {
    startedAt: new Date(), lastOutputAt: null, released: false,
    id, log, ring: [], pendingLines: [], logTimer: null, saveTimer: null, progress, jobId: resume ? ev.jobId : null,
    jobDir: resume ? ev.jobDir : null, importChain: Promise.resolve(), lastBarEmit: 0, lastBarLog: 0,
    lastError: null, lastTraceback: null, modelName: files.modelCfg.name, suiteName: files.suiteData.name,
  };
  active.set(id, state);

  const header = [
    `[dashboard] ${new Date().toISOString()} ${resume ? `resume ${ev.jobId}` : 'start'}`,
    `[dashboard] model YAML: ${files.modelFile.path} (${files.modelFile.generated ? 'generated' : `identical file exists, ${files.modelFile.reused}`})`,
    `[dashboard] suite YAML: ${files.suiteFile.path} (${files.suiteFile.generated ? 'generated' : `identical file exists, ${files.suiteFile.reused}`})`,
    `[dashboard] ${config.python} ${args.join(' ')}`,
  ];
  header.forEach((l) => appendLog(state, l));

  let child;
  try {
    // Linux / macOS: own process group, so Cancel (killTree -> kill(-pid)) also stops evalkit's child processes
    child = spawn(config.python, args, { cwd: config.evalProject, env: pythonEnv(), windowsHide: true, detached: process.platform !== 'win32' });
  } catch (err) {
    active.delete(id);
    log.end();
    throw err;
  }
  state.child = child;
  ev.set({
    status: 'running', queued: false, error: null, exitCode: null, startedAt: new Date(), finishedAt: null,
    pid: child.pid, attempts: (ev.attempts || 0) + 1, logFile, command: [config.python, ...args],
    modelYaml: files.modelFile.path, suiteYaml: files.suiteFile.path, progress,
    modelName: files.modelCfg.name, suiteName: files.suiteData.name,
    ...(resume ? {} : { modelSnapshot: files.modelCfg, suiteSnapshot: files.suiteData, jobId: null, jobDir: null }),
  });
  ev.markModified('progress');
  await ev.save();
  emitUpdate(ev);

  const out = lineSplitter((line, cr) => handleLine(state, line, cr));
  const err = lineSplitter((line, cr) => handleLine(state, line, cr));
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (d) => out.push(d));
  child.stderr.on('data', (d) => err.push(d));
  child.on('error', (e) => {
    state.lastError = `cannot start ${config.python}: ${e.message}`;
  });
  child.on('close', (code, signal) => {
    out.end();
    err.end();
    finish(state, code, signal).catch((e) => console.error('finish failed', e));
  });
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
  await prepareConfigs(ev, { useSnapshot: resume, dryRun: true });
  if (active.size >= config.maxConcurrentRuns) {
    ev.set({ status: 'pending', queued: true, queuedAt: new Date(), error: null, options: { ...ev.options, resumeRequested: resume } });
    ev.markModified('options');
    await ev.save();
    emitUpdate(ev);
    return ev;
  }
  return launch(ev, { resume });
}

export async function pump() {
  while (active.size < config.maxConcurrentRuns) {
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
    await killTree(state.child.pid);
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
  const pid = state?.child?.pid ?? ev?.pid;
  if (state) {
    appendLog(state, `[dashboard] force stop: killing main.py${pid ? ` (pid ${pid})` : ''} and freeing its run slot`);
    // released first: a 'close' arriving during the kill must not run finish() over this
    state.released = true;
    active.delete(key);
    clearTimeout(state.saveTimer);
    clearTimeout(state.logTimer);
    if (state.pendingLines.length) toRoom(`eval:${key}`, 'evaluation:log', { id: key, lines: state.pendingLines });
  }
  if (pid && (state || pidAlive(pid))) await killTree(pid);
  if (state) {
    // our ends of its output pipes: a grandchild that survived the kill could hold them open
    for (const s of [state.child?.stdout, state.child?.stderr]) { try { s?.destroy(); } catch { /* closed */ } }
    if (!state.log.writableEnded) state.log.end();
  }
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

/** What holds the run slots now (MAX_CONCURRENT_RUNS): one entry per run this server started. */
export function runSlots() {
  return [...active.values()].map((s) => ({
    id: s.id, pid: s.child?.pid ?? null, processAlive: pidAlive(s.child?.pid), exited: Boolean(s.exited),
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

/** At server start: evaluations left "running" by a previous server process. */
export async function recover() {
  const stale = await Evaluation.find({ status: 'running', origin: 'dashboard' });
  for (const ev of stale) {
    if (isActive(ev._id)) continue;
    let manifest = null;
    if (ev.jobDir) { try { manifest = await readManifest(ev.jobDir); } catch { /* none */ } }
    if (manifest && manifest.status === 'running' && pidAlive(ev.pid)) {
      ev.set({ watch: true }); // still running: follow it through job.json
    } else if (manifest && manifest.status === 'finished') {
      ev.set({ status: 'completed', finishedAt: manifest.finished_at ? new Date(manifest.finished_at) : new Date(), progress: progressFromManifest(manifest) });
      await importJobResults(ev, ev.jobDir);
    } else {
      ev.set({ status: 'error', error: 'the dashboard server stopped while this evaluation was running; use Resume to continue', pid: null,
        ...(manifest ? { progress: progressFromManifest(manifest) } : {}) });
    }
    ev.markModified('progress');
    await ev.save();
  }
  // Imported jobs that are still running (e.g. started from the CLI) are followed only when the user
  // switches "Follow" on (POST /api/evaluations/:id/watch): reading job.json can collide with evalkit's writes.
  clearInterval(watchTimer);
  watchTimer = setInterval(() => watchTick().catch(() => {}), 20000);
  await pump();
}

export function shutdownRunner() {
  clearInterval(watchTimer);
}

export const _internal = { handleLine, handleEvent, finish, active, FINISHED };
