// Collection `suites`.
import mongoose, { Schema, Mixed } from './_common.js';
import { softDelete } from './softDelete.js';

const suiteEntrySchema = new Schema({
  name: { type: String, required: true },
  num_fewshot: { type: Mixed, default: null },
  limit: { type: Mixed, default: null },
  gen_kwargs: { type: Mixed, default: null },
}, { _id: false });

const suiteSchema = new Schema({
  name: { type: String, required: true, trim: true }, // unique per category (index below)
  description: { type: String, default: '' },
  priority: { type: Number, default: 2 },
  defaults: { type: Mixed, default: {} },
  tasks: { type: [suiteEntrySchema], default: [] },
  exclude: { type: [String], default: [] },
  source: { type: String, enum: ['project', 'dashboard', 'reference'], default: 'dashboard' },
  projectFile: { type: String, default: null },
  modified: { type: Boolean, default: false },
  comments: { type: String, default: '' },
  owner: { type: Schema.Types.ObjectId, ref: 'User', default: null }, // null = shared (project) suite
  // 'own': a suite you can run. 'reference': a source of published scores (a technical report, a
  // leaderboard, an upload); its entries are the published benchmarks. Shown only in the Reference section.
  category: { type: String, enum: ['own', 'reference'], default: 'own' },
  // reference sources: {key, title, kind, origin, url, description, notes, verified, modelKind, suite, file,
  //   benchmarks: {name: {label, setting, order, note, why, evalkit: [...]}}, nModels, nScores, retrievedAt, importedAt}
  reference: { type: Mixed, default: null },
}, { timestamps: true, minimize: false });
suiteSchema.index({ category: 1, name: 1 }, { unique: true });

suiteSchema.plugin(softDelete); // deletedAt: hidden everywhere unless asked for (models/softDelete.js)
export const Suite = mongoose.model('Suite', suiteSchema);
export default Suite;
