import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Alert, App as AntApp, Button, Card, Checkbox, Col, Descriptions, Drawer, Empty, Form, Input, InputNumber, Popconfirm, Row, Segmented, Select, Space,
  Switch, Table, Tag, Tooltip, Typography, Upload,
} from 'antd';
import {
  CloudDownloadOutlined, DeleteOutlined, LinkOutlined, UploadOutlined,
} from '@ant-design/icons';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Chart, CodeBlock, ColumnPager, FitTable, PageTitle, useAction, useApi, useColumnPager } from '../components/common.jsx';
import { chartHeight } from '../components/charts.js';
import { fmtDate, fromNow, isNum } from '../format.js';
import { useSocketEvent } from '../socket.js';
import { tk, useI18n } from '../i18n.jsx';
import ReferenceStandingsPage from './ReferenceStandings.jsx';
import ModelDossier from '../components/ModelDossier.jsx';
import { BenchmarkField, SimilarModels } from '../components/ReferenceExtras.jsx';
import { categoryAxis, seqCell, useThemeMode, valueAxis } from '../theme.js';

const list = (v) => (v ? String(v).split(',').filter(Boolean) : []);
const fmt = (v, d = 1) => (isNum(v) ? v.toFixed(d) : '–');
const sizeLabel = (m) => (isNum(m?.sizeB) ? `${m.sizeB >= 10 ? Math.round(m.sizeB) : m.sizeB}B${isNum(m.activeB) ? `-A${m.activeB}B` : ''}` : '?');
const SOURCE_SHORT = { 'hf:leaderboard_v2': 'LB v2', 'hf:leaderboard_v1': 'LB v1', evalplus: 'EvalPlus' };
const KIND_TEXT = { any: tk('any'), base: tk('base'), instruct: tk('instruct') };
const tKind = (t, k) => (KIND_TEXT[k] ? t(KIND_TEXT[k]) : k);
const shortSource = (key) => SOURCE_SHORT[key] || key.replace(/^(project|upload|manual|card):/, '');

/* ======================================================= pages (Reference section) */
function useQueryState() {
  const [params, setParams] = useSearchParams();
  const setParam = (k, v) => {
    const n = new URLSearchParams(params);
    if (v && (!Array.isArray(v) || v.length)) n.set(k, Array.isArray(v) ? v.join(',') : v); else n.delete(k);
    setParams(n, { replace: true });
  };
  return [params, setParam];
}

function useReferenceData() {
  const sources = useApi('/references/sources');
  const models = useApi('/references/models');
  useSocketEvent('references:import', (s) => { if (!s.running) { sources.reload(); models.reload(); } });
  return { sources, models };
}

/** Reference → Compare with mine */
export function ReferenceComparePage() {
  const [params, setParam] = useQueryState();
  return <ReferenceStandingsPage params={params} setParam={setParam} />;
}

/** Reference → Published scores (one source as a table) */
export function ReferenceScoresPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { sources } = useReferenceData();
  return (
    <>
      <PageTitle title={t('Published scores')} sub={t('Who leads at each model size, how score grows with size, and the full table - one source (report, leaderboard, upload) at a time')} />
      <BrowseTab sources={sources.data || []} onCompare={(names) => navigate(`/reference/compare?models=${encodeURIComponent(names.join(','))}`)} />
    </>
  );
}

/** Reference → Sources */
export function ReferenceSourcesPage() {
  const { t } = useI18n();
  const { sources } = useReferenceData();
  return (
    <>
      <PageTitle title={t('Reference sources')} sub={t('Where the published scores come from, how each benchmark maps to your results, imports')} />
      <SourcesTab sources={sources} />
    </>
  );
}

