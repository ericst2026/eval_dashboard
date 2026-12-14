// Statistics used by the analysis pages. They mirror evalkit's own rules so the
// dashboard shows the same numbers as `python main.py report ...`:
//   evalkit/reports/job_data.py      choose_primary (headline metric)
//   evalkit/reports/entry_summary.py combine (size-weighted entry score)
//   evalkit/stats.py                 ci95, paired / unpaired differences, McNemar

export const Z95 = 1.959963984540054;

export const PRIMARY_METRICS = [
  'mt_bench_score', 'simpleqa_correct',
  'acc_norm', 'acc', 'exact_match', 'prompt_level_strict_acc', 'pass@1', 'pass_at_1',
  'f1', 'em', 'mc2', 'score', 'word_perplexity',
];
export const PRIMARY_FILTERS = ['strict-match', 'none', 'all', 'get-answer', 'flexible-extract'];
export const NOT_PROPORTIONS = ['perplexity', 'bits_per_byte', 'bleu', 'rouge', 'ter', 'chrf', 'mt_bench'];

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** True when the metric is a proportion in [0, 1] (shown as a percentage). */
export function isProportion(metric) {
  const m = String(metric || '').toLowerCase();
  return !NOT_PROPORTIONS.some((p) => m.includes(p));
}

export function ci95(value, stderr) {
  if (!isNum(value) || !isNum(stderr)) return [null, null];
  return [value - Z95 * stderr, value + Z95 * stderr];
}

export function choosePrimary(rows) {
  const usable = (rows || []).filter((r) => r && r.metric);
  if (!usable.length) return null;
  const rank = (r) => {
    const m = PRIMARY_METRICS.indexOf(r.metric);
    const f = PRIMARY_FILTERS.indexOf(r.filter);
    return [m < 0 ? 99 : m, f < 0 ? 99 : f];
  };
  return usable.reduce((best, r) => {
    const [a1, a2] = rank(r);
    const [b1, b2] = rank(best);
    return a1 < b1 || (a1 === b1 && a2 < b2) ? r : best;
  });
}

/** Size-weighted value and stderr of rows of ONE metric/filter (disjoint document sets). */
export function combine(rows) {
  const total = rows.reduce((s, r) => s + (r.n_evaluated || 0), 0);
  const value = total ? rows.reduce((s, r) => s + r.value * (r.n_evaluated || 0), 0) / total : null;
  let stderr = null;
  if (total && rows.every((r) => isNum(r.stderr))) {
    stderr = Math.sqrt(rows.reduce((s, r) => s + ((r.n_evaluated || 0) / total) ** 2 * r.stderr ** 2, 0));
  }
  const [low, high] = ci95(value, stderr);
  return {
    value, stderr, ci95_low: low, ci95_high: high, n_evaluated: total,
    n_total: rows.reduce((s, r) => s + (r.n_total || 0), 0), n_subtasks: rows.length,
  };
}

/** Entry (benchmark) summary over its finished leaf tasks, like evalkit's build_entry_summary. */
export function summarizeEntry(taskResults, nSubtasks) {
  const byKey = new Map();
  for (const tr of taskResults) {
    for (const row of tr.rows || []) {
      if (!isNum(row.value)) continue;
      const key = `${row.metric}\u0000${row.filter}`;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(row);
    }
  }
  const metrics = [];
  for (const [key, rows] of byKey) {
    if (rows.length !== taskResults.length) continue; // only metrics every finished subtask has
    const [metric, filter] = key.split('\u0000');
    metrics.push({ metric, filter, higher_is_better: rows[0].higher_is_better, ...combine(rows) });
  }
  const headline = metrics.length ? choosePrimary(metrics) : null;
  return {
    nSubtasks, nDone: taskResults.length, complete: taskResults.length === nSubtasks, headline, metrics,
  };
}

/* ------------------------------------------------------------ comparisons */
function normalCdf(x) {
  // Abramowitz-Stegun 7.1.26 via erf
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592)
    * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

