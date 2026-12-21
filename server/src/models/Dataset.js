// Collection `datasets`.
import mongoose, { Schema, Mixed } from './_common.js';
import { softDelete } from './softDelete.js';

const datasetSchema = new Schema({
  name: { type: String, required: true, unique: true },
  kind: { type: String, enum: ['task', 'group', 'tag', 'evaluation'], default: 'task' },
  family: String,
  // set by the catalog export (verify_datasets.py); absent = not verified (e.g. a name only known from a JSON file)
  status: { type: String, enum: ['ok', 'partial', 'unavailable'] },
  topLevel: { type: Boolean, default: true },
  requestTypes: [String],
  outputType: String,
  datasetPath: String,
  datasetName: String,
  license: String,
  revision: String,
  defaultNumFewshot: Mixed,
  nDocs: Number,
  nSubtasks: Number,
  nAvailable: Number,
  subtasks: [String],
  tags: [String],
  inSuites: [String],
  detail: String, // why (some of) the leaf tasks cannot run
  unavailableSubtasks: [String],
  verified: Boolean, // runnable status comes from building every leaf task (verify_datasets.py)
  needsJudge: Boolean,
  yamlPath: String,
  description: { type: String, default: '' },
  source: { type: String, default: 'catalog' }, // catalog | json:<file> | upload
  inspected: { type: Mixed, default: null }, // result of inspect_dataset.py
  syncedAt: Date,
  // inventory (services/inventory.js): active = used by a suite or added by hand; pending = candidate
  inventory: { type: String, enum: ['active', 'pending'], default: 'pending', index: true },
  inventoryReason: { type: String, default: null }, // suite | manual
  activatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  activatedAt: Date,
  // generation settings of the task itself (Datasets page), e.g. {max_gen_toks: 32768} or {temperature: 0.6, top_p: 0.95}:
  // merged into every suite entry of this dataset (suite entry gen_kwargs win); see runner.withTaskSettings
  genKwargs: { type: Mixed, default: null },
  genKwargsBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });
datasetSchema.index({ kind: 1, status: 1, family: 1 });

datasetSchema.plugin(softDelete); // deletedAt: hidden everywhere unless asked for (models/softDelete.js)
export const Dataset = mongoose.model('Dataset', datasetSchema);
export default Dataset;