/** Reference → Models: the catalogue of reference models and all their published scores. */
export function ReferenceModelsPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params, setParam] = useQueryState();
  const { sources } = useReferenceData();
  const [f, setF] = useState({ q: params.get('q') || '', family: [], kind: 'any', minB: null, maxB: null, source: undefined });
  const families = useApi('/references/families');
  const { data, loading } = useApi('/references/models', { q: f.q || undefined, family: f.family, kind: f.kind === 'any' ? undefined : f.kind,
    minB: f.minB ?? undefined, maxB: f.maxB ?? undefined, source: f.source });
  const [selected, setSelected] = useState([]);
  const open = params.get('model');
  const srcTitle = new Map((sources.data || []).map((s) => [s.key, s.title]));
  return (
    <>
      <PageTitle title={t('Reference models')} sub={t('Published models (2022 – 2026) with their benchmark scores from technical reports, model cards and the Open LLM Leaderboard')}
        extra={<Button type="primary" disabled={!selected.length} onClick={() => navigate(`/reference/compare?models=${encodeURIComponent(selected.join(','))}`)}>
          {t('Compare {n} with my evaluation', { n: selected.length || '' })}</Button>} />
      <Space wrap style={{ marginBottom: 12 }}>
        <Input.Search placeholder={t('name or Hugging Face id')} allowClear defaultValue={f.q} onSearch={(q) => setF((x) => ({ ...x, q }))} style={{ width: 230 }} />
        <Select mode="multiple" allowClear placeholder={t('family')} style={{ minWidth: 180 }} value={f.family} onChange={(v) => setF((x) => ({ ...x, family: v }))}
          options={(families.data || []).map((x) => ({ value: x.value, label: `${x.value} (${x.count})` }))} />
        <Segmented value={f.kind} onChange={(v) => setF((x) => ({ ...x, kind: v }))} options={['any', 'base', 'instruct'].map((k) => ({ value: k, label: tKind(t, k) }))} />
        <InputNumber placeholder={t('min B')} min={0} value={f.minB} onChange={(v) => setF((x) => ({ ...x, minB: v }))} style={{ width: 90 }} />
        <InputNumber placeholder={t('max B')} min={0} value={f.maxB} onChange={(v) => setF((x) => ({ ...x, maxB: v }))} style={{ width: 90 }} />
        <Select allowClear placeholder={t('source')} style={{ minWidth: 220 }} value={f.source} onChange={(v) => setF((x) => ({ ...x, source: v }))}
          options={(sources.data || []).map((s) => ({ value: s.key, label: s.title }))} />
      </Space>
      <FitTable rowHeight={56} size="small" rowKey="name" loading={loading} dataSource={data || []}
        pagination={{ showTotal: (n) => t('{n} models', { n }) }}
        rowSelection={{ selectedRowKeys: selected, onChange: setSelected }}
        onRow={(m) => ({ onClick: () => setParam('model', m.name), style: { cursor: 'pointer' } })}
        columns={[
          { title: t('Model'), dataIndex: 'name', sorter: (a, b) => a.name.localeCompare(b.name), render: (n, m) => (
            <Space direction="vertical" size={0}><Typography.Text strong>{n}</Typography.Text>
              {m.hfId && <Typography.Text type="secondary" style={{ fontSize: 11 }}>{m.hfId}</Typography.Text>}</Space>) },
          { title: t('Family'), dataIndex: 'family', sorter: (a, b) => String(a.family).localeCompare(String(b.family)) },
          { title: t('Version'), dataIndex: 'version', responsive: ['xl'] },
          { title: t('Size'), align: 'right', sorter: (a, b) => (a.sizeB || 0) - (b.sizeB || 0), render: (_, m) => sizeLabel(m) },
          { title: t('Kind'), dataIndex: 'kind', render: (k) => <Tag color={k === 'instruct' ? 'purple' : 'default'}>{tKind(t, k)}</Tag> },
          { title: t('Scores'), dataIndex: 'nScores', align: 'right', sorter: (a, b) => a.nScores - b.nScores },
          { title: t('Sources'), responsive: ['lg'], render: (_, m) => <Space size={[4, 4]} wrap>{m.sources.map((s) => <Tooltip key={s} title={srcTitle.get(s)}><Tag>{shortSource(s)}</Tag></Tooltip>)}</Space> },
        ]} />
      <ReferenceModelDrawer name={open} onClose={() => setParam('model', null)} srcTitle={srcTitle}
        onCompare={(n) => navigate(`/reference/compare?models=${encodeURIComponent(n)}`)} onOpen={(n) => setParam('model', n)} />
    </>
  );
}

