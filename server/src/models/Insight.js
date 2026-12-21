// Collection `insights`: analyses written by the analysis LLM (Analyze -> Model progress / Benchmark view).
import mongoose, { Schema, Mixed } from './_common.js';

const insightSchema = new Schema({
  scope: { type: String, enum: ['model', 'benchmark', 'training-report', 'evaluation-report'], required: true },
  key: { type: String, required: true }, // model name, benchmark (entry) name, or evaluation id (evaluation-report)
  suite: { type: String, default: null }, // model scope: suite filter used
  language: { type: String, default: 'en' },
  text: { type: String, required: true }, // markdown
  provider: String,
  model: String,
  usage: { type: Mixed, default: null },
  data: { type: Mixed, default: null }, // evaluation-report: the structured analysis (levels, domains, subjects, failure labels)
  evaluationIds: [{ type: Schema.Types.ObjectId, ref: 'Evaluation' }], // what the analysis was based on
  user: { type: Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });
insightSchema.index({ scope: 1, key: 1, createdAt: -1 });

export const Insight = mongoose.model('Insight', insightSchema);
export default Insight;
