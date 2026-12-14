import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, AutoComplete, Card, Empty, InputNumber, Select, Space, Table, Tag, Typography } from 'antd';
import { WarningFilled } from '@ant-design/icons';
import { Chart, FitTable, PageTitle, useApi } from '../components/common.jsx';
import { seriesColor, useTokens, valueAxis } from '../theme.js';
import { fmtDate, fmtMetric, fmtP, isProportion } from '../format.js';
import { useI18n } from '../i18n.jsx';

const MAX_LINES = 8;

export default function History() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const tokens = useTokens();
  const model = params.get('model') || '';
  const suite = params.get('suite') || '';
  const [minDrop, setMinDrop] = useState(1);
  const [shown, setShown] = useState([]);
  // palette slot per shown line: kept while the line stays shown, so filtering never repaints the others
  const [slots, setSlots] = useState({});
  useEffect(() => {
    setSlots((prev) => {
      const next = {};
      for (const k of shown) if (prev[k] !== undefined) next[k] = prev[k];
      const used = new Set(Object.values(next));
      for (const k of shown) {
        if (next[k] !== undefined) continue;
        let i = 0;
        while (used.has(i)) i += 1;
        next[k] = i;
        used.add(i);
      }
      return next;
    });
  }, [shown]);
  const models = useApi('/models');
  const suites = useApi('/suites');
  const { data, loading } = useApi(model ? '/analysis/history' : null, { model, suite: suite || undefined, minDrop });
  const set = (k, v) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n); };

  // one line per benchmark; stable colors by the benchmark's position in the sorted list
  const keys = useMemo(() => (data?.series || []).map((s) => `${s.model} · ${s.entry}`).sort(), [data]);
  useEffect(() => {
    const multi = (data?.series || []).filter((s) => s.points.length > 1).map((s) => `${s.model} · ${s.entry}`).sort();
    setShown((multi.length ? multi : keys).slice(0, MAX_LINES));
  }, [data, keys]);

  const series = (data?.series || []).filter((s) => shown.includes(`${s.model} · ${s.entry}`) && isProportion(s.metric));
  const option = {
    grid: { left: 44, right: 16, top: 64, bottom: 32 },
    legend: { type: 'scroll', top: 0, data: series.map((s) => `${s.model} · ${s.entry}`) },
    tooltip: { trigger: 'item', formatter: (p) => {
      const pt = p.data.pt;
      return `<b>${p.seriesName}</b><br/>${fmtDate(pt.date)}<br/>${fmtMetric(pt.value, 'acc')}${pt.ci95_low != null ? ` [${fmtMetric(pt.ci95_low, 'acc', 1)} – ${fmtMetric(pt.ci95_high, 'acc', 1)}]` : ''}<br/>${pt.suite} · ${pt.subset}<br/><span style="font-family:monospace">${pt.jobId || ''}</span>`;
    } },
    xAxis: { type: 'time', axisLine: { lineStyle: { color: tokens.axis } }, axisLabel: { color: tokens.textSecondary, fontSize: 11 }, splitLine: { show: false } },
    yAxis: valueAxis(tokens, { name: t('score (%)'), scale: true, nameLocation: 'end', nameGap: 12, nameTextStyle: { align: 'left', color: tokens.textSecondary } }),
    series: series.map((s) => {
      const color = seriesColor(tokens, slots[`${s.model} · ${s.entry}`] ?? 0);
      return {
        name: `${s.model} · ${s.entry}`, type: 'line', showSymbol: true, symbol: 'circle', symbolSize: 8, lineStyle: { width: 2, color }, itemStyle: { color, borderColor: tokens.surface, borderWidth: 2 },
        data: s.points.map((pt) => ({ value: [pt.date, pt.value * 100], pt })),
        endLabel: { show: series.length <= 4, formatter: () => s.entry, color: tokens.textSecondary, fontSize: 11 },
      };
    }),
  };

  return (
    <>
      <PageTitle title={t('Trends & regressions')} sub={t('One model (or a family via glob, e.g. qwen3*) over time: completed benchmarks of every run')} />
      <Space wrap style={{ marginBottom: 12 }}>
        <AutoComplete style={{ width: 260 }} value={model} placeholder={t('model name or glob')} allowClear onChange={(v) => set('model', v)}
          options={(models.data || []).map((m) => ({ value: m.name }))} filterOption={(i, o) => o.value.includes(i)} />
        <Select allowClear placeholder={t('any suite')} style={{ width: 220 }} value={suite || undefined} onChange={(v) => set('suite', v)} options={(suites.data || []).map((s) => ({ value: s.name }))} />
        <Space><Typography.Text>{t('alert on drops ≥')}</Typography.Text><InputNumber min={0} step={0.5} value={minDrop} onChange={(v) => setMinDrop(v ?? 0)} addonAfter={t('points')} style={{ width: 140 }} /></Space>
      </Space>
      {!model && <Empty description={t('Pick a model')} />}
      {data && (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          {data.alerts.filter((a) => a.significant).length > 0 && (
            <Alert type="warning" showIcon icon={<WarningFilled />} message={t('{n} significant regression(s)', { n: data.alerts.filter((a) => a.significant).length })}
              description={t('A benchmark dropped by at least the threshold between two consecutive runs, and the drop is outside the combined 95% interval.')} />
          )}
          <Card size="small" title={t('{runs} completed runs · {n} benchmarks', { runs: data.evaluations.length, n: data.series.length })} loading={loading}
            extra={<Select mode="multiple" size="small" style={{ minWidth: 320, maxWidth: 640 }} value={shown} maxCount={MAX_LINES} maxTagCount="responsive"
              onChange={setShown} options={keys.map((k) => ({ value: k }))} placeholder={t('up to {n} benchmarks', { n: MAX_LINES })} />}>
            {series.length ? <Chart option={option} height={380} /> : <Empty description={t('No completed benchmark results for this model')} image={Empty.PRESENTED_IMAGE_SIMPLE} />}
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('Runs with different subsets or suites are on the same line when the benchmark is the same; hover a point for its settings.')}</Typography.Text>
          </Card>
          <Card size="small" title={t('Drops between consecutive runs')}>
            <FitTable rowHeight={56} size="small" rowKey={(a) => `${a.model}${a.entry}${a.to.evaluationId}`} dataSource={data.alerts} pagination={{ hideOnSinglePage: true }} columns={[
              { title: t('Benchmark'), render: (_, a) => <Space direction="vertical" size={0}><b>{a.entry}</b><Typography.Text type="secondary" style={{ fontSize: 12 }}>{a.model} · {a.metric}</Typography.Text></Space> },
              { title: t('From'), render: (_, a) => <Link to={`/evaluations/${a.from.evaluationId}?tab=results`}>{fmtMetric(a.from.value, a.metric)} <Typography.Text type="secondary">({fmtDate(a.from.date)}, {a.from.subset})</Typography.Text></Link> },
              { title: t('To'), render: (_, a) => <Link to={`/evaluations/${a.to.evaluationId}?tab=results`}>{fmtMetric(a.to.value, a.metric)} <Typography.Text type="secondary">({fmtDate(a.to.date)}, {a.to.subset})</Typography.Text></Link> },
              { title: t('Drop'), align: 'right', dataIndex: 'drop', render: (d) => <b className="tabular">−{d.toFixed(2)}</b> },
              { title: 'p', align: 'right', dataIndex: 'p_value', render: fmtP },
              { title: '', render: (_, a) => (a.significant ? <Tag color="error" icon={<WarningFilled />}>{t('significant')}</Tag> : <Tag>{t('within noise')}</Tag>) },
              { title: '', render: (_, a) => <Link to={`/analysis/compare?ids=${a.from.evaluationId},${a.to.evaluationId}&entry=${encodeURIComponent(a.entry)}`}>{t('compare')}</Link> },
            ]} />
          </Card>
        </Space>
      )}
    </>
  );
}
