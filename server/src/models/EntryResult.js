// Collection `entryresults`.
import mongoose, { Schema, Mixed } from './_common.js';
import { softDelete } from './softDelete.js';

// One suite entry (benchmark) of one evaluation: size-weighted combination of its leaf tasks.
const entryResultSchema = new Schema({
  evaluation: { type: Schema.Types.ObjectId, ref: 'Evaluation', index: true },
  jobId: String,
  modelName: String,
  suiteName: String,
  entry: String,
  requestTypes: [String],
  nSubtasks: Number,
  nDone: Number,
  complete: Boolean,
  headline: Mixed, // {metric, filter, value, stderr, ci95_low, ci95_high, n_evaluated, n_total, n_subtasks, higher_is_better}
  metrics: [Mixed],
  finishedAt: Date,
}, { timestamps: true });
entryResultSchema.index({ evaluation: 1, entry: 1 }, { unique: true });
entryResultSchema.index({ modelName: 1, entry: 1 });

entryResultSchema.plugin(softDelete, { index: false }); // deletedAt: hidden everywhere unless asked for (models/softDelete.js)
export const EntryResult = mongoose.model('EntryResult', entryResultSchema);
export default EntryResult;
