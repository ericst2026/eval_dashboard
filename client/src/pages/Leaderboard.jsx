import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Card, Col, Empty, Radio, Row, Select, Space, Switch, Table, Tag, Tooltip, Typography } from 'antd';
import { Chart, ColumnPager, PageTitle, useApi, useColumnPager } from '../components/common.jsx';
import { categoryAxis, seqCell, useThemeMode, valueAxis } from '../theme.js';
import { fmtCi, fmtDate, fmtMetric, isNum } from '../format.js';
import { useI18n } from '../i18n.jsx';

export default function Leaderboard() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const { tokens, mode } = useThemeMode();
  const suite = params.get('suite') || '';
  const entry = params.get('entry') || '';
  const [models, setModels] = useState([]);
  const [includeIncomplete, setIncludeIncomplete] = useState(false);
  const [pick, setPick] = useState('latest');
  const suites = useApi('/suites');
  const allModels = useApi('/models');
  const { data, loading } = useApi('/analysis/leaderboard', {
    suite, models, includeIncomplete: includeIncomplete ? 'true' : undefined, pick, level: entry ? 'task' : 'entry', entry: entry || undefined,
  });
  const set = (k, v) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n); };

  // Vertical layout: one ROW per benchmark, one COLUMN per model (models ordered by their mean, best first).
  // Three summary rows on top: mean score, average rank, number of benchmarks.
  const modelRows = data?.rows || [];
  const byModel = useMemo(() => new Map(modelRows.map((r) => [r.model, r])), [modelRows]);
  const ranges = useMemo(() => {
    const r = {};
    for (const col of data?.columns || []) {
      const vals = modelRows.map((row) => row.cells[col]?.value).filter(isNum);
      r[col] = { min: Math.min(...vals), max: Math.max(...vals) };
    }
    return r;
  }, [data, modelRows]);

  const pager = useColumnPager(modelRows.length, { reserve: 300, colWidth: 120 });
  const shownModels = modelRows.slice(pager.start, pager.end);
  const SUMMARY = [
    { key: '__mean', label: t('Mean'), help: t('mean of the 0-100 scores the model has in this view') },
    { key: '__rank', label: t('Rank'), help: t('average rank over its benchmarks (1 = best)') },
    { key: '__n', label: t('Benchmarks'), help: t('how many benchmarks the model has in this view') },
  ];
  const tableRows = [
    ...(modelRows.length ? SUMMARY.map((x) => ({ ...x, summary: true })) : []),
    ...(data?.columns || []).map((col) => ({ key: col, col, meta: data.metricOf[col] })),
  ];

  const cell = (row, model) => {
    const m = byModel.get(model);
    if (row.summary) {
      if (row.key === '__mean') return <b className="tabular">{fmtMetric(m.mean, 'acc', 1)}</b>;
      if (row.key === '__rank') return <span className="tabular">{isNum(m.meanRank) ? m.meanRank.toFixed(2) : '–'}</span>;
      return <span className="tabular">{m.nCells}</span>;
    }
    const c = m.cells[row.col];
    if (!c) return <Typography.Text type="secondary">–</Typography.Text>;
    const { min, max } = ranges[row.col];
    let frac = max > min ? (c.value - min) / (max - min) : 0.5;
    if (c.higherIsBetter === false) frac = 1 - frac;
    const color = seqCell(tokens, 0.15 + frac * 0.7, mode);
    return (
      <Tooltip title={<div>{fmtMetric(c.value, c.metric)} {c.ci95_low != null && `[${fmtCi(c.ci95_low, c.ci95_high, c.metric)}]`}<br />{t('rank')} {c.rank} · n={c.n}
        <br />{c.subset} · {fmtDate(c.date)}{c.complete === false ? <><br />{t('incomplete')}</> : null}<br /><span className="mono">{c.jobId}</span></div>}>
        <Link to={`/evaluations/${c.evaluationId}?tab=results`}>
          <span className="heat-cell" style={{ background: color.bg, color: color.fg, fontWeight: c.rank === 1 ? 700 : 400 }}>
            {fmtMetric(c.value, c.metric, 1)}</span>
        </Link>
      </Tooltip>
    );
  };

  const columns = [
    { title: entry ? t('Subtask') : t('Benchmark'), key: 'bench', width: 230, render: (_, row) => (row.summary
      ? <Tooltip title={row.help}><b>{row.label}</b></Tooltip>
      : <Space direction="vertical" size={0}>
        {entry ? <b>{row.col.replace(`${entry}_`, '')}</b> : <a onClick={() => set('entry', row.col)}><b>{row.col.replace(/^evalkit_/, '')}</b></a>}
        <Typography.Text type="secondary" style={{ fontSize: 11 }}>{row.meta?.metric} · {row.meta?.filter}{row.meta?.higherIsBetter === false ? ` · ${t('lower is better')}` : ''}</Typography.Text>
      </Space>) },
    ...shownModels.map((m) => ({
      title: <Link to={`/analysis/history?model=${encodeURIComponent(m.model)}`}>
        <span style={{ display: 'inline-block', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25, fontSize: 12 }}><b>{m.model}</b></span></Link>,
      key: m.model, align: 'right', width: 120,
      render: (_, row) => cell(row, m.model),
    })),
  ];

  const ranked = (data?.rows || []).filter((r) => isNum(r.mean));
  return (
    <>
      <PageTitle title={t('Leaderboard')} sub={entry ? t('Subtasks of {entry}', { entry }) : t('Latest completed result of every model on every benchmark')} />
      <Space wrap style={{ marginBottom: 12 }}>
        <Select allowClear showSearch placeholder={t('all benchmarks (or pick a suite)')} style={{ width: 260 }} value={suite || undefined} disabled={Boolean(entry)}
          onChange={(v) => set('suite', v)} options={(suites.data || []).map((s) => ({ value: s.name, label: `${s.name} (${s.tasks.length})` }))} />
        <Select mode="multiple" allowClear placeholder={t('all models')} style={{ minWidth: 220 }} value={models} onChange={setModels} maxTagCount="responsive"
          options={(allModels.data || []).map((m) => ({ value: m.name }))} />
        <Radio.Group optionType="button" value={pick} onChange={(e) => setPick(e.target.value)} options={[{ value: 'latest', label: t('latest run') }, { value: 'best', label: t('best run') }]} />
        <Space><Switch checked={includeIncomplete} onChange={setIncludeIncomplete} /><Typography.Text>{t('include unfinished / failed runs')}</Typography.Text></Space>
        {entry && <Tag closable color="blue" onClose={() => set('entry', '')}>{t('subtasks of {entry}', { entry })}</Tag>}
      </Space>
      {/* table left, chart right (stacked on narrow screens) */}
      <Row gutter={[16, 16]} align="top">
        <Col xs={24} xl={ranked.length > 1 ? 15 : 24}>
      <div ref={pager.ref}>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}><ColumnPager pager={pager} noun={t('Models')} /></div>
        <Table rowKey="key" loading={loading} dataSource={tableRows} columns={columns} size="small" pagination={false}
          rowClassName={(r) => (r.summary ? 'summary-row' : '')}
          locale={{ emptyText: <Empty description={t('No completed evaluations yet')} /> }} />
      </div>
      <Typography.Paragraph type="secondary" style={{ marginTop: 8, fontSize: 12 }}>
        {t("Rows are benchmarks, columns are models (best mean first). Shading runs light→dark from the row's lowest to its highest score; the best cell of each row is bold. Hover a cell for its 95% interval and run; click a benchmark name for its subtasks.")}{' '}
        {t('Cells can come from different suites, subsets or settings: check the tooltip before drawing conclusions.')}
      </Typography.Paragraph>
        </Col>
      {ranked.length > 1 && (
        <Col xs={24} xl={9} style={{ position: 'sticky', top: 8 }}>
        <Card size="small" title={t('Mean score per model')}>
          <Chart height={Math.max(320, Math.min(520, 160 + ranked.length * 28))} option={{
            grid: { left: 8, right: 16, top: 24, bottom: 8, containLabel: true },
            legend: false,
            tooltip: { trigger: 'item', formatter: (p) => {
              const r = ranked[p.dataIndex];
              return `<b>${r.model}</b><br/>${t('mean score (%)')}: <b>${fmtMetric(r.mean, 'acc', 1)}</b><br/>${t('{n} benchmarks', { n: r.nCells })}`;
            } },
            xAxis: categoryAxis(tokens, ranked.map((r) => r.model), { axisLabel: { color: tokens.textSecondary, fontSize: 11, rotate: ranked.length > 3 ? 35 : 0, interval: 0, width: 140, overflow: 'truncate' } }),
            yAxis: valueAxis(tokens, { name: t('mean score (%)'), nameLocation: 'middle', nameGap: 36, min: 0, max: 100 }),
            series: [{ type: 'bar', barMaxWidth: 36, data: ranked.map((r) => +(r.mean * 100).toFixed(1)),
              itemStyle: { color: tokens.series[0], borderRadius: [4, 4, 0, 0] },
              label: { show: true, position: 'top', color: tokens.textSecondary, fontSize: 11, formatter: (p) => Number(p.value).toFixed(1) } }],
          }} />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('Means over different benchmark sets are not comparable; filter to one suite for a fair ranking.')}</Typography.Text>
        </Card>
        </Col>
      )}
      </Row>
    </>
  );
}
