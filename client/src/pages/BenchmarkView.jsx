import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Card, Col, Empty, Row, Segmented, Select, Space, Statistic, Table, Tooltip, Typography } from 'antd';
import { AiPanel, InsightList } from '../components/analysisPanels.jsx';
import { Chart, PageTitle, useApi } from '../components/common.jsx';
import { fmtDate, isNum } from '../format.js';
import { useI18n } from '../i18n.jsx';
import { categoryAxis, useThemeMode, valueAxis } from '../theme.js';
import { cpLabel } from './ModelProgress.jsx';

const f1 = (v) => (isNum(v) ? v.toFixed(1) : '–');

export default function BenchmarkView() {
  const { t } = useI18n();
  const { tokens } = useThemeMode();
  const [params, setParams] = useSearchParams();
  const entry = params.get('entry') || '';
  const list = useApi('/analysis/benchmarks');
  useEffect(() => { if (!entry && list.data?.length) setParams({ entry: list.data[0].entry }, { replace: true }); }, [list.data]); // eslint-disable-line
  const { data, loading } = useApi(entry ? '/analysis/benchmark' : null, { entry });
  const [xMode, setXMode] = useState('date');
  const [picked, setPicked] = useState(null);
  useEffect(() => setPicked(null), [entry]);

  const models = data?.models || [];
  // colour follows the model: fixed order by name, independent of the ranking shown
  const byName = useMemo(() => [...models.map((m) => m.model)].sort(), [data]); // eslint-disable-line
  const shown = picked || models.slice(0, 8).map((m) => m.model);
  const color = (name) => tokens.series[byName.indexOf(name) % tokens.series.length];
  const maxN = Math.max(0, ...models.map((m) => m.n));

  const option = {
    grid: { left: 24, right: 24, top: 40, bottom: 44, containLabel: true },
    legend: { data: shown, type: 'scroll' },
    tooltip: { trigger: xMode === 'date' ? 'item' : 'axis', formatter: xMode === 'date' ? (p) => {
      const pt = p.data.pt;
      return `<b>${p.seriesName}</b><br/>${cpLabel(pt) || pt.name}<br/>${fmtDate(pt.date)}<br/>${t('score')}: <b>${f1(pt.value)}</b>${isNum(pt.stderr) ? ` ±${f1(1.96 * pt.stderr)}` : ''}`;
    } : undefined, valueFormatter: (v) => f1(v) },
    xAxis: xMode === 'date'
      ? valueAxis(tokens, { type: 'time', name: t('date'), nameLocation: 'middle', nameGap: 30 })
      : categoryAxis(tokens, Array.from({ length: maxN }, (_, i) => `#${i + 1}`), { name: t("each model's n-th evaluation"), nameLocation: 'middle', nameGap: 30 }),
    yAxis: valueAxis(tokens, { name: `${entry} (${data?.metric || ''})`, nameLocation: 'middle', nameGap: 34, scale: true }),
    series: models.filter((m) => shown.includes(m.model)).map((m) => ({
      name: m.model, type: 'line', symbol: 'circle', symbolSize: 9, lineStyle: { width: 2 }, itemStyle: { color: color(m.model) },
      data: xMode === 'date' ? m.points.map((p) => ({ value: [new Date(p.date).getTime(), p.value], pt: p })) : m.points.map((p) => p.value),
    })),
  };
  const lead = models[0];

  return (
    <>
      <PageTitle title={t('Benchmark view')} sub={t('One benchmark across all models and their evaluations')} />
      <Space wrap style={{ marginBottom: 12 }}>
        <Select showSearch style={{ minWidth: 300 }} value={entry || undefined} placeholder={t('benchmark')} loading={list.loading}
          onChange={(v) => setParams({ entry: v })}
          options={(list.data || []).map((b) => ({ value: b.entry, label: `${b.entry} · ${t('{m} models, {n} evaluations', { m: b.models, n: b.evaluations })}` }))} />
        <Segmented value={xMode} onChange={setXMode} options={[{ value: 'date', label: t('date') }, { value: 'order', label: t('order') }]} />
      </Space>
      {!entry ? <Empty description={t('No completed evaluations yet')} /> : loading && !data ? <Card loading /> : !models.length ? <Empty /> : (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Row gutter={[16, 16]}>
            <Col xs={12} lg={6}><Card size="small"><Statistic title={t('Models')} value={models.length} /></Card></Col>
            <Col xs={12} lg={6}><Card size="small"><Statistic title={t('Evaluations')} value={models.reduce((s, m) => s + m.n, 0)} /></Card></Col>
            <Col xs={12} lg={6}><Card size="small"><Statistic title={t('Leader (latest)')} value={f1(lead?.latest.value)}
              suffix={<Typography.Text type="secondary" style={{ fontSize: 13 }}>{lead?.model}</Typography.Text>} /></Card></Col>
            <Col xs={12} lg={6}><Card size="small"><Statistic title={t('Metric')} value={data.metric || '–'}
              suffix={data.higherIsBetter ? null : <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('lower is better')}</Typography.Text>} /></Card></Col>
          </Row>
          <Card size="small" title={t('Scores over time')} extra={<Select mode="multiple" maxCount={8} size="small" style={{ minWidth: 260, maxWidth: 520 }} value={shown}
            onChange={setPicked} maxTagCount="responsive" placeholder={t('models (up to 8)')} options={models.map((m) => ({ value: m.model, label: m.model }))} />}>
            <Chart option={option} height={380} />
          </Card>
          <Row gutter={[16, 16]}>
            <Col xs={24} xl={14}>
              <Card size="small" title={t('Models on this benchmark')}>
                <Table size="small" rowKey="model" pagination={false} dataSource={models} columns={[
                  { title: t('Model'), dataIndex: 'model', render: (m) => <Space size={6}><span className="swatch" style={{ background: color(m) }} />
                    <Link to={`/analysis/progress?model=${encodeURIComponent(m)}`}><b>{m}</b></Link></Space> },
                  { title: t('Evaluations'), dataIndex: 'n', align: 'right', width: 100 },
                  { title: t('First'), align: 'right', width: 80, render: (_, m) => f1(m.first.value) },
                  { title: t('Best'), align: 'right', width: 80, render: (_, m) => <Tooltip title={cpLabel(m.best) || m.best.name}>{f1(m.best.value)}</Tooltip> },
                  { title: t('Latest'), align: 'right', width: 80, render: (_, m) => <b className="tabular">{f1(m.latest.value)}</b> },
                  { title: t('Change'), align: 'right', width: 90, render: (_, m) => (isNum(m.change)
                    ? <Typography.Text type={(data.higherIsBetter ? m.change > 0 : m.change < 0) ? 'success' : m.change === 0 ? 'secondary' : 'danger'}>{m.change >= 0 ? '+' : ''}{f1(m.change)}</Typography.Text> : '–') },
                ]} />
              </Card>
            </Col>
            <Col xs={24} xl={10}><InsightList insights={data.insights} /></Col>
          </Row>
          <AiPanel scope="benchmark" keyName={entry} />
        </Space>
      )}
    </>
  );
}
