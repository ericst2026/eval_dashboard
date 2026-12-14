import { useMemo } from 'react';
import { Card, Col, Empty, Row, Statistic, Table } from 'antd';
import { Chart, FitTable } from '../../components/common.jsx';
import { chartHeight } from '../../components/charts.js';
import { categoryAxis, useTokens, valueAxis } from '../../theme.js';
import { fmtDuration, fmtInt, isNum } from '../../format.js';
import { useI18n } from '../../i18n.jsx';

export default function PerformanceTab({ tasks }) {
  const { t } = useI18n();
  const tokens = useTokens();
  const rows = useMemo(() => [...tasks].sort((a, b) => (b.durationS || 0) - (a.durationS || 0)), [tasks]);
  const total = tasks.reduce((s, t) => s + (t.durationS || 0), 0);
  const docs = tasks.reduce((s, t) => s + (t.stats?.n_samples || 0), 0);
  const outTok = tasks.reduce((s, t) => s + (t.stats?.output_tokens_total || 0), 0);
  const errs = tasks.reduce((s, t) => s + (t.stats?.n_request_errors || 0), 0);
  const unfinished = tasks.reduce((s, t) => s + (t.stats?.n_thinking_unfinished || 0), 0);
  if (!tasks.length) return <Empty description={t('No finished datasets yet')} />;
  const top = rows.slice(0, 30);
  const option = {
    grid: { left: 8, right: 48, top: 8, bottom: 24, containLabel: true },
    legend: false,
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps) => `${ps[0].name}<br/>${fmtDuration(ps[0].value)}` },
    yAxis: categoryAxis(tokens, top.map((t) => t.task), { inverse: true, axisLabel: { color: tokens.textSecondary, fontSize: 11, width: 220, overflow: 'truncate' } }),
    xAxis: valueAxis(tokens, { name: t('seconds') }),
    series: [{ type: 'bar', data: top.map((t) => t.durationS || 0), barMaxWidth: 14, itemStyle: { color: tokens.series[0], borderRadius: [0, 4, 4, 0] } }],
  };
  return (
    <Row gutter={[16, 16]}>
      <Col xs={12} md={6}><Card size="small"><Statistic title={t('Wall time (datasets)')} value={fmtDuration(total)} /></Card></Col>
      <Col xs={12} md={6}><Card size="small"><Statistic title={t('Documents / minute')} value={total ? ((docs / total) * 60).toFixed(1) : '–'} /></Card></Col>
      <Col xs={12} md={6}><Card size="small"><Statistic title={t('Generated tokens')} value={outTok ? fmtInt(outTok) : '–'} suffix={outTok && total ? ` (${Math.round(outTok / total)}/s)` : ''} /></Card></Col>
      <Col xs={12} md={6}><Card size="small"><Statistic title={t('Request errors · unfinished thinking')} value={`${errs} · ${unfinished}`} /></Card></Col>
      <Col xs={24}><Card size="small" title={rows.length > 30 ? t('Time per dataset (30 slowest)') : t('Time per dataset')}><Chart height={chartHeight(top.length, 20)} option={option} /></Card></Col>
      <Col xs={24}>
        <FitTable rowHeight={40} size="small" rowKey="task" dataSource={rows} pagination={{ hideOnSinglePage: true }} columns={[
          { title: t('Dataset'), dataIndex: 'task' },
          { title: t('Duration'), dataIndex: 'durationS', align: 'right', render: fmtDuration, sorter: (a, b) => (a.durationS || 0) - (b.durationS || 0) },
          { title: t('Docs'), align: 'right', render: (_, t) => fmtInt(t.stats?.n_samples) },
          { title: t('Latency p50'), align: 'right', render: (_, t) => (isNum(t.stats?.latency_p50) ? `${t.stats.latency_p50.toFixed(2)} s` : '–') },
          { title: t('Latency p95'), align: 'right', responsive: ['lg'], render: (_, t) => (isNum(t.stats?.latency_p95) ? `${t.stats.latency_p95.toFixed(2)} s` : '–') },
          { title: t('Prompt tok. (avg)'), align: 'right', responsive: ['xl'], render: (_, t) => (isNum(t.stats?.prompt_tokens_mean) ? Math.round(t.stats.prompt_tokens_mean) : '–') },
          { title: t('Output tok. (avg)'), align: 'right', responsive: ['xl'], render: (_, t) => (isNum(t.stats?.output_tokens_mean) ? Math.round(t.stats.output_tokens_mean) : '–') },
          { title: t('Errors'), align: 'right', render: (_, t) => t.stats?.n_request_errors ?? '–' },
          { title: t('Scoring'), dataIndex: 'scoring', responsive: ['xxl'] },
        ]} />
      </Col>
    </Row>
  );
}
