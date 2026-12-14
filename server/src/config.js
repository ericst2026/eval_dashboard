import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DASHBOARD_ROOT = path.resolve(here, '..', '..');
dotenv.config({ path: path.join(DASHBOARD_ROOT, '.env') });

const env = (key, fallback) => (process.env[key] !== undefined && process.env[key] !== '' ? process.env[key] : fallback);
const bool = (key, fallback) => ['1', 'true', 'yes'].includes(String(env(key, fallback)).toLowerCase());

const evalProject = path.resolve(env('EVAL_PROJECT', 'D:/cosmos/eval_project'));
const runtimeDir = path.resolve(env('RUNTIME_DIR', path.join(DASHBOARD_ROOT, 'runtime')));

function resolveOutputDir(value) {
  if (!value) return path.join(runtimeDir, 'outputs');
  if (value === 'project') return null; // evalkit's own default: <EVAL_PROJECT>/outputs
  return path.resolve(value);
}

const outputDir = resolveOutputDir(env('EVALKIT_OUTPUT_DIR', ''));

export const config = {
  port: Number(env('PORT', 4000)),
  mongoUri: env('MONGO_URI', 'mongodb://127.0.0.1:27017/eval_dashboard'),
  evalProject,
  python: env('PYTHON', process.platform === 'win32' ? 'python' : 'python3'), // Ubuntu has no plain `python`
  runtimeDir,
  /** null = evalkit default (<eval_project>/outputs) */
  evalkitOutputDir: outputDir,
  /** where evalkit writes the jobs this dashboard starts */
  jobsDir: path.join(outputDir ?? path.join(evalProject, 'outputs'), 'jobs'),
  generatedConfigDir: path.join(runtimeDir, 'configs'),
  logDir: path.join(runtimeDir, 'logs'),
  catalogFile: path.join(runtimeDir, 'catalog', 'datasets.json'),
  /** verify_datasets.py output: every leaf task built offline (ground truth for "runnable") */
  verifiedFile: path.join(runtimeDir, 'catalog', 'verified.json'),
  /** user-provided dataset JSON files, loaded automatically at start */
  datasetJsonDir: path.resolve(DASHBOARD_ROOT, env('DATASET_JSON_DIR', 'datasets')),
  importJobDirs: env('IMPORT_JOB_DIRS', path.join(evalProject, 'outputs', 'jobs'))
    .split(';').map((s) => s.trim()).filter(Boolean).map((p) => path.resolve(p)),
  maxConcurrentRuns: Math.max(1, Number(env('MAX_CONCURRENT_RUNS', 1))),
  importSamples: bool('IMPORT_SAMPLES', 'true'),
  sampleTextLimit: Number(env('SAMPLE_TEXT_LIMIT', 6000)),
  pythonDir: path.join(DASHBOARD_ROOT, 'server', 'python'),
  clientDist: path.join(DASHBOARD_ROOT, 'client', 'dist'),
  docsDir: path.join(DASHBOARD_ROOT, 'docs', 'site'),
  /** published-score tables kept with the dashboard (scripts/build-reference-tables.py) */
  referencesDir: path.join(DASHBOARD_ROOT, 'references'),
};