function withInterval(diff, se, method) {
  if (!isNum(se) || se === 0) {
    return { diff, se, ci95_low: diff, ci95_high: diff, p_value: se === 0 ? (diff === 0 ? 1 : 0) : null,
      significant: se === 0 ? diff !== 0 : null, method };
  }
  const z = diff / se;
  const p = 2 * (1 - normalCdf(Math.abs(z)));
  return { diff, se, ci95_low: diff - Z95 * se, ci95_high: diff + Z95 * se, p_value: p, significant: p < 0.05, method };
}

export function unpairedDifference(a, seA, b, seB) {
  const diff = b - a;
  if (!isNum(seA) || !isNum(seB)) {
    return { diff, se: null, ci95_low: null, ci95_high: null, p_value: null, significant: null,
      method: 'unpaired (stderr unknown)' };
  }
  return withInterval(diff, Math.sqrt(seA ** 2 + seB ** 2), 'unpaired');
}

function logChoose(n, k) {
  let s = 0;
  for (let i = 1; i <= k; i += 1) s += Math.log(n - k + i) - Math.log(i);
  return s;
}

/** Exact two-sided McNemar test on the discordant pairs. */
export function mcnemarExact(onlyA, onlyB) {
  const n = onlyA + onlyB;
  if (n === 0) return 1;
  const k = Math.min(onlyA, onlyB);
  let tail = 0;
  for (let i = 0; i <= k; i += 1) tail += Math.exp(logChoose(n, i) - n * Math.LN2);
  return Math.min(1, 2 * tail);
}

/** Paired difference B - A over the same documents (values aligned by index). */
export function pairedDifference(valuesA, valuesB) {
  const n = valuesA.length;
  const diffs = valuesA.map((a, i) => valuesB[i] - a);
  const mean = n ? diffs.reduce((s, d) => s + d, 0) / n : 0;
  if (n < 2) {
    return { diff: mean, se: null, ci95_low: null, ci95_high: null, p_value: null, significant: null,
      method: 'paired (n < 2)', n_pairs: n };
  }
  const variance = diffs.reduce((s, d) => s + (d - mean) ** 2, 0) / (n - 1);
  const result = { ...withInterval(mean, Math.sqrt(variance / n), 'paired'), n_pairs: n };
  const binary = [...valuesA, ...valuesB].every((v) => v === 0 || v === 1);
  if (binary) {
    let onlyA = 0; let onlyB = 0; let both = 0; let neither = 0;
    valuesA.forEach((a, i) => {
      const b = valuesB[i];
      if (a === 1 && b === 1) both += 1; else if (a === 1) onlyA += 1; else if (b === 1) onlyB += 1; else neither += 1;
    });
    result.p_value = mcnemarExact(onlyA, onlyB);
    result.significant = result.p_value < 0.05;
    result.method = 'paired (exact McNemar)';
    result.contingency = { both, onlyA, onlyB, neither };
  }
  return result;
}

/** Holm-Bonferroni step-down; adds `significant_holm` to each result in place. */
export function holmAdjust(results, alpha = 0.05) {
  const tested = results.filter((r) => isNum(r.p_value)).sort((a, b) => a.p_value - b.p_value);
  let rejecting = true;
  tested.forEach((r, rank) => {
    rejecting = rejecting && r.p_value <= alpha / (tested.length - rank);
    r.significant_holm = rejecting;
  });
  for (const r of results) if (r.significant_holm === undefined) r.significant_holm = null;
  return results;
}

/** 'better' | 'worse' | 'same' | 'untestable' for B vs A. */
export function direction(result, higherIsBetter = true) {
  if (result.significant === null || result.significant === undefined) return 'untestable';
  if (!result.significant) return 'same';
  const up = result.diff > 0;
  return (higherIsBetter === false ? !up : up) ? 'better' : 'worse';
}

export function wilson(successes, n) {
  if (!n) return [null, null];
  const p = successes / n;
  const z2 = Z95 * Z95;
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (Z95 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return [centre - half, centre + half];
}
