// Collection `modelprofiles`.
import mongoose, { Schema, Mixed, VISIBILITY } from './_common.js';
import { softDelete } from './softDelete.js';

// A model profile, i.e. the content of one configs/models/<name>.yaml.
// `config` holds the evalkit keys exactly as written in YAML.
const modelProfileSchema = new Schema({
  name: { type: String, required: true, trim: true }, // unique per category (index below)
  description: { type: String, default: '' },
  config: { type: Mixed, required: true },
  source: { type: String, enum: ['project', 'dashboard', 'reference'], default: 'dashboard' },
  projectFile: { type: String, default: null }, // configs/models/<x>.yaml in eval_project (read-only)
  modified: { type: Boolean, default: false }, // project profile edited in the dashboard
  comments: { type: String, default: '' }, // header comments of the project YAML
  tags: { type: [String], default: [] },
  // null owner = shared profile (imported from eval_project); only admins edit it
  owner: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  // public: everyone can evaluate it and see its evaluations; private: only the owner
  visibility: { type: String, enum: VISIBILITY, default: 'public' },
  // 'own': a profile you can evaluate. 'reference': a published model (not runnable) whose published
  // scores are stored as reference evaluations; shown only in the Reference section.
  category: { type: String, enum: ['own', 'reference'], default: 'own' },
  // reference models: {family, version, sizeB, activeB, kind: base|instruct, hfId, released}
  reference: { type: Mixed, default: null },
}, { timestamps: true, minimize: false });
modelProfileSchema.index({ category: 1, name: 1 }, { unique: true });

modelProfileSchema.plugin(softDelete); // deletedAt: hidden everywhere unless asked for (models/softDelete.js)
export const ModelProfile = mongoose.model('ModelProfile', modelProfileSchema);
export default ModelProfile;