function ReferenceModelDrawer({ name, onClose, srcTitle, onCompare, onOpen }) {
  const { t } = useI18n();
  const { data, loading } = useApi(name ? `/references/models/${encodeURIComponent(name)}` : null);
  const bySource = new Map();
  for (const s of data?.scores || []) (bySource.get(s.source) || bySource.set(s.source, []).get(s.source)).push(s);
  const spec = new Map((data?.sources || []).map((s) => [s.key, s]));
  const m = data?.model;
  return (
    <Drawer open={Boolean(name)} onClose={onClose} width={Math.min(760, window.innerWidth)} title={name} loading={loading}
      extra={<Button type="primary" onClick={() => onCompare(name)}>{t('Compare with my evaluation')}</Button>}>
      {m && (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Descriptions size="small" bordered column={2} items={[
            { label: t('Family'), children: m.family || '–' }, { label: t('Version'), children: m.version || '–' },
            { label: t('Size'), children: sizeLabel(m) }, { label: t('Kind'), children: tKind(t, m.kind) },
            { label: 'Hugging Face', span: 2, children: m.hfId ? <a href={`https://huggingface.co/${m.hfId}`} target="_blank" rel="noreferrer">{m.hfId}</a> : '–' },
          ]} />
          <ModelDossier dossier={data?.dossier} />
          <SimilarModels name={name} onOpen={onOpen} />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('Expand a benchmark for its full published ranking and your evaluations on it.')}</Typography.Text>
          {[...bySource.entries()].map(([src, rows]) => {
            const benches = spec.get(src)?.benchmarks || {};
            rows.sort((a, b) => (benches[a.benchmark]?.order ?? 0) - (benches[b.benchmark]?.order ?? 0));
            return (
              <Card key={src} size="small" title={srcTitle.get(src) || src}
                extra={spec.get(src)?.url && <a href={spec.get(src).url} target="_blank" rel="noreferrer"><LinkOutlined /> {t('source')}</a>}>
                <Table size="small" rowKey="benchmark" pagination={false} dataSource={rows}
                  expandable={{ expandedRowRender: (r) => <BenchmarkField source={src} benchmark={r.benchmark} model={name} /> }} columns={[
                  { title: t('Benchmark'), render: (_, r) => benches[r.benchmark]?.label || r.benchmark },
                  { title: t('Setting'), render: (_, r) => <Typography.Text type="secondary">{benches[r.benchmark]?.setting || '–'}</Typography.Text> },
                  { title: t('Score'), align: 'right', render: (_, r) => <Typography.Text strong>{fmt(r.value)}</Typography.Text> },
                  { title: <Tooltip title={t('rank among all models this source publishes the benchmark for')}>{t('Rank')}</Tooltip>, align: 'right', width: 90,
                    render: (_, r) => (r.rank ? <span><b>{r.rank}</b><Typography.Text type="secondary"> / {r.of}</Typography.Text></span> : '–') },
                ]} />
              </Card>);
          })}
        </Space>
      )}
    </Drawer>
  );
}

/* ================================================================= browse */
const SIZE_CLASSES = [
  { key: 'xs', label: '≤ 2B', min: 0, max: 2.5 }, { key: 's', label: '3 – 4B', min: 2.5, max: 5 },
  { key: 'm', label: '7 – 9B', min: 5, max: 10 }, { key: 'l', label: '10 – 15B', min: 10, max: 16 },
  { key: 'xl', label: '20 – 35B', min: 16, max: 40 }, { key: 'xxl', label: '65 – 80B', min: 40, max: 90 },
  { key: 'huge', label: '100B +', min: 90, max: Infinity },
];
const OTHER = tk('Other families');

