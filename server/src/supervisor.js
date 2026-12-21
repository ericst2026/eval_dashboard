// Keeps the dashboard server running (scripts/start-services.ps1 starts this, not index.js directly).
//
//   node src/supervisor.js
//
// Starts src/index.js, starts it again after an unexpected exit (after 2 s, doubling up to 1 min when it
// keeps failing; back to 2 s once it ran for 5 min), and writes everything to runtime/logs/server.log
// with a time stamp per line, including why the server stopped (exit code / signal). The log is kept
// across restarts (rotated at 20 MB to server.log.1). Running evaluations do not depend on the server:
// a restarted server follows them again (services/runner.js).
//
// Stop: end this process (scripts/stop-services.ps1 does); the server ends with it.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, '..');
const logDir = path.resolve(serverDir, '..', 'runtime', 'logs');
const logFile = path.join(logDir, 'server.log');
const MAX_LOG = 20 * 1024 * 1024;
fs.mkdirSync(logDir, { recursive: true });

function write(text) {
  try {
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > MAX_LOG) fs.renameSync(logFile, `${logFile}.1`);
    fs.appendFileSync(logFile, text);
  } catch { /* the log is best effort */ }
}
const stamp = () => new Date().toISOString();
const note = (m) => write(`${stamp()} [supervisor] ${m}\n`);

function pipe(stream, tag) {
  let buf = '';
  stream.setEncoding('utf8');
  stream.on('data', (d) => {
    buf += d;
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    if (lines.length) write(lines.map((l) => `${stamp()} ${tag}${l}\n`).join(''));
  });
  stream.on('end', () => { if (buf) write(`${stamp()} ${tag}${buf}\n`); });
}

let child = null;
let stopping = false;
let delay = 2000;

function start() {
  const startedAt = Date.now();
  child = spawn(process.execPath, ['src/index.js'], { cwd: serverDir, env: { ...process.env, EVD_SUPERVISED: '1' },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  note(`server started (pid ${child.pid})`);
  pipe(child.stdout, '');
  pipe(child.stderr, '[stderr] ');
  child.on('exit', (code, signal) => {
    const ran = Math.round((Date.now() - startedAt) / 1000);
    child = null;
    if (stopping) { note(`server stopped (code ${code}${signal ? `, ${signal}` : ''})`); process.exit(0); }
    if (ran > 300) delay = 2000;
    note(`server ended unexpectedly after ${ran} s (code ${code}${signal ? `, ${signal}` : ''}); starting it again in ${delay / 1000} s`);
    setTimeout(start, delay);
    delay = Math.min(60000, delay * 2);
  });
}

function stop(signal) {
  stopping = true;
  note(`supervisor stopping (${signal})`);
  if (child) child.kill('SIGTERM'); else process.exit(0);
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
process.on('SIGBREAK', () => stop('SIGBREAK'));

note(`supervisor started (pid ${process.pid}, node ${process.version})`);
start();
