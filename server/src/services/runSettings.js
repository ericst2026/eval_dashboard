// Run queue settings, changed by administrators in the UI (Evaluate → Run queue):
//   maxConcurrent  how many evaluations run at the same time (MAX_CONCURRENT_RUNS in .env is only the
//                  starting value, default 3)
//   paused         true: queued evaluations wait; nothing new starts until the queue is resumed
// Kept in the `settings` collection (key runQueue) and cached here, so the runner reads them without a query.
import { config } from '../config.js';
import { Setting } from '../models/index.js';

const KEY = 'runQueue';
export const MAX_RUNS_LIMIT = 64;
let cache = null;

const defaults = () => ({ maxConcurrent: config.maxConcurrentRuns, paused: false });

export async function loadRunSettings() {
  const doc = await Setting.findOne({ key: KEY }).lean();
  cache = { ...defaults(), ...(doc?.value || {}) };
  return cache;
}

export function runSettings() {
  return cache || defaults();
}

/** Validate and store {maxConcurrent?, paused?}. Returns the new settings. */
export async function saveRunSettings(patch = {}, user = null) {
  const next = { ...runSettings() };
  if (patch.maxConcurrent !== undefined) {
    const n = Number(patch.maxConcurrent);
    if (!Number.isInteger(n) || n < 1 || n > MAX_RUNS_LIMIT) {
      throw Object.assign(new Error(`the number of parallel runs is a whole number from 1 to ${MAX_RUNS_LIMIT}`), { status: 400 });
    }
    next.maxConcurrent = n;
  }
  if (patch.paused !== undefined) {
    if (typeof patch.paused !== 'boolean') throw Object.assign(new Error('paused is true or false'), { status: 400 });
    next.paused = patch.paused;
  }
  await Setting.updateOne({ key: KEY }, { $set: { value: next, updatedBy: user?._id || null } }, { upsert: true });
  cache = next;
  return next;
}
