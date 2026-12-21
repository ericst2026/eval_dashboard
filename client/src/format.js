import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import duration from 'dayjs/plugin/duration';

dayjs.extend(relativeTime);
dayjs.extend(duration);

const NOT_PROPORTIONS = ['perplexity', 'bits_per_byte', 'bleu', 'rouge', 'ter', 'chrf', 'mt_bench'];

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
/**
 * The start time (YYYYMMDD-HHMMSS) inside an evalkit job id. evalkit names jobs <model>_<suite>_<time> since
 * 2026-12-21 and <time>_<model>_<suite> before (evalkit.runner.job.job_time_label); the id itself when it has none.
 */
export const jobTimeLabel = (jobId) => {
  const found = String(jobId || '').match(/\d{8}-\d{6}/g);
  return found ? found.at(-1) : jobId || '';
};
/** Display text for an evaluation's training checkpoint ({label, step}), or null. */
export const cpLabel = (e) => e?.checkpoint?.label || (isNum(e?.checkpoint?.step) ? `step ${e.checkpoint.step}` : null);
export const isProportion = (metric) => !NOT_PROPORTIONS.some((p) => String(metric || '').toLowerCase().includes(p));

/** Metric value for display: proportions as percent with 1-2 decimals, others raw. */
export function fmtMetric(value, metric, digits = 2) {
  if (!isNum(value)) return '–';
  return isProportion(metric) ? (value * 100).toFixed(digits) : value.toFixed(digits + 1);
}

export function fmtCi(low, high, metric, digits = 1) {
  if (!isNum(low) || !isNum(high)) return '';
  return `${fmtMetric(low, metric, digits)} – ${fmtMetric(high, metric, digits)}`;
}

export const fmtDiff = (d, metric, digits = 2) => {
  if (!isNum(d)) return '–';
  const v = isProportion(metric) ? d * 100 : d;
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}`;
};

export const fmtInt = (n) => (isNum(n) ? n.toLocaleString() : '–');
export const fmtDate = (d) => (d ? dayjs(d).format('YYYY-MM-DD HH:mm') : '–');
export const fromNow = (d) => (d ? dayjs(d).fromNow() : '–');
/** Clock time: HH:mm:ss today, else with the date. */
export const fmtClock = (d) => (d ? dayjs(d).format(dayjs(d).isSame(dayjs(), 'day') ? 'HH:mm:ss' : 'YYYY-MM-DD HH:mm:ss') : '–');

export function fmtDuration(seconds) {
  if (!isNum(seconds)) return '–';
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)} s`;
  const d = dayjs.duration(seconds, 'seconds');
  if (seconds < 3600) return `${Math.floor(d.asMinutes())} min ${d.seconds()} s`;
  return `${Math.floor(d.asHours())} h ${d.minutes()} min`;
}

export function elapsed(from, to) {
  if (!from) return null;
  return ((to ? new Date(to) : new Date()) - new Date(from)) / 1000;
}

export const fmtP = (p) => (isNum(p) ? (p < 0.001 ? '<0.001' : p.toFixed(3)) : '–');
