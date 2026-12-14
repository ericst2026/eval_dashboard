import { spawn } from 'node:child_process';
import path from 'node:path';
import { config } from '../config.js';

/** Environment for every Python process started by the dashboard. */
export function pythonEnv(extra = {}) {
  const env = {
    ...process.env,
    PYTHONUNBUFFERED: '1',
    PYTHONIOENCODING: 'utf-8',
    PYTHONUTF8: '1',
    PYTHONDONTWRITEBYTECODE: '1',
    ...extra,
  };
  if (config.evalkitOutputDir) env.EVALKIT_OUTPUT_DIR = config.evalkitOutputDir;
  else delete env.EVALKIT_OUTPUT_DIR;
  return env;
}

/**
 * Run one of the helper scripts in server/python and parse the last stdout line as JSON.
 * @returns {Promise<any>}
 */
export function runPythonJson(script, args = [], { timeoutMs = 10 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(config.python, ['-B', path.join(config.pythonDir, script), config.evalProject, ...args], {
      cwd: config.evalProject, env: pythonEnv(), windowsHide: true,
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error(`${script} timed out`)); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`cannot start ${config.python}: ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      const last = out.trim().split(/\r?\n/).pop() || '';
      if (code !== 0) {
        reject(new Error(`${script} exited with ${code}: ${err.trim().split(/\r?\n/).slice(-5).join(' | ')}`));
        return;
      }
      try {
        resolve(JSON.parse(last));
      } catch {
        reject(new Error(`${script}: unexpected output: ${last.slice(0, 300)}`));
      }
    });
  });
}
