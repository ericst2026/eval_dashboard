// Tests for the December 2026 features: soft delete, registration approval, delete rules, run-queue
// settings, reference levels of the analysis report. No database: queries are inspected before they
// would reach MongoDB, and model methods are replaced where a function reads or writes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { softDelete, WITH_DELETED } from '../src/models/softDelete.js';

/** The filter / pipeline a query would send, after the plugin's middleware ran (no connection needed). */
async function filterOf(query) {
  await new Promise((resolve, reject) => query.model.schema.s.hooks.execPre(query.op, query, [], (e) => (e ? reject(e) : resolve())));
  return query.getFilter();
}

test('soft delete: reads hide deleted documents unless asked, or unless the filter names deletedAt', async () => {
  const schema = new mongoose.Schema({ name: String });
  schema.plugin(softDelete);
  const M = mongoose.model(`SoftDeleteTest${Date.now()}`, schema);
  assert.ok(M.schema.path('deletedAt') && M.schema.path('deletedBy') && M.schema.path('deletedNote'), 'fields added');
  assert.deepEqual(await filterOf(M.find({ name: 'a' })), { name: 'a', deletedAt: null });
  assert.deepEqual(await filterOf(M.findOne({ name: 'a' })), { name: 'a', deletedAt: null });
  assert.deepEqual(await filterOf(M.countDocuments({})), { deletedAt: null });
  assert.deepEqual(await filterOf(M.find({ name: 'a' }).setOptions(WITH_DELETED)), { name: 'a' }, 'the Trash reads everything');
  assert.deepEqual(await filterOf(M.find({ deletedAt: { $ne: null } })), { deletedAt: { $ne: null } }, 'a filter on deletedAt is kept as it is');
  // aggregate: a $match is put first
  const agg = M.aggregate([{ $group: { _id: '$name' } }]);
  await new Promise((resolve, reject) => M.schema.s.hooks.execPre('aggregate', agg, [], (e) => (e ? reject(e) : resolve())));
  assert.deepEqual(agg.pipeline()[0], { $match: { deletedAt: null } });
  const all = M.aggregate([{ $group: { _id: '$name' } }]).option({ withDeleted: true });
  await new Promise((resolve, reject) => M.schema.s.hooks.execPre('aggregate', all, [], (e) => (e ? reject(e) : resolve())));
  assert.deepEqual(all.pipeline()[0], { $group: { _id: '$name' } });
});

test('registration approval: pending and denied accounts are blocked, missing means approved', async () => {
  const { approvalBlock, approvalOf } = await import('../src/services/registration.js');
  assert.equal(approvalOf({}), 'approved', 'accounts from before approval existed');
  assert.equal(approvalBlock({ approval: 'approved' }), null);
  assert.equal(approvalBlock({}), null);
  const pending = approvalBlock({ approval: 'pending' });
  assert.deepEqual([pending.status, pending.code], [403, 'approval_pending']);
  const denied = approvalBlock({ approval: 'denied', approvalNote: 'not part of the team' });
  assert.deepEqual([denied.status, denied.code], [403, 'approval_denied']);
  assert.match(denied.message, /not part of the team/, 'the administrator\'s reason is shown');
});

test('delete rules: what blocks a delete answers 409 with the list; restore rights', async () => {
  const { assertDeletable, canRestore } = await import('../src/services/trash.js');
  assert.doesNotThrow(() => assertDeletable({ blocking: [], affected: [{ kind: 'evaluation', count: 3 }] }, 'model'));
  const deps = { blocking: [{ kind: 'evaluation', id: '1', name: 'e1', reason: 'running' }, { kind: 'suite', id: '2', name: 's', reason: 'uses this dataset' }], affected: [] };
  assert.throws(() => assertDeletable(deps, 'dataset'), (e) => e.status === 409 && /stop the running evaluation/.test(e.message)
    && /remove the dataset from the test suite/.test(e.message) && e.details === deps);
  const admin = { _id: 'a', role: 'admin' };
  const owner = { _id: 'o', role: 'user' };
  const other = { _id: 'x', role: 'user' };
  const doc = { owner: 'o', deletedBy: 'a' };
  assert.equal(canRestore('evaluation', doc, admin), true);
  assert.equal(canRestore('evaluation', doc, owner), true, 'the owner');
  assert.equal(canRestore('evaluation', doc, other), false);
  assert.equal(canRestore('evaluation', { owner: 'z', deletedBy: 'x' }, other), true, 'who deleted it');
  assert.equal(canRestore('user', { deletedBy: 'x' }, other), false, 'accounts: administrators only');
  assert.equal(canRestore('dataset', { deletedBy: 'x' }, other), false);
});

test('run queue settings: 1 to 64 parallel runs, paused is a boolean, saved to settings.runQueue', async () => {
  const { default: Setting } = await import('../src/models/Setting.js');
  const { saveRunSettings, runSettings, MAX_RUNS_LIMIT } = await import('../src/services/runSettings.js');
  const original = Setting.updateOne;
  const writes = [];
  Setting.updateOne = async (q, u, o) => { writes.push({ q, u, o }); return { acknowledged: true }; };
  try {
    for (const bad of [0, -1, 1.5, 'x', MAX_RUNS_LIMIT + 1]) {
      await assert.rejects(saveRunSettings({ maxConcurrent: bad }), (e) => e.status === 400, String(bad));
    }
    await assert.rejects(saveRunSettings({ paused: 'yes' }), (e) => e.status === 400);
    const s = await saveRunSettings({ maxConcurrent: 3, paused: true }, { _id: 'u1' });
    assert.deepEqual([s.maxConcurrent, s.paused], [3, true]);
    assert.deepEqual(runSettings(), s, 'cached for the runner');
    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0].q, { key: 'runQueue' });
    assert.equal(writes[0].o.upsert, true);
  } finally {
    Setting.updateOne = original;
  }
});

test('analysis report: reference levels, lower-is-better, score above chance', async () => {
  const { levelOf, normalized, benchmarkFor, loadStandards } = await import('../src/services/evaluationReport.js');
  const bench = { unit: 'percent', random_baseline: 25, levels: { minimum: 40, usable: 60, strong: 80 } };
  assert.equal(levelOf(85, bench), 'strong');
  assert.equal(levelOf(60, bench), 'usable');
  assert.equal(levelOf(45, bench), 'minimum');
  assert.equal(levelOf(30, bench), 'below_minimum');
  assert.equal(levelOf(null, bench), null);
  const ppl = { unit: 'raw', higher_is_better: false, levels: { minimum: 20, usable: 12, strong: 8 } };
  assert.equal(levelOf(10, ppl), 'usable', 'lower is better: levels are maximum values');
  assert.equal(normalized(25, bench), 0, 'random baseline = 0');
  assert.equal(normalized(100, bench), 100);
  assert.equal(normalized(62.5, bench), 50);
  assert.equal(normalized(5, ppl), null, 'only for percent, higher-is-better benchmarks');
  const s = loadStandards();
  assert.ok(s && s.byAlias.size > 0, 'references/standards/llm-thresholds.json loads');
  assert.ok(benchmarkFor('evalkit_q35_gpqa_diamond', s) || benchmarkFor('gsm8k', s), 'dashboard dataset names map to a benchmark');
});
