// Parse the output of `python main.py run`.
//
// evalkit writes one machine-readable line per progress event (evalkit/runner/progress.py):
//   INFO evalkit.progress: EVALKIT_PROGRESS {"event": "task_start", "job_id": ..., ...}
// lm-eval / tqdm write request progress bars terminated by '\r':
//   Running loglikelihood requests:  40%|####      | 8/20 [00:02<00:03,  3.9it/s]
// evalkit prints expected failures as `error: <message>` on stderr.

export const MARKER = 'EVALKIT_PROGRESS';
const TQDM = /^\s*(.*?):?\s*(\d{1,3})%\|[^|]*\|\s*(\d+)\/(\d+)\s*(?:\[([^\]]*)\])?/;

export function parseProgressLine(line) {
  const at = line.indexOf(MARKER);
  if (at < 0) return null;
  const json = line.slice(at + MARKER.length).trim();
  try {
    const event = JSON.parse(json);
    return event && typeof event.event === 'string' ? event : null;
  } catch {
    return null;
  }
}

export function parseTqdm(line) {
  const m = TQDM.exec(line);
  if (!m) return null;
  const [, label, , done, total, timing] = m;
  const eta = timing ? (timing.split('<')[1] || '').split(',')[0].trim() || null : null;
  const rate = timing ? (timing.split(',')[1] || '').trim() || null : null;
  return { label: label.trim() || 'requests', done: Number(done), total: Number(total), eta, rate };
}

export function parseErrorLine(line) {
  const m = /^error:\s+(.*)$/.exec(line.trim());
  return m ? m[1] : null;
}

/**
 * Split a chunk stream into lines. '\n' ends a normal line, a lone '\r' ends a
 * progress-bar redraw (flag `cr`). Returns a function to call with each chunk.
 */
export function lineSplitter(onLine) {
  let buf = '';
  return {
    push(chunk) {
      buf += chunk;
      let i;
      // eslint-disable-next-line no-cond-assign
      while ((i = buf.search(/\r\n|\n|\r/)) >= 0) {
        const sep = buf[i] === '\r' && buf[i + 1] === '\n' ? 2 : 1;
        const cr = buf[i] === '\r' && sep === 1;
        const line = buf.slice(0, i);
        buf = buf.slice(i + sep);
        if (line.length) onLine(line, cr);
      }
    },
    end() {
      if (buf.length) onLine(buf, false);
      buf = '';
    },
  };
}
