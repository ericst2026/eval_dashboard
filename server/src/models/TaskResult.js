// Collection `taskresults`.
import mongoose, { Schema, Mixed } from './_common.js';
import { softDelete } from './softDelete.js';

const metricRowSchema = new Schema({
  metric: String,
  filter: String,
  value: Number,
  stderr: Number,
  ci95_low: Number,
  ci95_high: Number,
  higher_is_better: Mixed,
  n_evaluated: Number,
  n_total: Number,
  num_fewshot: Mixed,
}, { _id: false });

// One leaf task of one evaluation.
const taskResultSchema = new Schema({
  evaluation: { type: Schema.Types.ObjectId, ref: 'Evaluation', index: true },
  jobId: String,
  modelName: String,
  suiteName: String,
  task: String,
  entry: String,
  requestType: String,
  dataset: String,
  rows: [metricRowSchema],
  primary: metricRowSchema,
  scoring: String,
  generation: Mixed,
  subset: Mixed,
  startedAt: Date,
  finishedAt: Date,
  durationS: Number,
  stats: Mixed, // from samples: latency, tokens, errors
}, { timestamps: true });
taskResultSchema.index({ evaluation: 1, task: 1 }, { unique: true });
taskResultSchema.index({ modelName: 1, task: 1 });

taskResultSchema.plugin(softDelete, { index: false }); // deletedAt: hidden everywhere unless asked for (models/softDelete.js)
export const TaskResult = mongoose.model('TaskResult', taskResultSchema);
export default TaskResult;
