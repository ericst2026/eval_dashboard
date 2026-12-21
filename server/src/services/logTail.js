// Follows the log file a running main.py writes to (runner.js), from a byte offset.
//
// main.py is started detached with its output going straight into runtime/logs/<id>.log, so it does not
// depend on the dashboard server: the run goes on when the server stops or restarts. The server reads
// what was appended since `offset`, line by line, and remembers how far it got (Evaluation.runLog.offset),
// so a restarted server continues where the previous one stopped.
import fsp from 'node:fs/promises';
import { lineSplitter } from './progressParser.js';

/** Index of the last line end (\n or \r) in a buffer, -1 if none. These bytes never occur inside a UTF-8 character. */
export function lastLineEnd(buf) {
  for (let i = buf.length - 1; i >= 0; i -= 1) if (buf[i] === 0x0a || buf[i] === 0x0d) return i;
  return -1;
}

/**
 * @param {string} file log file
 * @param {number} offset first byte to read (bytes before it were handled already)
 * @param {(line: string, cr: boolean) => void} onLine called for every complete line (cr: a tqdm redraw)
 */
export function createTail(file, offset, onLine, { interval = 400 } = {}) {
  let consumed = offset; // bytes up to here were handed to onLine
  let rest = Buffer.alloc(0); // bytes after `consumed` without a line end yet
  let timer = null;
  let running = null; // the read in progress
  const splitter = lineSplitter(onLine);

  async function readOnce() {
    let st;
    try { st = await fsp.stat(file); } catch { return false; }
    if (st.size < consumed) { consumed = 0; rest = Buffer.alloc(0); } // the file was replaced
    let from = consumed + rest.length;
    if (from >= st.size) return false;
    const fh = await fsp.open(file, 'r');
    try {
      while (from < st.size) {
        const n = Math.min(st.size - from, 1 << 20);
        const buf = Buffer.alloc(n);
        const { bytesRead } = await fh.read(buf, 0, n, from);
        if (!bytesRead) break;
        from += bytesRead;
        const data = rest.length ? Buffer.concat([rest, buf.subarray(0, bytesRead)]) : buf.subarray(0, bytesRead);
        const end = lastLineEnd(data);
        if (end < 0) { rest = Buffer.from(data); continue; }
        const done = data.subarray(0, end + 1);
        rest = Buffer.from(data.subarray(end + 1));
        consumed += done.length;
        splitter.push(done.toString('utf8'));
      }
    } finally {
      await fh.close();
    }
    return true;
  }

  const read = () => {
    if (!running) running = readOnce().catch(() => false).finally(() => { running = null; });
    return running;
  };

  return {
    /** Bytes handled so far (saved with the progress, so a restarted server continues from here). */
    offset: () => consumed,
    start() {
      if (!timer) timer = setInterval(() => { read(); }, interval);
      return read();
    },
    stop() { clearInterval(timer); timer = null; },
    /** Read everything written so far; `final`: the process ended, so a last line without line end counts too. */
    async drain({ final = false } = {}) {
      if (running) await running;
      while (await read()) { /* until nothing new */ }
      if (final && rest.length) {
        consumed += rest.length;
        const text = rest.toString('utf8');
        rest = Buffer.alloc(0);
        splitter.push(text);
        splitter.end();
      }
    },
  };
}
