/**
 * Dataset inventory.
 *
 * The catalog (services/datasets.js) lists everything eval_project could run. The *inventory* is the
 * part of it this team works with:
 *   active   - used by at least one of your test suites (reason 'suite'), or added by hand on the
 *              Datasets page (reason 'manual'); shown on the Datasets page
 *   pending  - everything else; offered as candidates by "Add datasets"
 * Suites drive it: adding a dataset to a suite activates it, removing it from every suite returns it to
 * pending (unless it was added by hand). `inSuites` lists the suites that use each dataset.
 */
import { Dataset, Suite } from '../models/index.js';

/** Recompute active / pending from the suites. Cheap (two indexed updates + one per used dataset). */
export async function refreshInventory() {
  const suites = await Suite.find({ category: { $ne: 'reference' } }, { name: 1, tasks: 1 }).lean();
  const usage = new Map();
  for (const s of suites) {
    for (const t of s.tasks || []) {
      if (!usage.has(t.name)) usage.set(t.name, new Set());
      usage.get(t.name).add(s.name);
    }
  }
  const names = [...usage.keys()];
  const ops = names.map((name) => ({
    updateOne: {
      filter: { name },
      update: { $set: { inventory: 'active', inSuites: [...usage.get(name)].sort() } },
    },
  }));
  for (let i = 0; i < ops.length; i += 500) await Dataset.bulkWrite(ops.slice(i, i + 500), { ordered: false });
  // reason: 'suite' unless it had been added by hand
  await Dataset.updateMany({ name: { $in: names }, inventoryReason: { $ne: 'manual' } }, { $set: { inventoryReason: 'suite' } });
  await Dataset.updateMany({ name: { $nin: names }, inventoryReason: { $ne: 'manual' } },
    { $set: { inventory: 'pending', inventoryReason: null, inSuites: [] } });
  await Dataset.updateMany({ name: { $nin: names }, inventoryReason: 'manual' }, { $set: { inventory: 'active', inSuites: [] } });
  const known = new Set(await Dataset.distinct('name', { name: { $in: names } }));
  const [active, pending] = await Promise.all([Dataset.countDocuments({ inventory: 'active' }), Dataset.countDocuments({ inventory: { $ne: 'active' } })]);
  return { active, pending, usedBySuites: names.length, unknown: names.filter((n) => !known.has(n)) };
}

/** Add datasets to the inventory by hand. */
export async function addToInventory(names, user) {
  const r = await Dataset.updateMany({ name: { $in: names }, inventory: { $ne: 'active' } },
    { $set: { inventory: 'active', inventoryReason: 'manual', activatedBy: user?._id || null, activatedAt: new Date() } });
  return { added: r.modifiedCount };
}

/** Remove hand-added datasets; datasets still used by a suite stay active. */
export async function removeFromInventory(names) {
  const used = await Dataset.find({ name: { $in: names }, 'inSuites.0': { $exists: true } }, { name: 1, inSuites: 1 }).lean();
  const usedNames = new Set(used.map((d) => d.name));
  const r = await Dataset.updateMany({ name: { $in: names.filter((n) => !usedNames.has(n)) } },
    { $set: { inventory: 'pending', inventoryReason: null, activatedBy: null, activatedAt: null } });
  return { removed: r.modifiedCount, keptBecauseUsed: used.map((d) => ({ name: d.name, suites: d.inSuites })) };
}
