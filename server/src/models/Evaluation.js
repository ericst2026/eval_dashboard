// Collection `evaluations`.
import mongoose, { Schema, Mixed, VISIBILITY } from './_common.js';
import { softDelete } from './softDelete.js';

const taskProgressSchema = new Schema({
  name: String,
  entry: String,
  requestType: String,
  nDocs: Number,
  status: { type: String, default: 'pending' }, // pending | running | done | awaiting_sandbox | failed | skipped
  index: Number,
  startedAt: Date,
  finishedAt: Date,
  error: String,
  skipped: Boolean, // finished in an earlier attempt (resume)
  stages: { type: Mixed, default: undefined }, // [{stage, startedAt, endedAt}]: load, prompts, requests, scoring, sandbox
}, { _id: false });

const evaluationSchema = new Schema({
  name: { type: String, default: '' },
  model: { type: Schema.Types.ObjectId, ref: 'ModelProfile' },
  suite: { type: Schema.Types.ObjectId, ref: 'Suite' },
  modelName: String,
  suiteName: String,
  modelSnapshot: Mixed, // the profile config used
  suiteSnapshot: Mixed, // the suite used
  options: { type: Mixed, default: {} },
  // pending (created / queued) | running | completed | error
  status: { type: String, enum: ['pending', 'running', 'completed', 'error'], default: 'pending', index: true },
  queued: { type: Boolean, default: false },
  queuedAt: Date,
  watch: { type: Boolean, default: false }, // followed through job.json (started outside this server process)
  cancelRequested: { type: Boolean, default: false },
  // reference = published scores of a reference model from a reference source (Reference section only)
  origin: { type: String, enum: ['dashboard', 'imported', 'reference'], default: 'dashboard' },
  jobId: { type: String, index: true },
  jobDir: String,
  modelYaml: String,
  suiteYaml: String,
  command: [String],
  pid: Number,
  exitCode: Number,
  error: String,
  logFile: String,
  // how far the server has read the log of the current attempt (runner.js / logTail.js): a restarted server
  // continues following a still running main.py from here
  runLog: { offset: Number, startOffset: Number, lastOutputAt: Date },
  progress: {
    phase: { type: String, default: null }, // starting | planning | running | finishing
    jobStatus: { type: String, default: null }, // evalkit's job status from job_done
    nTasks: { type: Number, default: 0 },
    nDone: { type: Number, default: 0 },
    nFailed: { type: Number, default: 0 },
    current: { type: Mixed, default: null }, // {task, entry, index, nDocs, startedAt, stage, stages, cached, toRequest, requests: {label, done, total, eta, rate}}
    remaining: { type: [String], default: [] },
    tasks: { type: [taskProgressSchema], default: [] },
    lastEventAt: Date,
  },
  attempts: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
  startedAt: Date,
  finishedAt: Date,
  summary: { type: Mixed, default: null }, // {entries: n, mean: x}
  notes: { type: String, default: '' },
  // training stage of the evaluated model (Analyze -> Model progress orders evaluations by it)
  checkpoint: {
    label: { type: String, default: null }, // e.g. "step 20k", "SFT epoch 2"
    step: { type: Number, default: null }, // training step / tokens seen; used for ordering and as x-axis
  },
  // benchmarks (suite entries) whose results were removed because they are wrong; the importer skips
  // them, so a re-import does not bring them back. [{entry, reason, by, byName, at}]
  excludedEntries: { type: [Mixed], default: [] },
  owner: { type: Schema.Types.ObjectId, ref: 'User', default: null }, // who created / imported it
  // copied from the model profile (kept in sync when the profile's visibility changes)
  visibility: { type: String, enum: VISIBILITY, default: 'public' },
}, { timestamps: { createdAt: false, updatedAt: true }, minimize: false });
evaluationSchema.index({ visibility: 1, owner: 1 });
evaluationSchema.index({ origin: 1, suiteName: 1, modelName: 1 });
evaluationSchema.index({ modelName: 1, suiteName: 1, createdAt: -1 });

evaluationSchema.plugin(softDelete); // deletedAt: hidden everywhere unless asked for (models/softDelete.js)
export const Evaluation = mongoose.model('Evaluation', evaluationSchema);
export default Evaluation;
