// ECharts option builders shared by the analysis pages.
// Marks: thin bars with rounded data-ends, 2px whiskers for 95% intervals, >= 8px dots,
// recessive grid, tooltips on every mark. Text stays in text inks.
import { categoryAxis, valueAxis } from '../theme.js';
import { isNum } from '../format.js';

const scaleOf = (percent) => (percent ? 100 : 1);
const fmt = (v, percent, d = 2) => (isNum(v) ? (v * scaleOf(percent)).toFixed(d) : '–');

/** Horizontal bars (one series) with 95% CI whiskers. items: [{label, value, low, high, n, extra}] */
export function ciBars({ items, tokens, percent = true, color, name = 'score', max }) {
  const s = scaleOf(percent);
  const labels = items.map((i) => i.label);
  const c = color || tokens.series[0];
  return {
    grid: { left: 8, right: 56, top: 8, bottom: 24, containLabel: true },
    legend: false,
    tooltip: {
      trigger: 'item',
      formatter: (p) => {
        const it = items[p.dataIndex];
        if (!it) return '';
        return `<b>${it.label}</b><br/>${name}: <b>${fmt(it.value, percent)}</b>${isNum(it.low) ? `<br/>95% CI ${fmt(it.low, percent)} – ${fmt(it.high, percent)}` : ''}${it.n ? `<br/>n = ${it.n.toLocaleString()}` : ''}${it.extra ? `<br/>${it.extra}` : ''}`;
      },
    },
    yAxis: categoryAxis(tokens, labels, { inverse: true, axisLabel: { color: tokens.textSecondary, fontSize: 11, width: 220, overflow: 'truncate' } }),
    xAxis: valueAxis(tokens, { max: max ?? (percent ? 100 : undefined), min: 0 }),
    series: [
      {
        type: 'bar', name, barMaxWidth: 14, data: items.map((i) => (isNum(i.value) ? i.value * s : null)),
        itemStyle: { color: c, borderRadius: [0, 4, 4, 0] },
        // value inside the bar's end so it never collides with the CI whisker drawn over the bar's tip
        label: { show: items.length <= 40, position: 'insideLeft', color: '#ffffff', fontSize: 11, fontWeight: 600,
          formatter: (p) => (isNum(p.value) && (!percent || p.value > 8) ? p.value.toFixed(1) : '') },
        emphasis: { itemStyle: { opacity: 0.85 } },
      },
      {
        type: 'custom', name: '95% CI', silent: true, z: 5,
        renderItem: (params, api) => {
          const it = items[params.dataIndex];
          if (!it || !isNum(it.low) || !isNum(it.high)) return null;
          const y = api.coord([0, params.dataIndex])[1];
          const x1 = api.coord([it.low * s, params.dataIndex])[0];
          const x2 = api.coord([it.high * s, params.dataIndex])[0];
          const style = { stroke: tokens.text, lineWidth: 1.5, opacity: 0.7 };
          return { type: 'group', children: [
            { type: 'line', shape: { x1, y1: y, x2, y2: y }, style },
            { type: 'line', shape: { x1, y1: y - 4, x2: x1, y2: y + 4 }, style },
            { type: 'line', shape: { x1: x2, y1: y - 4, x2, y2: y + 4 }, style },
          ] };
        },
        data: items.map((_, i) => i),
      },
    ],
  };
}

/**
 * Dot plot with CI lines, several series offset vertically (compare evaluations).
 * series: [{name, color, points: [{value, low, high, n} | null] aligned with categories}]
 */
function extent(values, pad = 0.06) {
  const v = values.filter(isNum);
  if (!v.length) return {};
  let lo = Math.min(...v);
  let hi = Math.max(...v);
  const span = hi - lo || Math.abs(hi) || 1;
  lo -= span * pad;
  hi += span * pad;
  const nice = (x) => Number(x.toPrecision(3));
  return { min: nice(lo), max: nice(hi) };
}

