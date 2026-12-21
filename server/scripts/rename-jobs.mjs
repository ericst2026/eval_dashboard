#!/usr/bin/env node
/**
 * Rename evalkit job folders from the old <YYYYMMDD-HHMMSS>_<model>_<suite> form to the form evalkit uses since
 * 2026-12-21, <model>_<suite>_<YYYYMMDD-HHMMSS> (evalkit.runner.job.new_job_id), and update everything that
 * names them:
 *   - in the folder: the folder itself; job_id in job.json and in every tasks/**\/result.json; the job's path
 *     in the other text files (samples.jsonl keeps sandbox paths of code tasks)
 *   - in the dashboard database: evaluations (jobId, jobDir, the command of the last attempt), task and
 *     entry results (jobId)
 *
 *   node scripts/rename-jobs.mjs                 # dry run: lists what would change
 *   node scripts/rename-jobs.mjs --apply         # do it (take a backup first: npm run db:backup)
 *   options: --root <jobs folder> (default: the dashboard's evalkit jobs folder, config.jobsDir)
 *            --uri <mongodb uri with database> (default: MONGO_URI)
 *
 * Skipped: jobs that are running (job.json status, or a running / queued evaluation), folders whose new name
 * is taken, and folders that are open in another program (Windows refuses the rename; run again later).
 * Each applied run writes the old -> new list to runtime/logs/rename-jobs-<time>.json. Running it again
 * finds nothing to do: names already in the new form are left alone.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { MongoClient } from 'mongodb';
import { config } from '../src/config.js';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const apply = args.includes('--apply');
const root = path.resolve(opt('--root', config.jobsDir));
const uri = opt('--uri', config.mongoUri);

const OLD = /^(\d{8}-\d{6})_(.+)$/;
const TEXT = /\.(json|jsonl|md|txt|ya?ml|csv|html|log)$/i;
export const newJobId = (oldId) => { const m = OLD.exec(oldId); return m ? `${m[2]}_${m[1]}` : null; };

async function textFiles(dir) {
  const out = [];
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...await textFiles(p));
    else if (TEXT.test(e.name)) out.push(p);
  }
  return out;
}
// job ids appear as JSON strings; paths in JSON have doubled backslashes on Windows
function rewrite(text, oldId, newId, oldDir, newDir) {
  const esc = (s) => JSON.stringify(s).slice(1, -1);
  return text.split(esc(oldDir)).join(esc(newDir)).split(oldDir).join(newDir)
    .split(`"${oldId}"`).join(`"${newId}"`);
}

if (!fs.existsSync(root)) { console.error(`no jobs folder: ${root}`); process.exit(2); }
const client = await MongoClient.connect(uri);
const db = client.db();
const done = [];
try {
  const names = (await fsp.readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory() && OLD.test(e.name)).map((e) => e.name).sort();
  console.log(`${root}: ${names.length} job folder(s) with the old name${apply ? '' : ' (dry run: add --apply to rename)'}`);
  for (const oldId of names) {
    const newId = newJobId(oldId);
    const oldDir = path.join(root, oldId);
    const newDir = path.join(root, newId);
    let manifest = null;
    try { manifest = JSON.parse(await fsp.readFile(path.join(oldDir, 'job.json'), 'utf8')); } catch { /* not an evalkit job */ }
    if (!manifest) { console.log(`  skip ${oldId}: no job.json`); continue; }
    if (manifest.status === 'running') { console.log(`  skip ${oldId}: running`); continue; }
    const busy = await db.collection('evaluations').findOne({ jobId: oldId, status: { $in: ['running', 'pending'] } }, { projection: { name: 1, status: 1 } });
    if (busy && busy.status === 'running') { console.log(`  skip ${oldId}: evaluation "${busy.name}" is running`); continue; }
    if (fs.existsSync(newDir)) { console.log(`  skip ${oldId}: ${newId} exists already`); continue; }
    const evs = await db.collection('evaluations').countDocuments({ jobId: oldId });
    const tasks = await db.collection('taskresults').countDocuments({ jobId: oldId });
    const entries = await db.collection('entryresults').countDocuments({ jobId: oldId });
    console.log(`  ${oldId} -> ${newId}  (${evs} evaluation(s), ${tasks} task / ${entries} entry results)`);
    if (!apply) continue;
    try {
      await fsp.rename(oldDir, newDir); // first: fails cleanly while a file inside is open
    } catch (e) {
      console.log(`    not renamed: ${e.code || e.message} (a file in it is open?); run again later`);
      continue;
    }
    let files = 0;
    for (const f of await textFiles(newDir)) {
      const text = await fsp.readFile(f, 'utf8');
      const next = rewrite(text, oldId, newId, oldDir, newDir);
      if (next !== text) {
        await fsp.writeFile(`${f}.renaming`, next, 'utf8');
        await fsp.rename(`${f}.renaming`, f);
        files += 1;
      }
    }
    const evDocs = await db.collection('evaluations').find({ jobId: oldId }, { projection: { jobDir: 1, command: 1 } }).toArray();
    for (const ev of evDocs) {
      const set = { jobId: newId };
      if (ev.jobDir) set.jobDir = path.resolve(ev.jobDir) === oldDir ? newDir : ev.jobDir.split(oldId).join(newId);
      if (Array.isArray(ev.command)) set.command = ev.command.map((a) => (a === oldId ? newId : a));
      await db.collection('evaluations').updateOne({ _id: ev._id }, { $set: set });
    }
    await db.collection('taskresults').updateMany({ jobId: oldId }, { $set: { jobId: newId } });
    await db.collection('entryresults').updateMany({ jobId: oldId }, { $set: { jobId: newId } });
    done.push({ old: oldId, new: newId, folder: newDir, filesRewritten: files, evaluations: evDocs.length, taskResults: tasks, entryResults: entries });
    console.log(`    done: ${files} file(s) rewritten`);
  }
  if (apply && done.length) {
    await fsp.mkdir(config.logDir, { recursive: true });
    const out = path.join(config.logDir, `rename-jobs-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    await fsp.writeFile(out, JSON.stringify({ root, renamed: done }, null, 2));
    console.log(`renamed ${done.length}; list: ${out}`);
  }
} finally {
  await client.close();
}