function BrowseTab({ sources, onCompare }) {
  const { t } = useI18n();
  const { tokens, mode } = useThemeMode();
  const navigate = useNavigate();
  const [source, setSource] = useState(null);
  const [q, setQ] = useState('');
  const [family, setFamily] = useState([]);
  const [kind, setKind] = useState('any');
  const [sizeClass, setSizeClass] = useState(null);
  const [view, setView] = useState('overview');
  const [metric, setMetric] = useState('__avg');
  const [selected, setSelected] = useState([]);
  useEffect(() => { if (!source && sources.length) setSource((sources.find((s) => s.key === 'hf:leaderboard_v2') || sources[0]).key); }, [sources, source]);
  const { data, loading } = useApi(source ? '/references/table' : null, { source });
  useEffect(() => { setMetric('__avg'); setSizeClass(null); setFamily([]); }, [source]);
  const allBenches = Object.entries(data?.source?.benchmarks || {}).sort((a, b) => (a[1].order ?? 0) - (b[1].order ?? 0))
    .filter(([b]) => (data?.rows || []).some((r) => isNum(r.scores[b])));

  // the average only over models that have every benchmark of the source (otherwise it is not comparable)
  const avg = (r) => { const v = allBenches.map(([b]) => r.scores[b]); return v.length && v.every(isNum) ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  const score = (r) => (metric === '__avg' ? avg(r) : r.scores[metric]);
  const metricLabel = metric === '__avg' ? t('Average of {n} benchmarks', { n: allBenches.length }) : (data?.source?.benchmarks?.[metric]?.label || metric);
  const metricSetting = metric === '__avg' ? t(t('models with all benchmarks only')) : data?.source?.benchmarks?.[metric]?.setting;

  // colour follows the family (fixed for the source), never its rank in the current filter
  const familyColor = useMemo(() => {
    const counts = new Map();
    for (const r of data?.rows || []) counts.set(r.family || OTHER, (counts.get(r.family || OTHER) || 0) + 1);
    const top = [...counts.entries()].filter(([f]) => f !== OTHER).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([f]) => f);
    return { top, of: (f) => (top.includes(f) ? tokens.series[top.indexOf(f)] : tokens.muted) };
  }, [data, tokens]);

  const cls = SIZE_CLASSES.find((c) => c.key === sizeClass);
  // filters except the size class (the size-class cards rank within these) ...
  const baseRows = (data?.rows || []).filter((r) => (!q || `${r.name} ${r.hfId || ''}`.toLowerCase().includes(q.toLowerCase()))
    && (!family.length || family.includes(r.family)) && (kind === 'any' || r.kind === kind));
  // ... and with it
  const rows = baseRows.filter((r) => !cls || (isNum(r.sizeB) && r.sizeB >= cls.min && r.sizeB < cls.max));
  rows.sort((a, b) => (score(b) ?? -1) - (score(a) ?? -1));
  const scored = rows.filter((r) => isNum(score(r)));
  const families = [...new Set((data?.rows || []).map((r) => r.family).filter(Boolean))].sort();
  const openModel = (name) => navigate(`/reference/models?model=${encodeURIComponent(name)}`);

  return (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      <Space wrap>
        <Select style={{ minWidth: 300 }} value={source} onChange={(v) => { setSource(v); setSelected([]); }}
          options={sources.map((s) => ({ value: s.key, label: `${s.title} (${s.nModels})` }))} />
        <Segmented value={view} onChange={setView} options={[{ value: 'overview', label: t('Overview') }, { value: 'table', label: t('Table') }]} />
        {view === 'overview' && (
          <Select style={{ minWidth: 220 }} value={metric} onChange={setMetric} options={[
            { value: '__avg', label: t('Average ({n} benchmarks)', { n: allBenches.length }) },
            ...allBenches.map(([b, spec]) => ({ value: b, label: spec.label || b })),
          ]} />)}
      </Space>
      <Space wrap>
        <Input.Search placeholder={t('model name')} allowClear onChange={(e) => setQ(e.target.value)} style={{ width: 190 }} />
        <Select mode="multiple" allowClear placeholder={t('family')} style={{ minWidth: 170 }} value={family} onChange={setFamily} options={families.map((f) => ({ value: f }))} />
        <Segmented value={kind} onChange={setKind} options={['any', 'base', 'instruct'].map((k) => ({ value: k, label: tKind(t, k) }))} />
        {cls && <Tag closable color="blue" onClose={() => setSizeClass(null)}>{t('size {label}', { label: cls.label })}</Tag>}
        {view === 'table' && <Button type="primary" disabled={!selected.length} onClick={() => onCompare(selected)}>{t('Compare {n} with my evaluation', { n: selected.length || '' })}</Button>}
      </Space>
      {data?.source && (
        <Typography.Paragraph type="secondary" style={{ margin: 0 }}>
          {data.source.description} {data.source.url && <a href={data.source.url} target="_blank" rel="noreferrer"><LinkOutlined /> source</a>}
        </Typography.Paragraph>)}
      {loading && !data ? <Card loading /> : view === 'overview' ? (
        <PublishedOverview rows={rows} baseRows={baseRows} score={score} metricLabel={metricLabel} metricSetting={metricSetting}
          familyColor={familyColor} tokens={tokens} sizeClass={sizeClass} setSizeClass={setSizeClass} openModel={openModel} scored={scored} />
      ) : (
        <PublishedTable rows={rows} allBenches={allBenches} avg={avg} tokens={tokens} mode={mode} selected={selected} setSelected={setSelected} loading={loading} />
      )}
    </Space>
  );
}

