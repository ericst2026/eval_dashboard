import { Link } from 'react-router-dom';
import { Card, Empty, Table, Tag, Tooltip, Typography } from 'antd';
import { fmtDate, isNum } from '../format.js';
import { tk, useI18n } from '../i18n.jsx';
import { useThemeMode } from '../theme.js';
import { Chart, FitTable, useApi } from './common.jsx';

const STATE = {
  improving: { color: 'success', text: tk('improving') },
  regressed: { color: 'error', text: tk('regression') },
  declining: { color: 'warning', text: tk('declining') },
  plateau: { color: 'gold', text: tk('plateau') },
  flat: { color: 'default', text: tk('flat') },
  single: { color: 'default', text: tk('1 checkpoint') },
};
const STATE_HELP = {
  improving: tk('The latest checkpoint is above the first one (mean of the core benchmarks).'),
  regressed: tk('Some benchmarks dropped significantly at the latest checkpoint.'),
  declining: tk('The latest checkpoint is below the first one.'),
  plateau: tk('The mean has moved less than 1 point over the last 3 checkpoints.'),
  flat: tk('No clear change between the first and the latest checkpoint.'),
  single: tk('Only one completed evaluation so far.'),
};

const f1 = (v) => (isNum(v) ? v.toFixed(1) : '–');

function Sparkline({ values }) {
  const { tokens } = useThemeMode();
  if (!values || values.length < 2) return <Typography.Text type="secondary">–</Typography.Text>;
  return (
    <Chart height={34} style={{ width: 120 }} option={{
      grid: { left: 2, right: 2, top: 4, bottom: 4 }, legend: false, tooltip: { show: false }, animation: false,
      xAxis: { type: 'category', show: false, data: values.map((_, i) => i) },
      yAxis: { type: 'value', show: false, scale: true },
      series: [{ type: 'line', data: values, symbol: 'circle', symbolSize: 4, lineStyle: { width: 2, color: tokens.series[0] }, itemStyle: { color: tokens.series[0] } }],
    }} />
  );
}

/** Training overview: every model's first → latest checkpoint, trend and state (GET /analysis/progress/overview). */
export default function ProgressOverview({ title, limit, compact = false }) {
  const { t } = useI18n();
  const { data, loading } = useApi('/analysis/progress/overview');
  const rows = (data || []).slice(0, limit || undefined);
  const columns = [
    { title: t('Model'), dataIndex: 'model', render: (m, r) => (
      <div>
        <Link to={`/analysis/progress?model=${encodeURIComponent(m)}${r.suite ? `&suite=${encodeURIComponent(r.suite)}` : ''}`}><b>{m}</b></Link>
        <div><Typography.Text type="secondary" style={{ fontSize: 12 }}>{r.suite}{r.suites > 1 ? ` (+${r.suites - 1})` : ''} · {t('{n} evaluations', { n: r.nEvaluations })}</Typography.Text></div>
      </div>) },
    { title: t('Trend'), dataIndex: 'trend', width: 136, responsive: compact ? ['xxl'] : ['md'], render: (v) => <Sparkline values={v} /> },
    ...(compact ? [] : [{ title: t('First'), width: 90, align: 'right', responsive: ['lg'], render: (_, r) => <Tooltip title={r.first.label}>{f1(r.first.mean)}</Tooltip> }]),
    { title: t('Latest'), width: 110, align: 'right', render: (_, r) => (
      <Tooltip title={`${r.latest.label} · ${fmtDate(r.latest.date)}`}><b className="tabular">{f1(r.latest.mean)}</b></Tooltip>) },
    { title: t('Change'), dataIndex: 'delta', width: 90, align: 'right', render: (d) => (isNum(d)
      ? <Typography.Text type={d > 0.5 ? 'success' : d < -0.5 ? 'danger' : 'secondary'}>{d >= 0 ? '+' : ''}{f1(d)}</Typography.Text> : '–') },
    ...(compact ? [] : [{ title: t('Best'), width: 150, responsive: ['xl'], render: (_, r) => (
      <span>{f1(r.best.mean)} <Typography.Text type="secondary" style={{ fontSize: 12 }}>{r.bestIsLatest ? t('(latest)') : r.best.label}</Typography.Text></span>) }]),
    { title: t('State'), dataIndex: 'state', width: 120, render: (s) => (
      <Tooltip title={t(STATE_HELP[s] || '')}><Tag color={STATE[s]?.color} style={{ marginInlineEnd: 0 }}>{t(STATE[s]?.text || s)}</Tag></Tooltip>) },
  ];
  return (
    <Card size="small" title={title || t('Training overview')}
      extra={<Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('mean of the core benchmarks of each model\'s main suite')}</Typography.Text>}>
      {!loading && !rows.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('No completed evaluations yet')} />
        : <FitTable rowHeight={52} size="small" rowKey="model" loading={loading} dataSource={rows} columns={columns} pagination={{ hideOnSinglePage: true }} />}
    </Card>
  );
}
