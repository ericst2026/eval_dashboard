/**
 * Reference → Compare with mine: where ONE of your evaluations stands among all published models.
 *
 * Pick an evaluation; every published benchmark it can be scored on (a "session": one benchmark of
 * one source, e.g. GSM8K in the Qwen3 report) is listed with your rank. Select a session to see the
 * ranking as a horizontal bar chart and a table. "Average" ranks the reference models that have ALL
 * benchmarks in view. Every ranking holds exactly one score of yours (the one shown), so the rank is
 * always your place in the list sorted by score.
 * Data: GET /api/references/standings (server/src/services/references.js evaluationStandings).
 */
import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Card, Col, Empty, Input, InputNumber, Row, Segmented, Select, Space, Statistic, Table, Tag, Tooltip, Typography,
} from 'antd';
import { WarningOutlined } from '@ant-design/icons';
import { Chart, fitPagination, PageTitle, useApi, useFitPageSize } from '../components/common.jsx';
import { cpLabel, isNum } from '../format.js';
import { useI18n } from '../i18n.jsx';
import { categoryAxis, useThemeMode, valueAxis } from '../theme.js';
import ReferenceModelDrawer from '../components/ReferenceModelDrawer.jsx';

const fmt = (v, d = 1) => (isNum(v) ? (Math.abs(v) < 0.5 * 10 ** -d ? 0 : v).toFixed(d) : '–');
const sizeLabel = (m) => (isNum(m?.sizeB) ? `${m.sizeB >= 10 ? Math.round(m.sizeB) : m.sizeB}B${isNum(m.activeB) ? `-A${m.activeB}B` : ''}` : '?');
const SOURCE_SHORT = { 'hf:leaderboard_v2': 'LB v2', 'hf:leaderboard_v1': 'LB v1', evalplus: 'EvalPlus' };
const AVG = '__avg';
const ME = '__me';
const list = (v) => (v ? String(v).split(',').filter(Boolean) : []);

/** Fewer published models than this in a ranking: warn that the rank is not representative. */
const SMALL_FIELD = 10;
/** The evaluation last picked here: the page opens with it again (e.g. from Reference models → Compare with my evaluation). */
const LAST_EVALUATION = 'evd-compare-evaluation';
const NO_FILTER = { q: '', orgs: [], arch: 'any', releasedFrom: null, minContext: null };
const CONTEXTS = [4096, 8192, 32768, 131072];
/** One key for spellings of the same model across sources: "DeepSeek-Coder-6.7B-base" = "deepseek-coder-6.7b-base", "CodeLlama-34b-hf" = "CodeLlama-34B". */
const sameModel = (name) => String(name).toLowerCase().replace(/-hf$/, '').replace(/^meta-(?=llama)/, '').replace(/[^a-z0-9.]/g, '');