/** Size-class leaders, score vs size with the "best at this size" frontier, and the top 15. */
function PublishedOverview({ rows, baseRows, score, metricLabel, metricSetting, familyColor, tokens, sizeClass, setSizeClass, openModel, scored }) {
  const { t } = useI18n();
  if (!scored.length && !baseRows.length) return <Empty description={t('No model matches the filters.')} />;
  const withSize = scored.filter((r) => isNum(r.sizeB) && r.sizeB > 0);
  const noSize = scored.length - withSize.length;

  // leaders per size class (computed on the filtered rows, ignoring the size-class filter itself)
  const leaders = SIZE_CLASSES.map((c) => {
    const inClass = baseRows.filter((r) => isNum(r.sizeB) && r.sizeB >= c.min && r.sizeB < c.max && isNum(score(r)))
      .sort((a, b) => score(b) - score(a));
    return { ...c, top: inClass.slice(0, 2), n: inClass.length };
  });

  // frontier: best score reached by any model of this size or smaller
  const frontier = [];
  let best = -Infinity;
  for (const r of [...withSize].sort((a, b) => a.sizeB - b.sizeB)) {
    if (score(r) > best) { best = score(r); frontier.push([r.sizeB, best, r.name]); }
  }
  const groups = [...familyColor.top, OTHER];
  const famName = (g) => (g === OTHER ? t(OTHER) : g);
  const bestName = t('best at this size or smaller');
  const famOf = (r) => (familyColor.top.includes(r.family) ? r.family : OTHER);
  const scatter = {
    grid: { left: 24, right: 24, top: 40, bottom: 40, containLabel: true },
    legend: { data: [...groups.filter((g) => withSize.some((r) => famOf(r) === g)).map(famName), bestName], type: 'scroll' },
    xAxis: valueAxis(tokens, { type: 'log', logBase: 10, name: t('parameters (billions, log scale)'), nameLocation: 'middle', nameGap: 26,
      min: (v) => 10 ** Math.floor(Math.log10(Math.max(0.01, v.min))), max: (v) => 10 ** Math.ceil(Math.log10(v.max)), axisLabel: { color: tokens.textSecondary, fontSize: 11, formatter: (v) => `${v}B` } }),
    yAxis: valueAxis(tokens, { name: metricLabel, nameLocation: 'middle', nameGap: 34, nameTextStyle: { color: tokens.textSecondary, fontSize: 11 }, scale: true }),
    tooltip: { trigger: 'item', formatter: (p) => (p.seriesType === 'line'
      ? `${t('best up to {size}B', { size: p.value[0] })}: <b>${fmt(p.value[1])}</b><br/>${p.value[2]}`
      : `<b>${p.data.name}</b><br/>${p.data.family || ''} · ${p.value[0]}B · ${p.data.kind}<br/>${metricLabel}: <b>${fmt(p.value[1])}</b>`) },
    series: [
      ...groups.map((g) => ({
        name: famName(g), type: 'scatter', symbolSize: 9, z: 3,
        itemStyle: { color: g === OTHER ? tokens.muted : familyColor.of(g), borderColor: tokens.surface, borderWidth: 1, opacity: 0.9 },
        emphasis: { scale: 1.6 },
        data: withSize.filter((r) => famOf(r) === g).map((r) => ({ value: [r.sizeB, score(r)], name: r.name, family: r.family, kind: r.kind,
          symbol: r.kind === 'instruct' ? 'diamond' : 'circle' })),
      })),
      { name: bestName, type: 'line', step: 'end', showSymbol: false, z: 2,
        lineStyle: { width: 2, type: 'dashed', color: tokens.text }, itemStyle: { color: tokens.text }, data: frontier },
    ],
  };

  const top = scored.slice(0, 15);
  const bars = {
    grid: { left: 8, right: 48, top: 8, bottom: 24, containLabel: true },
    legend: false,
    xAxis: valueAxis(tokens, { max: (v) => Math.ceil(v.max / 10) * 10 }),
    yAxis: categoryAxis(tokens, top.map((r) => r.name), { inverse: true, axisLabel: { color: tokens.text, fontSize: 11, width: 210, overflow: 'truncate' } }),
    tooltip: { trigger: 'item', formatter: (p) => { const r = top[p.dataIndex]; return `<b>${r.name}</b><br/>${r.family || ''} · ${sizeLabel(r)} · ${r.kind}<br/>${metricLabel}: <b>${fmt(p.value)}</b>`; } },
    series: [{ type: 'bar', barWidth: 12, data: top.map((r) => ({ value: score(r), itemStyle: { color: familyColor.of(r.family), borderRadius: [0, 4, 4, 0] } })),
      label: { show: true, position: 'right', color: tokens.text, fontSize: 11, formatter: (p) => fmt(p.value) } }],
  };
  const click = { click: (p) => { const n = p.data?.name && p.seriesType === 'scatter' ? p.data.name : p.seriesType === 'bar' ? top[p.dataIndex]?.name : null; if (n) openModel(n); } };

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <div>
        <Typography.Text strong>{t('Best per size class')}</Typography.Text>
        <Typography.Text type="secondary"> · {metricLabel}{metricSetting ? ` (${metricSetting})` : ''} · {t('click a class to filter')}</Typography.Text>
        <Row gutter={[12, 12]} style={{ marginTop: 8 }}>
          {leaders.map((c) => (
            <Col key={c.key} flex="1 1 140px">
              <Card size="small" hoverable onClick={() => setSizeClass(sizeClass === c.key ? null : c.key)}
                style={{ height: '100%', borderColor: sizeClass === c.key ? tokens.series[0] : undefined }}>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>{c.label} · {t('{n} models', { n: c.n })}</Typography.Text>
                {c.top[0] ? (
                  <>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 2 }}>
                      <span style={{ fontSize: 22, fontWeight: 650 }} className="tabular">{fmt(score(c.top[0]))}</span>
                      <span style={{ width: 8, height: 8, borderRadius: 2, background: familyColor.of(c.top[0].family), display: 'inline-block' }} />
                    </div>
                    <a onClick={(e) => { e.stopPropagation(); openModel(c.top[0].name); }} style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{c.top[0].name}</a>
                    {c.top[1] && <div><Typography.Text type="secondary" style={{ fontSize: 12, overflowWrap: 'anywhere' }}>
                      {t('2nd')} {c.top[1].name} · {fmt(score(c.top[1]))}</Typography.Text></div>}
                  </>
                ) : <div><Typography.Text type="secondary">{t('no model')}</Typography.Text></div>}
              </Card>
            </Col>))}
        </Row>
      </div>
      {scored.length ? <Row gutter={[16, 16]}>
        <Col xs={24} xl={14}>
          <Card size="small" title={t('{metric} vs. model size', { metric: metricLabel })}
            extra={<Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('● base ◆ instruct · click a point for the model')}</Typography.Text>}>
            <Chart option={scatter} height={420} onEvents={click} />
            {noSize > 0 && <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('{n} model(s) without a known size (e.g. closed API models) are not plotted; they are in the ranking.', { n: noSize })}</Typography.Text>}
          </Card>
        </Col>
        <Col xs={24} xl={10}>
          <Card size="small" title={t('Top {n} · {metric}', { n: top.length, metric: metricLabel })}
            extra={<Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('of {n}', { n: scored.length })}</Typography.Text>}>
            <Chart option={bars} height={chartHeight(top.length, 24, 200, 40)} onEvents={click} />
            <Space size={[8, 4]} wrap style={{ marginTop: 4 }}>
              {[...new Set(top.map((r) => (familyColor.top.includes(r.family) ? r.family : OTHER)))].map((f) => (
                <Space key={f} size={4}><span style={{ width: 10, height: 10, borderRadius: 2, background: f === OTHER ? tokens.muted : familyColor.of(f), display: 'inline-block' }} />
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>{f === OTHER ? t(OTHER) : f}</Typography.Text></Space>))}
            </Space>
          </Card>
        </Col>
      </Row> : <Empty description={t('No model in this size class has this score.')} />}
    </Space>
  );
}

