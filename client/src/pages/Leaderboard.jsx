import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Card, Col, Empty, Input, Radio, Row, Segmented, Select, Space, Switch, Table, Tag, Tooltip, Typography } from 'antd';
import { Chart, PageTitle, useApi } from '../components/common.jsx';
import { categoryAxis, seqCell, useThemeMode, valueAxis } from '../theme.js';
import { fmtCi, fmtDate, fmtMetric, isNum } from '../format.js';
import { useI18n } from '../i18n.jsx';

/** Height left for the table body: the header and the summary rows stay visible while the rows scroll. */
function useBodyHeight(offset = 330) {
  const [h, setH] = useState(() => Math.max(360, window.innerHeight - offset));
  useEffect(() => {
    const on = () => setH(Math.max(360, window.innerHeight - offset));
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [offset]);
  return h;
}
const UNGROUPED = '~other';

/**
 * Leaderboard: the latest (or best) completed result of every model on every benchmark.
 * Layouts: benchmarks as rows and models as columns (default; good for many benchmarks), or models as rows
 * (good for many models: sort by any benchmark). The header, the benchmark / model column and the summary
 * (mean, average rank, number of benchmarks) stay in place while the table scrolls both ways; benchmarks
 * can be grouped by domain (references/standards) and filtered by name; "top N" keeps the best models.
 */
export default function Leaderboard() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const { tokens, mode } = useThemeMode();
  const suite = params.get('suite') || '';
  const entry = params.get('entry') || '';
  const [models, setModels] = useState([]);
  const [includeIncomplete, setIncludeIncomplete] = useState(false);
  const [pick, setPick] = useState('latest');
  const [layout, setLayout] = useState(() => localStorage.getItem('evd-lb-layout') || 'benchmarks');
  const [group, setGroup] = useState(() => localStorage.getItem('evd-lb-group') === 'domain');
  const [dense, setDense] = useState(() => localStorage.getItem('evd-lb-dense') === '1');
  const [topN, setTopN] = useState(0);
  const [q, setQ] = useState('');
  const [showChart, setShowChart] = useState(true);
  useEffect(() => { localStorage.setItem('evd-lb-layout', layout); localStorage.setItem('evd-lb-group', group ? 'domain' : ''); localStorage.setItem('evd-lb-dense', dense ? '1' : ''); }, [layout, group, dense]);
  const suites = useApi('/suites');
  const allModels = useApi('/models');
  const standards = useApi('/analysis/standards');
  const { data, loading } = useApi('/analysis/leaderboard', {
    suite, models, includeIncomplete: includeIncomplete ? 'true' : undefined, pick, level: entry ? 'task' : 'entry', entry: entry || undefined,
  });
  const set = (k, v) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n); };
  const bodyHeight = useBodyHeight(280);

  const allRows = data?.rows || []; // models, best mean first
  const modelRows = topN ? allRows.slice(0, topN) : allRows;
  const byModel = useMemo(() => new Map(allRows.map((r) => [r.model, r])), [allRows]);
  const ranges = useMemo(() => {
    const r = {};
    for (const col of data?.columns || []) {
      const vals = allRows.map((row) => row.cells[col]?.value).filter(isNum);
      r[col] = { min: Math.min(...vals), max: Math.max(...vals) };
    }
    return r;
  }, [data, allRows]);
  // benchmark → domain (same mapping as the analysis report)
  const domainOf = useMemo(() => {
    const byAlias = new Map();
    for (const b of standards.data?.benchmarks || []) for (const a of [b.name, ...(b.aliases || [])]) byAlias.set(a, b.domain);
    const names = new Map((standards.data?.domains || []).map((d) => [d.id, d.name]));
    return (col) => {
      const base = entry || col;
      const tries = [base, base.replace(/^evalkit_q35_/, ''), base.replace(/^evalkit_/, ''), base.replace(/^leaderboard_/, '')];
      const id = tries.map((x) => byAlias.get(x)).find(Boolean);
      return id ? { id, name: names.get(id) || id } : { id: UNGROUPED, name: t('Other') };
    };
  }, [standards.data, entry, t]);
  // let long benchmark names wrap after _ or - rather than mid-word
  const breakable = (s) => s.replace(/([_-])/g, '$1\u200b');
  const benchName = (col) => (entry ? col.replace(`${entry}_`, '') : col.replace(/^evalkit_/, ''));
  const cols = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = (data?.columns || []).filter((c) => !needle || c.toLowerCase().includes(needle));
    return group ? [...list].sort((a, b) => domainOf(a).name.localeCompare(domainOf(b).name) || a.localeCompare(b)) : list;
  }, [data, q, group, domainOf]);

  const heat = (c, col) => {
    const { min, max } = ranges[col];
    let frac = max > min ? (c.value - min) / (max - min) : 0.5;
    if (c.higherIsBetter === false) frac = 1 - frac;
    return seqCell(tokens, 0.15 + frac * 0.7, mode);
  };
  const cell = (model, col) => {
    const c = byModel.get(model)?.cells[col];
    if (!c) return <Typography.Text type="secondary">–</Typography.Text>;
    const color = heat(c, col);
    return (
      <Tooltip title={<div><b>{model}</b> · {benchName(col)}<br />{fmtMetric(c.value, c.metric)} {c.ci95_low != null && `[${fmtCi(c.ci95_low, c.ci95_high, c.metric)}]`}<br />{t('rank')} {c.rank} · n={c.n}
        <br />{c.subset} · {fmtDate(c.date)}{c.complete === false ? <><br />{t('incomplete')}</> : null}<br /><span className="mono">{c.jobId}</span></div>}>
        <Link to={`/evaluations/${c.evaluationId}?tab=results`}>
          <span className="heat-cell" style={{ background: color.bg, color: color.fg, fontWeight: c.rank === 1 ? 700 : 400, ...(dense ? { padding: '1px 4px', fontSize: 12 } : {}) }}>
            {fmtMetric(c.value, c.metric, 1)}</span>
        </Link>
      </Tooltip>
    );
  };
  const benchLabel = (col) => {
    const meta = data.metricOf[col];
    return (
      <Space direction="vertical" size={0}>
        {entry ? <b>{benchName(col)}</b> : <a onClick={() => set('entry', col)}><b>{benchName(col)}</b></a>}
        {!dense && <Typography.Text type="secondary" style={{ fontSize: 11 }}>{meta?.metric} · {meta?.filter}{meta?.higherIsBetter === false ? ` · ${t('lower is better')}` : ''}</Typography.Text>}
      </Space>
    );
  };
  const modelLink = (m) => <Link to={`/analysis/history?model=${encodeURIComponent(m)}`}>
    <span style={{ display: 'inline-block', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25, fontSize: 12 }}><b>{m}</b></span></Link>;
  const colW = dense ? 76 : 104;
  const summary = (m) => ({
    mean: <b className="tabular">{fmtMetric(m.mean, 'acc', 1)}</b>,
    rank: <span className="tabular">{isNum(m.meanRank) ? m.meanRank.toFixed(2) : '–'}</span>,
    n: <span className="tabular">{m.nCells}</span>,
  });
  const SUMMARY = [
    { key: 'mean', label: t('Mean'), help: t('mean of the 0-100 scores the model has in this view') },
    { key: 'rank', label: t('Rank'), help: t('average rank over its benchmarks (1 = best)') },
    { key: 'n', label: t('Benchmarks'), help: t('how many benchmarks the model has in this view') },
  ];

  // ---- layout 1: benchmarks as rows, models as columns
  const benchRows = useMemo(() => {
    const out = [];
    let last = null;
    for (const col of cols) {
      const d = domainOf(col);
      if (group && d.id !== last) { out.push({ key: `g:${d.id}`, groupRow: d.name, n: cols.filter((c) => domainOf(c).id === d.id).length }); last = d.id; }
      out.push({ key: col, col });
    }
    return out;
  }, [cols, group, domainOf]);
  const nCols = modelRows.length + 1;
  const benchColumns = [
    { title: entry ? t('Subtask') : t('Benchmark'), key: 'bench', width: dense ? 170 : 220, fixed: 'left',
      onCell: (row) => (row.groupRow ? { colSpan: nCols } : {}),
      render: (_, row) => (row.groupRow ? <Typography.Text strong>{row.groupRow} <Typography.Text type="secondary">({row.n})</Typography.Text></Typography.Text> : benchLabel(row.col)) },
    ...modelRows.map((m) => ({ title: modelLink(m.model), key: m.model, align: 'right', width: colW,
      onCell: (row) => (row.groupRow ? { colSpan: 0 } : {}), render: (_, row) => (row.groupRow ? null : cell(m.model, row.col)) })),
  ];
  const benchSummary = () => (
    <Table.Summary fixed="top">
      {SUMMARY.map((s) => (
        <Table.Summary.Row key={s.key} className="summary-row">
          <Table.Summary.Cell index={0}><Tooltip title={s.help}><b>{s.label}</b></Tooltip></Table.Summary.Cell>
          {modelRows.map((m, i) => <Table.Summary.Cell key={m.model} index={i + 1} align="right">{summary(m)[s.key]}</Table.Summary.Cell>)}
        </Table.Summary.Row>
      ))}
    </Table.Summary>
  );

  // ---- layout 2: models as rows, benchmarks as columns (sortable); by domain: one header group per domain
  const groupCols = (list) => {
    if (!group) return list;
    const out = [];
    for (const c of list) {
      const d = domainOf(c.col);
      const last = out[out.length - 1];
      if (last?.key === `g:${d.id}`) last.children.push(c);
      else out.push({ key: `g:${d.id}`, align: 'center', children: [c],
        title: <Tooltip title={d.name}><span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.name}</span></Tooltip> });
    }
    return out;
  };
  const modelColumns = [
    { title: '#', key: 'pos', width: 48, fixed: 'left', render: (_, r, i) => i + 1 },
    { title: t('Model'), key: 'model', width: dense ? 170 : 220, fixed: 'left', render: (_, r) => modelLink(r.model) },
    ...SUMMARY.map((s) => ({ title: <Tooltip title={s.help}>{s.label}</Tooltip>, key: s.key, width: 80, align: 'right', fixed: 'left',
      sorter: (a, b) => (s.key === 'mean' ? (a.mean ?? -1) - (b.mean ?? -1) : s.key === 'rank' ? (b.meanRank ?? 99) - (a.meanRank ?? 99) : a.nCells - b.nCells),
      render: (_, r) => summary(r)[s.key] })),
    ...groupCols(cols.map((col) => ({ title: <Tooltip title={`${data.metricOf[col]?.metric} · ${data.metricOf[col]?.filter}`}>
      <span style={{ display: 'inline-block', whiteSpace: 'normal', overflowWrap: 'anywhere', lineHeight: 1.2, fontSize: 12 }}>{breakable(benchName(col))}</span></Tooltip>,
    key: col, width: colW, align: 'right',
    sorter: (a, b) => { const x = a.cells[col]?.value; const y = b.cells[col]?.value; const s = data.metricOf[col]?.higherIsBetter === false ? -1 : 1; return s * ((isNum(x) ? x : -Infinity) - (isNum(y) ? y : -Infinity)); },
    render: (_, r) => cell(r.model, col), col }))),
  ];

  const ranked = modelRows.filter((r) => isNum(r.mean));
  const chartHeight = Math.max(160, Math.min(900, 40 + ranked.length * 22));
  return (
    <>
      <PageTitle title={t('Leaderboard')} sub={entry ? t('Subtasks of {entry}', { entry }) : t('Latest completed result of every model on every benchmark')} />
      <Space wrap style={{ marginBottom: 8 }}>
        <Select allowClear showSearch placeholder={t('all benchmarks (or pick a suite)')} style={{ width: 260 }} value={suite || undefined} disabled={Boolean(entry)}
          onChange={(v) => set('suite', v)} options={(suites.data || []).map((s) => ({ value: s.name, label: `${s.name} (${s.tasks.length})` }))} />
        <Select mode="multiple" allowClear placeholder={t('all models')} style={{ minWidth: 220 }} value={models} onChange={setModels} maxTagCount="responsive"
          options={(allModels.data || []).map((m) => ({ value: m.name }))} />
        <Radio.Group optionType="button" value={pick} onChange={(e) => setPick(e.target.value)} options={[{ value: 'latest', label: t('latest run') }, { value: 'best', label: t('best run') }]} />
        <Space><Switch checked={includeIncomplete} onChange={setIncludeIncomplete} /><Typography.Text>{t('include unfinished / failed runs')}</Typography.Text></Space>
        {entry && <Tag closable color="blue" onClose={() => set('entry', '')}>{t('subtasks of {entry}', { entry })}</Tag>}
      </Space>
      <Space wrap style={{ marginBottom: 12 }}>
        <Segmented value={layout} onChange={setLayout} options={[
          { value: 'benchmarks', label: <Tooltip title={t('good for many benchmarks: scroll down through them, models side by side')}>{t('benchmarks as rows')}</Tooltip> },
          { value: 'models', label: <Tooltip title={t('good for many models: scroll down through them; click a benchmark to sort')}>{t('models as rows')}</Tooltip> }]} />
        <Input.Search allowClear size="middle" placeholder={entry ? t('filter subtasks') : t('filter benchmarks')} style={{ width: 200 }}
          onSearch={setQ} onChange={(e) => !e.target.value && setQ('')} />
        <Select value={topN} onChange={setTopN} style={{ width: 150 }} options={[
          { value: 0, label: t('all models ({n})', { n: allRows.length }) }, ...[5, 10, 20, 50].filter((n) => n < allRows.length).map((n) => ({ value: n, label: t('top {n} by mean', { n }) }))]} />
        <Tooltip title={t('group the benchmarks by domain (knowledge, reasoning, math, code, ...)')}>
          <Space size={4}><Switch size="small" checked={group} onChange={setGroup} /><Typography.Text>{t('by domain')}</Typography.Text></Space></Tooltip>
        <Space size={4}><Switch size="small" checked={dense} onChange={setDense} /><Typography.Text>{t('compact')}</Typography.Text></Space>
        <Space size={4}><Switch size="small" checked={showChart} onChange={setShowChart} /><Typography.Text>{t('chart')}</Typography.Text></Space>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('{m} models × {b} benchmarks', { m: modelRows.length, b: cols.length })}</Typography.Text>
      </Space>
      {/* chart left, table right (wide screens); stacked on narrow ones */}
      <Row gutter={12} wrap>
        {showChart && ranked.length > 1 && <Col xs={24} lg={8} xxl={6}>
        <Card size="small" style={{ marginBottom: 12 }} title={t('Mean score per model')}
          extra={<Tooltip title={t('Means over different benchmark sets are not comparable; filter to one suite for a fair ranking.')}><Typography.Text type="secondary" style={{ fontSize: 12, cursor: 'help' }}>ⓘ</Typography.Text></Tooltip>}>
          <div style={{ maxHeight: bodyHeight + 40, overflowY: 'auto' }}>
            <Chart height={chartHeight} option={{
              grid: { left: 8, right: 48, top: 4, bottom: 4, containLabel: true },
              legend: false,
              tooltip: { trigger: 'item', formatter: (p) => {
                const r = ranked[p.dataIndex];
                return `<b>${r.model}</b><br/>${t('mean score (%)')}: <b>${fmtMetric(r.mean, 'acc', 1)}</b><br/>${t('{n} benchmarks', { n: r.nCells })}`;
              } },
              yAxis: categoryAxis(tokens, ranked.map((r) => r.model), { inverse: true, axisLabel: { color: tokens.textSecondary, fontSize: 11, width: 220, overflow: 'truncate' } }),
              xAxis: valueAxis(tokens, { min: 0, max: 100 }),
              series: [{ type: 'bar', barMaxWidth: 14, data: ranked.map((r) => +(r.mean * 100).toFixed(1)),
                itemStyle: { color: tokens.series[0], borderRadius: [0, 4, 4, 0] },
                label: { show: true, position: 'right', color: tokens.textSecondary, fontSize: 11, formatter: (p) => Number(p.value).toFixed(1) } }],
            }} />
          </div>
        </Card>
        </Col>}
        <Col xs={24} lg={showChart && ranked.length > 1 ? 16 : 24} xxl={showChart && ranked.length > 1 ? 18 : 24} style={{ minWidth: 0 }}>
      {layout === 'benchmarks' ? (
        <Table rowKey="key" loading={loading} dataSource={benchRows} columns={benchColumns} size="small" pagination={false} bordered
          scroll={{ x: 'max-content', y: bodyHeight }} sticky summary={modelRows.length ? benchSummary : undefined}
          rowClassName={(r) => (r.groupRow ? 'group-row' : '')}
          locale={{ emptyText: <Empty description={t('No completed evaluations yet')} /> }} />
      ) : (
        <Table rowKey="model" loading={loading} dataSource={modelRows} columns={modelColumns} size="small" pagination={false} bordered
          scroll={{ x: 'max-content', y: bodyHeight }} showSorterTooltip={false}
          locale={{ emptyText: <Empty description={t('No completed evaluations yet')} /> }} />
      )}
        </Col>
      </Row>
      <Typography.Paragraph type="secondary" style={{ marginTop: 8, fontSize: 12 }}>
        {t('Shading runs light→dark from the lowest to the highest score of each benchmark; the best cell of each benchmark is bold. Hover a cell for its 95% interval and run; click a benchmark name for its subtasks, a model name for its history.')}{' '}
        {t('Cells can come from different suites, subsets or settings: check the tooltip before drawing conclusions.')}
      </Typography.Paragraph>
    </>
  );
}
