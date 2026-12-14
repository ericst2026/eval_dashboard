// Shared by the model files: mongoose, Schema helpers and enums.
import mongoose from 'mongoose';

export const { Schema } = mongoose;
export const Mixed = Schema.Types.Mixed;
export const VISIBILITY = ['public', 'private'];
export default mongoose;