function PublishedTable({ rows, allBenches, avg, tokens, mode, selected, setSelected, loading }) {
  // Vertical layout: one ROW per benchmark, one COLUMN per model (paged); the Average row on top.
  const { t } = useI18n();
  const [order, setOrder] = useState('avg');
  const sorted = useMemo(() => [...rows].sort((a, b) => (order === 'name' ? a.name.localeCompare(b.name)
    : order === 'size' ? (b.sizeB || 0) - (a.sizeB || 0) || a.name.localeCompare(b.name)
      : (avg(b) ?? -1) - (avg(a) ?? -1) || a.name.localeCompare(b.name))), [rows, order, avg]);
  const pager = useColumnPager(sorted.length, { reserve: 260, colWidth: 112 });
  const models = sorted.slice(pager.start, pager.end);
  const range = Object.fromEntries(allBenches.map(([b]) => {
    const vals = rows.map((r) => r.scores[b]).filter(isNum);
    return [b, [Math.min(...vals), Math.max(...vals)]];
  }));
  const toggle = (name) => setSelected(selected.includes(name) ? selected.filter((x) => x !== name) : [...selected, name]);
  const tableRows = [{ key: '__avg', avg: true }, ...allBenches.map(([b, spec]) => ({ key: b, b, spec }))];
  return (
    <div ref={pager.ref}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
        <Space size={6} wrap>
          <Typography.Text type="secondary">{t('Models ordered by')}</Typography.Text>
          <Segmented size="small" value={order} onChange={setOrder} options={[{ value: 'avg', label: t('Average') }, { value: 'size', label: t('Size') }, { value: 'name', label: t('Name') }]} />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('{n} models', { n: sorted.length })} · {t('tick a model to compare it with your evaluation')}</Typography.Text>
        </Space>
        <ColumnPager pager={pager} noun={t('Models')} />
      </div>
      <Table size="small" rowKey="key" loading={loading} dataSource={tableRows} pagination={false}
        rowClassName={(r) => (r.avg ? 'summary-row' : '')}
        columns={[
          { title: t('Benchmark'), key: 'bench', width: 200, render: (_, r) => (r.avg
            ? <Tooltip title={t('mean over all benchmarks; only for models that have every benchmark')}><b>{t('Average')}</b></Tooltip>
            : <Space direction="vertical" size={0}><b>{r.spec.label || r.b}</b>
              {r.spec.setting && <Typography.Text type="secondary" style={{ fontSize: 11 }}>{r.spec.setting}</Typography.Text>}</Space>) },
          ...models.map((m) => ({
            key: m.name, width: 112, align: 'right',
            title: (
              <Tooltip title={<div>{m.name}<br />{[m.family, sizeLabel(m), m.kind].filter(Boolean).join(' · ')}{m.hfId ? <><br />{m.hfId}</> : null}</div>}>
                <Space direction="vertical" size={0} style={{ alignItems: 'flex-end' }}>
                  <Checkbox checked={selected.includes(m.name)} onChange={() => toggle(m.name)} />
                  <span style={{ display: 'inline-block', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.2, fontSize: 12 }}><b>{m.name}</b></span>
                  <Typography.Text type="secondary" style={{ fontSize: 11, fontWeight: 400 }}>{sizeLabel(m)}</Typography.Text>
                </Space>
              </Tooltip>),
            onCell: (r) => {
              if (r.avg) return {};
              const v = m.scores[r.b];
              const [lo, hi] = range[r.b] || [];
              const c = isNum(v) && hi > lo ? seqCell(tokens, 0.1 + ((v - lo) / (hi - lo)) * 0.75, mode) : null;
              return c ? { style: { background: c.bg, color: c.fg } } : {};
            },
            render: (_, r) => (r.avg ? <b>{fmt(avg(m))}</b> : fmt(m.scores[r.b])),
          })),
        ]} />
    </div>
  );
}

