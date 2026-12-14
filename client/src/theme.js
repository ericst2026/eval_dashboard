// Chart tokens: the dataviz reference palette (validated light + dark steps), used unchanged.
// Categorical hues are assigned by entity in fixed order; never by rank.
import { createContext, useContext } from 'react';

export const PALETTE = {
  light: {
    surface: '#ffffff',
    page: '#f9f9f9',
    text: '#191919',
    textSecondary: '#666666',
    grid: '#e7e7e7',
    axis: '#c2c2c2',
    series: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
    // sequential blue, light -> dark (100..700)
    seq: ['#cce3fd', '#b6d5f8', '#9dc8f7', '#84b9f3', '#6aabf1', '#519ced', '#338ced', '#257de0', '#2370cd', '#1b64be', '#1757ac', '#0f4a96', '#0e3d7e'],
    diverging: { neg: '#ec4647', mid: '#efefef', pos: '#257de0' },
    status: { good: '#0aac23', warning: '#fbb315', serious: '#f18a59', critical: '#dc3c3d' },
    goodText: '#006c10',
    muted: '#c2c2c2',
  },
  dark: {
    surface: '#191919',
    page: '#0b0b0b',
    text: '#efefef',
    textSecondary: '#9c9c9c',
    grid: '#303030',
    axis: '#474747',
    series: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
    seq: ['#0e3d7e', '#0f4a96', '#1757ac', '#1b64be', '#2370cd', '#257de0', '#338ced', '#519ced', '#6aabf1', '#84b9f3', '#9dc8f7', '#b6d5f8', '#cce3fd'],
    diverging: { neg: '#eb6263', mid: '#383838', pos: '#338ced' },
    status: { good: '#0aac23', warning: '#fbb315', serious: '#f18a59', critical: '#dc3c3d' },
    goodText: '#53c556',
    muted: '#474747',
  },
};

export const ThemeContext = createContext({ mode: 'light', tokens: PALETTE.light, setMode: () => {} });
export const useTokens = () => useContext(ThemeContext).tokens;
export const useThemeMode = () => useContext(ThemeContext);

/** Color for an entity, stable by its position in a fixed list (not by rank in the current view). */
export function seriesColor(tokens, index) {
  return tokens.series[index % tokens.series.length];
}

/** Background for a heatmap cell from a 0..1 position on the sequential ramp, plus a readable ink. */
export function seqCell(tokens, t, mode) {
  if (t === null || t === undefined || Number.isNaN(t)) return null;
  const steps = tokens.seq;
  const i = Math.max(0, Math.min(steps.length - 1, Math.round(t * (steps.length - 1))));
  const bg = steps[i];
  const dark = mode === 'dark' ? i < 7 : i >= 6;
  return { bg, fg: dark ? '#ffffff' : '#0b0b0b' };
}

/** Common echarts option parts: recessive grid/axes, text in text inks, tooltip styling. */
export function baseOption(tokens) {
  return {
    backgroundColor: 'transparent',
    textStyle: { color: tokens.text, fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' },
    tooltip: {
      backgroundColor: tokens.surface,
      borderColor: tokens.axis,
      textStyle: { color: tokens.text, fontSize: 12 },
      extraCssText: 'box-shadow: 0 4px 16px rgba(0,0,0,.12); border-radius: 8px;',
    },
    legend: { textStyle: { color: tokens.textSecondary }, icon: 'roundRect', itemWidth: 12, itemHeight: 8, top: 0 },
  };
}

export function valueAxis(tokens, extra = {}) {
  return {
    type: 'value',
    axisLine: { show: false },
    axisTick: { show: false },
    splitLine: { lineStyle: { color: tokens.grid, type: 'solid', width: 1 } },
    axisLabel: { color: tokens.textSecondary, fontSize: 11 },
    nameTextStyle: { color: tokens.textSecondary, fontSize: 11 },
    ...extra,
  };
}

export function categoryAxis(tokens, data, extra = {}) {
  return {
    type: 'category',
    data,
    axisLine: { lineStyle: { color: tokens.axis } },
    axisTick: { show: false },
    axisLabel: { color: tokens.textSecondary, fontSize: 11 },
    ...extra,
  };
}
