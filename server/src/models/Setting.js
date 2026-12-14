// Collection `settings`: small key -> value configuration edited in the UI (e.g. the analysis LLM).
import mongoose, { Schema, Mixed } from './_common.js';

const settingSchema = new Schema({
  key: { type: String, required: true, unique: true }, // e.g. "analysisLlm"
  value: { type: Mixed, default: null },
  updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true, minimize: false });

export const Setting = mongoose.model('Setting', settingSchema);
export default Setting;