/* ================================================================ sources */
const UPLOAD_EXAMPLE = `# YAML (or the same as JSON): eval_project's reference format
title: Gemma 3 technical report - pre-trained models
url: https://arxiv.org/abs/2503.19786
model_kind: base
benchmarks:
  MMLU:  {setting: "5-shot", evalkit: [{entry: mmlu, metric: acc, filter: none}]}
  GSM8K: {setting: "8-shot CoT"}
models:
  gemma-3-4b-pt:  {MMLU: 59.6, GSM8K: 38.4}
model_info:
  gemma-3-4b-pt:  {size_b: 4.3, kind: base, hf_id: google/gemma-3-4b-pt}

# CSV alternative (header required):
# model,benchmark,value,size_b,kind,setting
# gemma-3-4b-pt,MMLU,59.6,4.3,base,5-shot`;

function SourcesTab({ sources }) {
  const { t } = useI18n();
  const { isAdmin } = useAuth();
  const act = useAction();
  const { message } = AntApp.useApp();
  const [imp, setImp] = useState(null);
  const [refresh, setRefresh] = useState(false);
  const status = useApi('/references/import');
  useEffect(() => { if (status.data) setImp(status.data); }, [status.data]);
  useSocketEvent('references:import', setImp);
  const [form] = Form.useForm();

  const run = (kind) => act(() => api.post('/references/import', { kind, refresh }), t(t('import started')));
  const upload = async (file) => {
    const text = await file.text();
    await act(() => api.post('/references/upload', { filename: file.name, text }), (r) => t('{s} scores of {m} models imported', { s: r.scores, m: r.models }));
    sources.reload();
    return false;
  };
  const addScore = async () => {
    const v = await form.validateFields();
    await act(() => api.post('/references/scores', v), t(t('score saved')));
    form.resetFields(['benchmark', 'value']);
    sources.reload();
  };

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Table size="small" rowKey="key" loading={sources.loading} dataSource={sources.data || []} pagination={false}
        expandable={{ expandedRowRender: (s) => (
          <Space direction="vertical" style={{ width: '100%' }}>
            {s.notes?.length > 0 && <ul style={{ margin: 0, paddingLeft: 18 }}>{s.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
            <Table size="small" rowKey="0" pagination={false} dataSource={Object.entries(s.benchmarks || {}).sort((a, b) => (a[1].order ?? 0) - (b[1].order ?? 0))}
              columns={[
                { title: t('Benchmark'), render: (_, [b, x]) => x.label || b },
                { title: t('Setting'), render: (_, [, x]) => x.setting || '–' },
                { title: t('Computed from your results as'), render: (_, [, x]) => (x.evalkit?.length
                  ? <span className="mono" style={{ fontSize: 12 }}>{x.evalkit.map((p) => `${p.entry || p.tasks} ${p.metric}${p.filter ? `/${p.filter}` : ''}${p.aggregate ? ` (${p.aggregate})` : ''}`).join(' + ')}</span>
                  : <Typography.Text type="secondary">{x.why || t('not mapped (published only)')}</Typography.Text>) },
                { title: t('Note'), render: (_, [, x]) => x.note || '' },
              ]} />
          </Space>) }}
        columns={[
          { title: t('Source'), render: (_, s) => <Space direction="vertical" size={0}><Typography.Text strong>{s.title}</Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{s.description}</Typography.Text></Space> },
          { title: t('Kind'), dataIndex: 'kind', render: (k) => <Tag color={k === 'leaderboard' ? 'blue' : k === 'report' ? 'green' : 'default'}>{k}</Tag> },
          { title: t('Models'), dataIndex: 'nModels', align: 'right' },
          { title: t('Scores'), dataIndex: 'nScores', align: 'right' },
          { title: t('Benchmarks'), align: 'right', render: (_, s) => Object.keys(s.benchmarks || {}).length },
          { title: t('Imported'), render: (_, s) => <Tooltip title={fmtDate(s.importedAt)}>{fromNow(s.importedAt)}</Tooltip> },
          { title: '', render: (_, s) => <Space>
            {s.url && <a href={s.url} target="_blank" rel="noreferrer"><LinkOutlined /></a>}
            {isAdmin && <Popconfirm title={t('Delete {title} and its scores?', { title: s.title })} onConfirm={async () => { await act(() => api.del(`/references/sources/${encodeURIComponent(s.key)}`), t(t('deleted'))); sources.reload(); }}>
              <Button type="text" danger size="small" icon={<DeleteOutlined />} /></Popconfirm>}</Space> },
        ]} />
      {isAdmin ? (
        <Row gutter={[16, 16]}>
          <Col xs={24} xl={12}>
            <Card size="small" title={t('Import published scores')}>
              <Space direction="vertical" style={{ width: '100%' }}>
                <Descriptions size="small" column={1} bordered items={[
                  { label: t('eval_project tables'), children: <Space direction="vertical" size={4}><span>{t('Hand-verified technical-report tables in')} <span className="mono">configs/references/*.yaml</span>.</span>
                    <Button size="small" icon={<CloudDownloadOutlined />} disabled={imp?.running} onClick={() => run('project')}>{t('Re-import')}</Button></Space> },
                  { label: 'Open LLM Leaderboard v2', children: <Space direction="vertical" size={4}><span>{t('~450 official models (2024 – Mar 2025): IFEval, BBH, MATH Lvl 5, GPQA, MuSR, MMLU-Pro. Same lm-eval tasks as eval_project.')}</span>
                    <Button size="small" icon={<CloudDownloadOutlined />} disabled={imp?.running} onClick={() => run('leaderboard_v2')}>{t('Import (~30 s)')}</Button></Space> },
                  { label: 'Open LLM Leaderboard v1', children: <Space direction="vertical" size={4}><span>{t('Archived results of the original model makers (2023 – mid 2024): ARC, HellaSwag, MMLU, TruthfulQA, Winogrande, GSM8K.')}</span>
                    <Button size="small" icon={<CloudDownloadOutlined />} disabled={imp?.running} onClick={() => run('leaderboard_v1')}>{t('Import (a few minutes)')}</Button></Space> },
                  { label: 'EvalPlus', children: <Space direction="vertical" size={4}><span>{t('HumanEval, HumanEval+, MBPP and MBPP+ (pass@1) of 100+ open and closed models from the EvalPlus leaderboard.')}</span>
                    <Button size="small" icon={<CloudDownloadOutlined />} disabled={imp?.running} onClick={() => run('evalplus')}>{t('Import (a few seconds)')}</Button></Space> },
                ]} />
                <Space><Switch size="small" checked={refresh} onChange={setRefresh} /><Typography.Text type="secondary">{t('download again (ignore the cache in runtime/references)')}</Typography.Text></Space>
                {imp && (imp.running ? <Alert type="info" showIcon message={t('Importing {kind}…', { kind: imp.kind })} description={imp.message} />
                  : imp.lastError ? <Alert type="error" showIcon message={t('Last import ({kind}) failed', { kind: imp.kind })} description={imp.lastError} />
                    : imp.finishedAt ? <Alert type="success" showIcon message={t('Last import ({kind}) finished {when}', { kind: imp.kind, when: fromNow(imp.finishedAt) })} /> : null)}
              </Space>
            </Card>
          </Col>
          <Col xs={24} xl={12}>
            <Card size="small" title={t('Add your own published scores')}>
              <Space direction="vertical" style={{ width: '100%' }}>
                <Upload accept=".yaml,.yml,.json,.csv" showUploadList={false} beforeUpload={upload}>
                  <Button icon={<UploadOutlined />}>{t('Upload a table (YAML, JSON or CSV)')}</Button>
                </Upload>
                <CodeBlock maxHeight={220}>{UPLOAD_EXAMPLE}</CodeBlock>
                <Typography.Text strong>{t('Or one score at a time')}</Typography.Text>
                <Form form={form} layout="inline" size="small" initialValues={{ source: 'manual:custom', kind: 'base' }} style={{ rowGap: 8 }}>
                  <Form.Item name="model" rules={[{ required: true }]}><Input placeholder={t('model, e.g. gemma-3-4b-pt')} style={{ width: 200 }} /></Form.Item>
                  <Form.Item name="benchmark" rules={[{ required: true }]}><Input placeholder={t('benchmark')} style={{ width: 120 }} /></Form.Item>
                  <Form.Item name="value" rules={[{ required: true }]}><InputNumber placeholder="0-100" style={{ width: 90 }} /></Form.Item>
                  <Form.Item name="setting"><Input placeholder={t('setting (5-shot)')} style={{ width: 130 }} /></Form.Item>
                  <Form.Item name="sizeB"><InputNumber placeholder={t('size B')} style={{ width: 90 }} /></Form.Item>
                  <Form.Item name="kind"><Select style={{ width: 100 }} options={[{ value: 'base' }, { value: 'instruct' }]} /></Form.Item>
                  <Form.Item name="source"><Input placeholder={t('table key')} style={{ width: 140 }} /></Form.Item>
                  <Button type="primary" onClick={() => addScore().catch(() => message.warning(t('fill model, benchmark and value')))}>{t('Save')}</Button>
                </Form>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t('Manually added benchmarks are “published only” until you map them to evalkit tasks (expand the source above to see mappings).')}</Typography.Text>
              </Space>
            </Card>
          </Col>
        </Row>
      ) : <Alert type="info" showIcon message={t('An administrator can import leaderboards and add published tables here.')} />}
    </Space>
  );
}
