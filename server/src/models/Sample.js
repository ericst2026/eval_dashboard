// Collection `samples`.
import mongoose, { Schema, Mixed } from './_common.js';

// One evaluated document of one leaf task.
const sampleSchema = new Schema({
  evaluation: { type: Schema.Types.ObjectId, ref: 'Evaluation' },
  task: String,
  entry: String,
  docId: Number,
  requestType: String,
  score: Number, // value of the task's headline metric (under its filter) for this document
  metrics: Mixed, // {filter: {metric: value}}
  prompt: String,
  gold: Mixed,
  outputs: Mixed,
  extracted: Mixed,
  options: Mixed,
  promptTokens: Number,
  outputTokens: Number,
  latencyS: Number,
  requestErrors: [String],
  thinkingFinished: Mixed,
  docMeta: Mixed,
  truncated: Boolean,
}, { minimize: false });
sampleSchema.index({ evaluation: 1, task: 1, docId: 1 }, { unique: true });
sampleSchema.index({ evaluation: 1, task: 1, score: 1 });

export const Sample = mongoose.model('Sample', sampleSchema);
export default Sample;
