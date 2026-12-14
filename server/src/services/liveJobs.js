/**
 * Job folders of the evaluations this server is running right now.
 *
 * While main.py runs, evalkit rewrites job.json with os.replace; on Windows that replace fails (and
 * evalkit stops) if another process has the file open at that moment. So nothing in the dashboard may
 * read job.json of a live run. runner.js registers its runs here; readers (importer.listJobFolders,
 * readFullSample, re-import) ask liveJob(dir) first and use the manifest the runner rebuilds from
 * progress events instead of the file.
 *
 * A separate module so importer.js does not import runner.js (runner already imports importer).
 */
import path from 'node:path';

let source = () => [];
const norm = (d) => path.resolve(String(d)).toLowerCase();

/** runner.js: provide the live runs as [{jobDir, manifest: () => {...}, status}] */
export function registerLiveJobs(fn) { source = fn; }

/** The live run using this job folder, or null. */
export function liveJob(dir) {
  if (!dir) return null;
  const key = norm(dir);
  return source().find((j) => j.jobDir && norm(j.jobDir) === key) || null;
}