export function dotCi({ categories, series, tokens, percent = true }) {
  const s = scaleOf(percent);
  const ext = extent(series.flatMap((x) => x.points.flatMap((p) => (p ? [p.value, p.low, p.high] : []))).map((v) => (isNum(v) ? v * s : v)));
  const k = series.length;
  const offset = (j) => (k === 1 ? 0 : ((j - (k - 1) / 2) / k) * 0.7);
  const out = [];
  series.forEach((ser, j) => {
    out.push({
      type: 'custom', name: ser.name, z: 4 + j,
      renderItem: (params, api) => {
        const p = ser.points[params.dataIndex];
        if (!p || !isNum(p.value)) return null;
        const band = api.size([0, 1])[1];
        const y = api.coord([0, params.dataIndex])[1] + offset(j) * band;
        const x = api.coord([p.value * s, 0])[0];
        const children = [];
        if (isNum(p.low) && isNum(p.high)) {
          children.push({ type: 'line', shape: { x1: api.coord([p.low * s, 0])[0], y1: y, x2: api.coord([p.high * s, 0])[0], y2: y },
            style: { stroke: ser.color, lineWidth: 2, opacity: 0.55 } });
        }
        children.push({ type: 'circle', shape: { cx: x, cy: y, r: 4.5 }, style: { fill: ser.color, stroke: tokens.surface, lineWidth: 2 } });
        return { type: 'group', children };
      },
      itemStyle: { color: ser.color },
      encode: { x: 1, y: 0 },
      data: categories.map((c, i) => [i, ser.points[i]?.value != null ? ser.points[i].value * s : null]),
      tooltip: {
        formatter: (prm) => {
          const p = ser.points[prm.dataIndex];
          return p ? `<b>${categories[prm.dataIndex]}</b><br/>${ser.name}: <b>${fmt(p.value, percent)}</b>${isNum(p.low) ? `<br/>95% CI ${fmt(p.low, percent)} – ${fmt(p.high, percent)}` : ''}${p.n ? `<br/>n = ${p.n.toLocaleString()}` : ''}` : '';
        },
      },
    });
  });
  return {
    grid: { left: 8, right: 24, top: 32, bottom: 24, containLabel: true },
    legend: { data: series.map((x) => ({ name: x.name, itemStyle: { color: x.color } })) },
    tooltip: { trigger: 'item' },
    yAxis: categoryAxis(tokens, categories, { inverse: true, axisLabel: { color: tokens.textSecondary, fontSize: 11, width: 200, overflow: 'truncate' },
      splitLine: { show: true, lineStyle: { color: tokens.grid } } }),
    xAxis: valueAxis(tokens, { scale: true, ...ext }),
    series: out,
  };
}

/** Forest plot of differences (other − baseline) with CI, colored by significance and direction. */
export function forest({ rows, tokens, percent = true }) {
  const s = scaleOf(percent);
  const cats = rows.map((r) => r.label);
  const ext = extent([0, ...rows.flatMap((r) => [r.diff, r.low, r.high])].map((v) => (isNum(v) ? v * s : v)));
  const colorOf = (r) => (r.direction === 'better' ? tokens.status.good : r.direction === 'worse' ? tokens.status.critical : tokens.muted);
  return {
    grid: { left: 8, right: 24, top: 8, bottom: 24, containLabel: true },
    legend: false,
    tooltip: {
      trigger: 'item',
      formatter: (p) => {
        const r = rows[p.dataIndex];
        if (!r) return '';
        return `<b>${r.label}</b><br/>difference: <b>${fmt(r.diff, percent)}</b>${isNum(r.low) ? `<br/>95% CI ${fmt(r.low, percent)} – ${fmt(r.high, percent)}` : ''}<br/>p = ${isNum(r.p) ? r.p.toPrecision(2) : '–'} (${r.method || ''})<br/>${r.directionLabel}`;
      },
    },
    yAxis: categoryAxis(tokens, cats, { inverse: true, axisLabel: { color: tokens.textSecondary, fontSize: 11, width: 200, overflow: 'truncate' } }),
    xAxis: valueAxis(tokens, { scale: true, ...ext }),
    series: [{
      type: 'custom', z: 4,
      renderItem: (params, api) => {
        const r = rows[params.dataIndex];
        if (!r || !isNum(r.diff)) return null;
        const y = api.coord([0, params.dataIndex])[1];
        const zero = api.coord([0, 0])[0];
        const c = colorOf(r);
        const children = [{ type: 'line', shape: { x1: zero, y1: y - 9, x2: zero, y2: y + 9 }, style: { stroke: tokens.axis, lineWidth: 1 } }];
        if (isNum(r.low)) children.push({ type: 'line', shape: { x1: api.coord([r.low * s, 0])[0], y1: y, x2: api.coord([r.high * s, 0])[0], y2: y }, style: { stroke: c, lineWidth: 2 } });
        children.push({ type: 'rect', shape: { x: api.coord([r.diff * s, 0])[0] - 4.5, y: y - 4.5, width: 9, height: 9, r: 2 }, style: { fill: c, stroke: tokens.surface, lineWidth: 2 } });
        return { type: 'group', children };
      },
      encode: { x: 1, y: 0 },
      data: rows.map((r, i) => [i, isNum(r.diff) ? r.diff * s : null, isNum(r.low) ? r.low * s : null, isNum(r.high) ? r.high * s : null]),
    }],
  };
}

export const chartHeight = (n, per = 24, min = 160, extra = 60) => Math.max(min, n * per + extra);