export default function ReferenceStandingsPage({ params, setParam }) {
  const { t } = useI18n();
  const { tokens } = useThemeMode();
  const evaluation = params.get('evaluation')?.split(',')[0] || '';
  const highlight = list(params.get('models'));
  useEffect(() => {
    if (evaluation) { try { sessionStorage.setItem(LAST_EVALUATION, evaluation); } catch { /* private mode */ } return; }
    let last = null;
    try { last = sessionStorage.getItem(LAST_EVALUATION); } catch { /* private mode */ }
    if (last) setParam('evaluation', last);
  }, [evaluation]); // eslint-disable-line react-hooks/exhaustive-deps
  // a published model opened from the ranking: its drawer opens on this page, the evaluation stays picked
  const [openModel, setOpenModel] = useState(null);
  const [more, setMore] = useState(NO_FILTER);
  const evals = useApi('/evaluations', { status: 'completed', pageSize: 500 });
  // null = default, '' = all sources; ?source=<key>|all opens a given one
  const [source, setSource] = useState(() => { const q = params.get('source'); return q === null ? null : q === 'all' ? '' : q; });
  const [sizeMode, setSizeMode] = useState('all');
  const [range, setRange] = useState({ min: null, max: null });
  const [kind, setKind] = useState('any');
  const [families, setFamilies] = useState([]);
  const familyList = useApi('/references/families');
  const [session, setSession] = useState(null);
  const firstEval = useMemo(() => evaluation, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (evaluation !== firstEval) setSource(null); setSession(null); }, [evaluation]); // eslint-disable-line react-hooks/exhaustive-deps

  const probe = useApi(evaluation ? '/references/standings' : null, { evaluation, sources: 'none' });
  const effSource = source ?? '';
  const { data, loading, error } = useApi(evaluation && probe.data ? '/references/standings' : null,
    { evaluation, sources: effSource || undefined });
  const meta = data?.models || {};
  const guess = data?.guess || probe.data?.guess;
  const matchingSources = (probe.data?.sources || []).filter((s) => s.nSessions > 0);
  const otherSources = (probe.data?.sources || []).filter((s) => !s.nSessions);

  // reference-model filter (size / kind), applied to every ranking on the page
  const keep = useMemo(() => {
    const lo = sizeMode === 'similar' && isNum(guess?.sizeB) ? guess.sizeB / 2 : sizeMode === 'range' ? range.min : null;
    const hi = sizeMode === 'similar' && isNum(guess?.sizeB) ? guess.sizeB * 2 : sizeMode === 'range' ? range.max : null;
    const q = more.q.trim().toLowerCase();
    return (name) => {
      const m = meta[name];
      if (kind !== 'any' && m?.kind !== kind) return false;
      if (families.length && !families.includes(m?.family)) return false;
      if (q && !String(name).toLowerCase().includes(q)) return false;
      if (more.orgs.length && !more.orgs.includes(m?.organization)) return false;
      if (more.arch !== 'any' && (m?.moe == null || (more.arch === 'moe') !== m.moe)) return false;
      if (more.releasedFrom && !(m?.released && Number(m.released.slice(0, 4)) >= more.releasedFrom)) return false;
      if (more.minContext && !(m?.context >= more.minContext)) return false;
      if ((isNum(lo) || isNum(hi)) && !isNum(m?.sizeB)) return false;
      if (isNum(lo) && m.sizeB < lo) return false;
      if (isNum(hi) && m.sizeB > hi) return false;
      return true;
    };
  }, [meta, sizeMode, range, kind, families, guess, more]);

  // One row per benchmark of YOUR evaluation (the suite entries a published number is computed from).
  // Every published result for it joins one ranking, from whatever source, as long as that source computes
  // your score the same way. A source whose formula gives you a different score (e.g. MMLU in LB v1 vs. the
  // model cards) gets a row of its own, so each ranking holds one score of yours, the one shown, and the
  // rank is simply your place in that sorted list. A model published by several sources counts once per
  // ranking (its own report / card first, then leaderboards).
  const sourceKind = useMemo(() => new Map((probe.data?.sources || []).map((x) => [x.key, x.kind])), [probe.data]);
  const sessions = useMemo(() => {
    const groups = new Map();
    for (const s of data?.sessions || []) {
      const uses = s.ours.uses?.length ? s.ours.uses : [s.label];
      const bench = uses.join('+');
      const key = `${bench}#${s.ours.value.toFixed(4)}`;
      if (!groups.has(key)) groups.set(key, { key, bench, uses, label: uses.join(' + '), parts: [], refs: new Map() });
      const g = groups.get(key);
      g.parts.push(s);
      for (const r of s.refs) {
        if (!keep(r.model)) continue;
        const id = sameModel(r.model);
        const prev = g.refs.get(id);
        const pri = (x) => (sourceKind.get(x.source) === 'leaderboard' ? 1 : 0);
        const cand = { model: r.model, value: r.value, source: s.source, setting: s.setting, published: s.label };
        if (!prev || pri(cand) < pri(prev)) g.refs.set(id, cand);
      }
    }
    const out = [...groups.values()].map((g) => {
      const refs = [...g.refs.values()].sort((a, b) => b.value - a.value);
      const big = [...g.parts].sort((a, b) => b.refs.length - a.refs.length)[0];
      // every part of the group computes the same score for you: compare with it, show it
      const rank = refs.filter((r) => r.value > big.ours.value).length + 1;
      const sources = [...new Set(g.parts.map((x) => x.source))];
      return { key: g.key, bench: g.bench, label: g.label, uses: g.uses, parts: g.parts, sources, refs, rank, of: refs.length + 1,
        ours: big.ours, published: [...new Set(g.parts.map((x) => x.label))] };
    }).filter((g) => g.refs.length).sort((a, b) => a.label.localeCompare(b.label) || b.refs.length - a.refs.length);
    // a benchmark split by formula: mark its rows so the list says why it appears twice
    const perBench = new Map();
    for (const s of out) perBench.set(s.bench, (perBench.get(s.bench) || 0) + 1);
    for (const s of out) s.formula = perBench.get(s.bench) > 1;
    return out;
  }, [data, keep, sourceKind]);
  // benchmarks of your evaluation that no published source covers
  const uncovered = useMemo(() => {
    const used = new Set((data?.sessions || []).flatMap((s) => s.ours.uses || []));
    return (data?.entries || []).filter((e) => !used.has(e.entry)).sort((a, b) => a.entry.localeCompare(b.entry));
  }, [data]);

  // Average over the benchmarks in view, for the models that have ALL of them: every average then covers the
  // same benchmarks as yours, so the ranking is a plain sort and your place in it is your rank. A benchmark
  // split by formula counts once, through its ranking with the most published models.
  const aggregate = useMemo(() => {
    if (!sessions.length) return null;
    const primary = new Map();
    for (const s of sessions) if (!primary.has(s.bench) || s.refs.length > primary.get(s.bench).refs.length) primary.set(s.bench, s);
    const used = [...primary.values()];
    const per = new Map();
    for (const s of used) for (const r of s.refs) (per.get(r.model) || per.set(r.model, []).get(r.model)).push(r.value);
    const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const ours = avg(used.map((s) => s.ours.value));
    const rows = [...per.entries()].filter(([, xs]) => xs.length === used.length)
      .map(([model, xs]) => { const value = avg(xs); return { model, value, delta: ours - value }; })
      .sort((a, b) => b.value - a.value);
    const rank = rows.filter((r) => r.value > ours).length + 1;
    return { n: used.length, rows, ours, rank, of: rows.length + 1, partial: per.size - rows.length };
  }, [sessions]);

  const hasAvg = aggregate && aggregate.rows.length > 0;
  // options of the extra filters: what the published models in this comparison have
  const facets = useMemo(() => {
    const ms = Object.values(meta);
    const count = (xs) => [...xs.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
    return {
      orgs: count(ms.map((m) => m.organization).filter(Boolean)),
      years: [...new Set(ms.map((m) => m.released && Number(m.released.slice(0, 4))).filter(Boolean))].sort((a, b) => b - a),
      total: ms.length,
      kept: Object.keys(meta).filter(keep).length,
    };
  }, [meta, keep]);
  const filtered = sizeMode !== 'all' || kind !== 'any' || families.length > 0 || JSON.stringify(more) !== JSON.stringify(NO_FILTER);
  const resetFilters = () => { setSizeMode('all'); setKind('any'); setFamilies([]); setRange({ min: null, max: null }); setMore(NO_FILTER); };
  const current = session === AVG && hasAvg ? AVG : sessions.find((s) => s.key === session) ? session : (hasAvg ? AVG : sessions[0]?.key);
  const sel = current === AVG ? null : sessions.find((s) => s.key === current);
  const titleOf = (key) => (probe.data?.sources || []).find((x) => x.key === key)?.title || key;
  // short readable source name for tags: "LB v1", "Qwen3 report", "Gemma 3 card", ...
  const shortTitle = (key) => SOURCE_SHORT[key] || `${titleOf(key).replace(/ - .*$/, '').replace(/Technical Report/i, 'report').replace(/model card/i, 'card')}${
    String(key).startsWith('project:') ? ' (eval_project)' : ''}`;
  const evInfo = data?.evaluation;
  const myLabel = evInfo ? `◆ ${evInfo.name}` : t('your evaluation');

  // the ranking shown in the chart and table: [{model, value, mine?, delta?, source?}]
  const ranking = useMemo(() => {
    if (current === AVG && aggregate) {
      const rows = aggregate.rows.map((r) => ({ ...r }));
      // rows are sorted by average and every average covers your benchmarks: you go right after the higher ones
      rows.splice(aggregate.rank - 1, 0, { model: ME, value: aggregate.ours, mine: true });
      return rows;
    }
    if (!sel) return [];
    const rows = sel.refs.map((r) => ({ model: r.model, value: r.value, delta: sel.ours.value - r.value, source: r.source, setting: r.setting, published: r.published }));
    rows.splice(sel.rank - 1, 0, { model: ME, value: sel.ours.value, mine: true, ci: sel.ours });
    return rows;
  }, [current, aggregate, sel]);
  const myIndex = ranking.findIndex((r) => r.mine);

  // chart: the top 10 and the 10 around you, so a long leaderboard stays readable
  const shown = useMemo(() => {
    if (ranking.length <= 30) return ranking.map((r, i) => ({ ...r, pos: i + 1 }));
    const idx = new Set([...Array(10).keys(), ...Array.from({ length: 21 }, (_, k) => myIndex - 10 + k)].filter((i) => i >= 0 && i < ranking.length));
    return [...idx].sort((a, b) => a - b).map((i) => ({ ...ranking[i], pos: i + 1 }));
  }, [ranking, myIndex]);
  const nameOf = (r) => (r.mine ? myLabel : r.model);
  const cats = shown.map((r, i) => `${(i > 0 && r.pos - shown[i - 1].pos > 1) ? '⋯ ' : ''}#${r.pos} ${nameOf(r)}`);
  const option = {
    grid: { left: 8, right: 48, top: 8, bottom: 28, containLabel: true },
    legend: false,
    tooltip: { trigger: 'item', formatter: (p) => {
      const r = shown[p.dataIndex];
      const m = meta[r.model];
      const lines = [`<b>#${r.pos} ${nameOf(r)}</b>`, `${current === AVG ? t('average') : t('score')}: <b>${fmt(r.value)}</b>`];
      if (m) lines.push(`${m.family || ''} · ${sizeLabel(m)} · ${m.kind || ''}`);
      if (current !== AVG && !r.mine) lines.push(`${titleOf(r.source)}${r.setting ? ` · ${r.setting}` : ''}`);
      if (r.mine && r.ci && isNum(r.ci.ci95_low)) lines.push(`95%: ${fmt(r.ci.ci95_low)} – ${fmt(r.ci.ci95_high)}`);
      return lines.join('<br/>');
    } },
    yAxis: categoryAxis(tokens, cats, { inverse: true, axisLabel: { color: tokens.textSecondary, fontSize: 11, width: 240, overflow: 'truncate' } }),
    xAxis: valueAxis(tokens, { name: current === AVG ? t('average score') : t('score'), nameLocation: 'middle', nameGap: 22, scale: true }),
    series: [{
      type: 'bar', barMaxWidth: 14,
      data: shown.map((r) => ({ value: r.value, itemStyle: {
        color: r.mine ? tokens.series[0] : highlight.includes(r.model) ? tokens.series[1] : tokens.muted,
        borderRadius: [0, 4, 4, 0],
      } })),
      label: { show: true, position: 'right', color: tokens.textSecondary, fontSize: 11, formatter: (p) => fmt(p.value) },
    }],
  };

  const [page, setPage] = useState(1);
  const fit = useFitPageSize({ rowHeight: 48 });
  const per = fit.pageSize;
  useEffect(() => { setPage(myIndex >= 0 ? Math.floor(myIndex / per) + 1 : 1); }, [current, myIndex, sizeMode, kind, range, families, more, per]);
  const columns = [
    { title: '#', width: 56, render: (_, r, i) => (page - 1) * per + i + 1 },
    { title: t('Model'), render: (_, r) => (r.mine
      ? <Space size={4} wrap><Tag color="blue" style={{ marginInlineEnd: 0 }}>{t('yours')}</Tag><b>{evInfo?.name}</b>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>{evInfo?.modelName}{cpLabel(evInfo) ? ` · ${cpLabel(evInfo)}` : ''}</Typography.Text></Space>
      : <Space size={4} wrap><a onClick={() => setOpenModel(r.model)}>{highlight.includes(r.model) ? <b>{r.model}</b> : r.model}</a>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>{meta[r.model]?.family}</Typography.Text></Space>) },
    { title: t('Size'), width: 90, align: 'right', responsive: ['md'], render: (_, r) => (r.mine ? '' : sizeLabel(meta[r.model])) },
    { title: t('Kind'), width: 90, responsive: ['lg'], render: (_, r) => (r.mine ? '' : meta[r.model]?.kind) },
    ...(current !== AVG ? [{ title: t('Source'), width: 130, responsive: ['xl'], render: (_, r) => (r.mine ? '' : (
      <Tooltip title={`${titleOf(r.source)}${r.setting ? ` · ${r.setting}` : ''}`}><Tag color="geekblue" style={{ marginInlineEnd: 0 }}>{shortTitle(r.source)}</Tag></Tooltip>)) }] : []),
    { title: current === AVG ? t('Average') : t('Score'), width: 90, align: 'right', render: (_, r) => <b className="tabular">{fmt(r.value)}</b> },
    { title: <Tooltip title={current === AVG ? t('your average minus this model\'s average') : t('your score minus this model\'s score')}>{t('Yours − model')}</Tooltip>,
      width: 120, align: 'right', render: (_, r) => (r.mine || !isNum(r.delta) ? '' : (
        <Typography.Text type={r.delta > 0 ? 'success' : r.delta < 0 ? 'danger' : 'secondary'}>{r.delta >= 0 ? '+' : ''}{fmt(r.delta)}</Typography.Text>)) },
  ];

  const sessionColumns = [
    { title: t('Benchmark'), render: (_, s) => (s.key === AVG
      ? <Space direction="vertical" size={0}><b>{t('Average')}</b><Typography.Text type="secondary" style={{ fontSize: 11 }}>
        {t('models with all {n} benchmarks', { n: aggregate.n })}</Typography.Text></Space>
      : s.uncovered
        ? <Space direction="vertical" size={0}><Typography.Text type="secondary" strong>{s.entry}</Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>{t('no published scores for this benchmark')}</Typography.Text></Space>
        : <Space direction="vertical" size={2}>
          <b className="mono" style={{ fontSize: 13 }}>{s.label}</b>
          <Space size={[4, 4]} wrap>
            {s.sources.slice(0, 3).map((k) => <Tooltip key={k} title={titleOf(k)}><Tag color="geekblue" style={{ marginInlineEnd: 0, fontSize: 11 }}>{shortTitle(k)}</Tag></Tooltip>)}
            {s.sources.length > 3 && <Tooltip title={s.sources.slice(3).map(titleOf).join(', ')}><Tag style={{ marginInlineEnd: 0, fontSize: 11 }}>+{s.sources.length - 3}</Tag></Tooltip>}
          </Space>
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>{t('published as {names}', { names: s.published.join(', ') })}</Typography.Text>
          {s.formula && <Typography.Text type="secondary" style={{ fontSize: 11 }}>{t('these sources compute this benchmark differently, so your score differs: one ranking per formula')}</Typography.Text>}</Space>) },
    { title: t('Yours'), width: 70, align: 'right', render: (_, s) => <span className="tabular">{fmt(s.key === AVG ? aggregate.ours : s.uncovered ? s.value : s.ours.value)}</span> },
    { title: t('Rank'), width: 86, align: 'right', render: (_, s) => {
      if (s.uncovered) return <Typography.Text type="secondary">–</Typography.Text>;
      const rk = s.key === AVG ? aggregate : s;
      const small = rk.of - 1 < SMALL_FIELD;
      return (
        <Tooltip title={small ? t('Only {n} published models in this ranking: a good rank here says little about the field as a whole.', { n: rk.of - 1 })
          : t('rank {rank} of {of}', { rank: rk.rank, of: rk.of })}>
          {small && <WarningOutlined style={{ color: tokens.status.warning, marginRight: 4 }} />}
          <b>{rk.rank}</b><Typography.Text type="secondary"> / {rk.of}</Typography.Text></Tooltip>);
    } },
  ];
  const sessionRows = [...(hasAvg ? [{ key: AVG }] : []), ...sessions, ...uncovered.map((e) => ({ ...e, key: `none:${e.entry}`, uncovered: true }))];

  const statOf = current === AVG ? aggregate : sel;
  const beatShare = statOf ? (statOf.of > 1 ? (statOf.of - statOf.rank) / (statOf.of - 1) : null) : null;

  return (
    <>
      <PageTitle title={t('Compare with references')} sub={t('Pick one of your evaluations: see where it ranks among all published models on each of its benchmarks, and on average')} />
      <Card size="small" style={{ marginBottom: 16 }}>
        <Row gutter={[16, 12]}>
          <Col xs={24} xl={10}>
            <Typography.Text strong>{t('My evaluation')}</Typography.Text>
            <Select style={{ width: '100%', marginTop: 4 }} placeholder={t('pick a completed evaluation')} value={evaluation || undefined}
              onChange={(v) => setParam('evaluation', v)} loading={evals.loading} showSearch optionFilterProp="label"
              options={(evals.data?.items || []).map((e) => ({ value: e._id, label: `${e.name} · ${e.modelName} · ${e.suiteName}` }))} />
          </Col>
          <Col xs={24} xl={8}>
            <Typography.Text strong>{t('Published source')}</Typography.Text>
            <Select style={{ width: '100%', marginTop: 4 }} value={effSource} onChange={(v) => { setSource(v); setSession(null); }} disabled={!probe.data}
              showSearch optionFilterProp="search" popupMatchSelectWidth={false}
              options={[
                { value: '', search: 'all', label: t('All sources (settings differ between sources)') },
                { label: t('Match this evaluation'), title: 'match', options: matchingSources.map((s) => ({ value: s.key, search: s.title,
                  label: t('{title} · {n} benchmarks · {m} models', { title: s.title, n: s.nSessions, m: s.nModels }) })) },
                { label: t('No benchmark of this evaluation'), title: 'other', options: otherSources.map((s) => ({ value: s.key, search: s.title,
                  label: <Typography.Text type="secondary">{t('{title} · {m} models', { title: s.title, m: s.nModels })}</Typography.Text> })) },
              ].filter((g) => !g.options || g.options.length)} />
          </Col>
          <Col xs={24} xl={6}>
            <Typography.Text strong>{t('Reference models')}</Typography.Text>
            <div style={{ marginTop: 4 }}>
              <Space wrap size={[8, 6]}>
                <Segmented size="small" value={sizeMode} onChange={setSizeMode} options={[
                  { value: 'all', label: t('all sizes') },
                  { value: 'similar', label: <Tooltip title={isNum(guess?.sizeB) ? t('{a}B – {b}B (your model looks like ~{size}B)', { a: guess.sizeB / 2, b: guess.sizeB * 2, size: guess.sizeB }) : t('size of your model unknown')}>{t('similar size')}</Tooltip>, disabled: !isNum(guess?.sizeB) },
                  { value: 'range', label: t('range') }]} />
                <Segmented size="small" value={kind} onChange={setKind} options={[{ value: 'any', label: t('any') }, { value: 'base', label: t('base') }, { value: 'instruct', label: t('instruct') }]} />
                <Select size="small" mode="multiple" allowClear maxTagCount="responsive" style={{ minWidth: 170 }} placeholder={t('all families')}
                  value={families} onChange={setFamilies} loading={familyList.loading}
                  options={(familyList.data || []).map((f) => ({ value: f.value, label: `${f.value} (${f.count})` }))} />
                {sizeMode === 'range' && <Space size={4}>
                  <InputNumber size="small" placeholder={t('min B')} min={0} value={range.min} onChange={(v) => setRange((r) => ({ ...r, min: v }))} style={{ width: 80 }} />
                  <InputNumber size="small" placeholder={t('max B')} min={0} value={range.max} onChange={(v) => setRange((r) => ({ ...r, max: v }))} style={{ width: 80 }} />
                </Space>}
              </Space>
            </div>
          </Col>
        </Row>
        {data && (
          <Space wrap size={[8, 6]} style={{ marginTop: 12 }}>
            <Input.Search size="small" allowClear placeholder={t('model name contains')} style={{ width: 190 }}
              onSearch={(v) => setMore((m) => ({ ...m, q: v }))} onChange={(e) => !e.target.value && setMore((m) => ({ ...m, q: '' }))} />
            <Select size="small" mode="multiple" allowClear maxTagCount="responsive" style={{ minWidth: 170 }} placeholder={t('all organizations')}
              value={more.orgs} onChange={(v) => setMore((m) => ({ ...m, orgs: v }))}
              options={facets.orgs.map(([o, n]) => ({ value: o, label: `${o} (${n})` }))} />
            <Tooltip title={t('dense: every parameter works on every token; MoE (mixture of experts): only some experts per token, so the active size is smaller than the total size. Known for models with a dossier.')}>
              <Segmented size="small" value={more.arch} onChange={(v) => setMore((m) => ({ ...m, arch: v }))}
                options={[{ value: 'any', label: t('any architecture') }, { value: 'dense', label: t('dense') }, { value: 'moe', label: 'MoE' }]} /></Tooltip>
            <Select size="small" allowClear style={{ width: 150 }} placeholder={t('released any time')} value={more.releasedFrom}
              onChange={(v) => setMore((m) => ({ ...m, releasedFrom: v ?? null }))}
              options={facets.years.map((y) => ({ value: y, label: t('released {year} or later', { year: y }) }))} />
            <Select size="small" allowClear style={{ width: 160 }} placeholder={t('any context length')} value={more.minContext}
              onChange={(v) => setMore((m) => ({ ...m, minContext: v ?? null }))}
              options={CONTEXTS.map((c) => ({ value: c, label: t('context ≥ {n}K', { n: c / 1024 }) }))} />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('{n} of {total} published models', { n: facets.kept, total: facets.total })}</Typography.Text>
            {filtered && <Button size="small" type="link" onClick={resetFilters}>{t('reset filters')}</Button>}
          </Space>
        )}
      </Card>

      {!evaluation && <Empty description={t('Pick one of your completed evaluations to see where it ranks among published models.')} />}
      {error && <Alert type="error" showIcon message={error.message} />}
      {evaluation && probe.data && !matchingSources.length && (
        <Alert type="info" showIcon message={t('None of the benchmarks of this evaluation has published scores to compare with.')}
          description={t('Published scores are matched through the benchmark mapping of each source (Reference → Sources). Run a suite that covers a report, e.g. qwen3_base_report.')} />)}
      {evaluation && (loading || probe.loading) && !data && <Card loading />}
      {data && !sessions.length && (data.sessions || []).length > 0 && <Empty description={t('No reference model matches the filter.')} />}
      {data && !(data.sessions || []).length && (data.sourceInfo || []).map((src) => (
        <Card key={src.key} size="small" style={{ marginTop: 8 }} title={t('{title}: what this source publishes', { title: src.title })}>
          <Typography.Paragraph type="secondary">
            {t('None of these benchmarks can be scored from this evaluation. To compare with this source, run an evaluation whose suite contains the tasks in the right column{suite}.',
              { suite: src.suite ? t(' (eval_project suite: {suite})', { suite: src.suite }) : '' })}
          </Typography.Paragraph>
          <Table size="small" rowKey="benchmark" pagination={false} dataSource={src.benchmarks} columns={[
            { title: t('Benchmark'), render: (_, b) => <b>{b.label}</b> },
            { title: t('Setting'), dataIndex: 'setting', render: (v) => v || '–' },
            { title: t('Your evaluation needs'), render: (_, b) => (b.needs.length
              ? <Space size={[4, 4]} wrap>{b.needs.map((n) => <Tag key={n} className="mono">{n}</Tag>)}</Space>
              : <Typography.Text type="secondary">{t('no evalkit equivalent: cannot be compared')}</Typography.Text>) },
          ]} />
        </Card>))}

      {data && sessions.length > 0 && (
        <Row gutter={[16, 16]}>
          <Col xs={24} xl={8}>
            <Card size="small" title={t('Your benchmarks ({n})', { n: sessions.length + uncovered.length })}
              extra={<Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('click to switch')}</Typography.Text>}>
              <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
                {t('Each row is a benchmark of your evaluation, ranked against every published model that has it in the sources in view (blue tags). Your score is computed the way those sources compute it; a source that computes it differently gets a row of its own.')}</Typography.Paragraph>
              <Table size="small" rowKey="key" pagination={false} dataSource={sessionRows} columns={sessionColumns}
                onRow={(s) => (s.uncovered ? {} : { onClick: () => setSession(s.key), style: { cursor: 'pointer' } })}
                rowClassName={(s) => (s.key === current ? 'ant-table-row-selected' : '')} />
              {!hasAvg && sessions.length > 1 && <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginTop: 8, marginBottom: 0 }}>
                {t('No reference model has all of these benchmarks, so there is no average ranking.')}</Typography.Paragraph>}
            </Card>
          </Col>
          <Col xs={24} xl={16}>
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
              {statOf && statOf.of - 1 < SMALL_FIELD && (
                <Alert type="warning" showIcon message={t('Small field: only {n} published models in this ranking', { n: statOf.of - 1 })}
                  description={current === AVG
                    ? t('Only {n} published models have all of these benchmarks. The rank compares you with them alone, not with all models of this size.', { n: statOf.of - 1 })
                    : t('Only these published models have {benchmark} in the dashboard: {models}. A top rank here is not a top rank overall; import more sources on Reference → Sources.',
                      { benchmark: sel.label, models: sel.refs.map((r) => r.model).join(', ') })} />)}
              <Row gutter={[16, 16]}>
                <Col xs={12} md={6}><Card size="small"><Statistic title={current === AVG ? t('Your average') : t('Your score')}
                  value={fmt(current === AVG ? aggregate.ours : sel?.ours.value)} /></Card></Col>
                <Col xs={12} md={6}><Card size="small"><Statistic title={t('Rank')} value={statOf?.rank ?? '–'}
                  suffix={<Typography.Text type="secondary" style={{ fontSize: 14 }}>/ {statOf?.of}</Typography.Text>} /></Card></Col>
                <Col xs={12} md={6}><Card size="small"><Tooltip title={t('share of the reference models in this ranking you are at or above')}>
                  <Statistic title={t('You beat')} value={isNum(beatShare) ? Math.round(beatShare * 100) : '–'} suffix={isNum(beatShare) ? '%' : ''} /></Tooltip></Card></Col>
                <Col xs={12} md={6}><Card size="small"><Statistic title={current === AVG ? t('Leader average') : t('Leader')}
                  value={fmt(ranking.find((r) => !r.mine)?.value)}
                  suffix={<Typography.Text type="secondary" style={{ fontSize: 12 }}>{ranking.find((r) => !r.mine)?.model}</Typography.Text>} /></Card></Col>
              </Row>
              <Card size="small" title={current === AVG
                ? t('Average over the benchmarks in view (models with all {n})', { n: aggregate.n })
                : <Space size={6} wrap><span className="mono">{sel.label}</span><Typography.Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>
                  {t('{n} published models from {s}', { n: sel.refs.length, s: sel.sources.map(shortTitle).join(', ') })}</Typography.Text></Space>}
                extra={ranking.length > 30 && <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('top 10 and the 10 around you of {n}', { n: ranking.length })}</Typography.Text>}>
                <Chart option={option} height={Math.max(200, shown.length * 22 + 50)}
                  onEvents={{ click: (p) => { const r = shown[p.dataIndex]; if (r && !r.mine) setOpenModel(r.model); } }} />
                <Space size={12} wrap>
                  <Space size={4}><span className="swatch" style={{ background: tokens.series[0] }} /><Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('your evaluation')}</Typography.Text></Space>
                  {highlight.length > 0 && <Space size={4}><span className="swatch" style={{ background: tokens.series[1] }} /><Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('highlighted models')}</Typography.Text></Space>}
                  <Space size={4}><span className="swatch" style={{ background: tokens.muted }} /><Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('published models')}</Typography.Text></Space>
                  {current === AVG && aggregate.partial > 0 && <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {t('{n} models with only some of these benchmarks are not averaged; the benchmark rows on the left rank them.', { n: aggregate.partial })}</Typography.Text>}
                </Space>
              </Card>
              <Card size="small" title={t('Ranking')}>
                <div ref={fit.ref}><Table size="small" rowKey={(r) => r.model} dataSource={ranking} columns={columns}
                  rowClassName={(r) => (r.mine ? 'ant-table-row-selected' : '')}
                  pagination={fitPagination(fit, { current: page, onChange: setPage, hideOnSinglePage: true })} /></div>
              </Card>
            </Space>
          </Col>
        </Row>
      )}
      <ReferenceModelDrawer name={openModel} onClose={() => setOpenModel(null)} onOpen={setOpenModel}
        srcTitle={new Map((probe.data?.sources || []).map((s) => [s.key, s.title]))}
        compareLabel={highlight.includes(openModel) ? t('Highlighted in this comparison') : t('Highlight in this comparison')}
        onCompare={(n) => { setParam('models', [...new Set([...highlight, n])].join(',')); setOpenModel(null); }} />
    </>
  );
}
