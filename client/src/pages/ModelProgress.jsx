import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Button, Card, Col, Empty, Input, InputNumber, Modal, Row, Segmented, Select, Space, Statistic, Table, Tag, Tooltip, Typography,
} from 'antd';
import { EditOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { AiPanel, InsightList } from '../components/analysisPanels.jsx';
import { Chart, ColumnPager, PageTitle, useAction, useApi, useColumnPager } from '../components/common.jsx';
import ProgressOverview from '../components/ProgressOverview.jsx';
import TrainingReportPanel from '../components/TrainingReportPanel.jsx';
import { cpLabel, fmtDate, isNum } from '../format.js';
import { useI18n } from '../i18n.jsx';
import { categoryAxis, seqCell, useThemeMode, valueAxis } from '../theme.js';

const f1 = (v) => (isNum(v) ? v.toFixed(1) : '–');
export { cpLabel };
const shortName = (e, i) => cpLabel(e) || `#${i + 1}`;

export default function ModelProgress() {
  const { t } = useI18n();
  const { tokens, mode } = useThemeMode();
  const [params, setParams] = useSearchParams();
  const set = (k, v) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }); };
  const model = params.get('model') || '';
  const suiteParam = params.get('suite');
  const models = useApi('/analysis/progress/models');
  useEffect(() => { if (!model && models.data?.length) set('model', (models.data.find((m) => m.nEvaluations > 1) || models.data[0]).model); }, [models.data]); // eslint-disable-line
  const probe = useApi(model ? '/analysis/progress' : null, { model, references: 'false' });
  // default suite: the one this model was evaluated with most (like-for-like comparisons)
  const suite = suiteParam === '__all' ? '' : (suiteParam || probe.data?.suites?.[0]?.suite || '');
  const { data, loading, reload } = useApi(model && probe.data ? '/analysis/progress' : null, { model, suite: suite || undefined });
  const [xMode, setXMode] = useState('order');
  const [picked, setPicked] = useState(null);
  const [pair, setPair] = useState([null, null]);
  const [editing, setEditing] = useState(false);

  const evs = data?.evaluations || [];
  const benches = data?.benchmarks || [];
  const allSteps = evs.length > 0 && evs.every((e) => isNum(e.checkpoint?.step));
  useEffect(() => { setPicked(null); setPair([null, null]); }, [model, suite]);
  // default lines: core benchmarks (present in at least half of the evaluations), at most 8
  const defaultPick = useMemo(() => (data?.commonBenchmarks || benches.map((b) => b.entry)).slice(0, 8), [data]); // eslint-disable-line
  const chosen = picked || defaultPick;
  const color = (entry) => tokens.series[Math.max(0, chosen.indexOf(entry)) % tokens.series.length];

  const xOf = (e, i) => (xMode === 'step' && allSteps ? e.checkpoint.step : xMode === 'date' ? new Date(e.date).getTime() : i + 1);
  const lineOption = {
    grid: { left: 24, right: 24, top: 40, bottom: 44, containLabel: true },
    legend: { data: [...chosen, t('mean (core benchmarks)')], type: 'scroll' },
    tooltip: { trigger: 'axis', valueFormatter: (v) => f1(v) },
    xAxis: xMode === 'order'
      ? categoryAxis(tokens, evs.map((e, i) => shortName(e, i)), { name: t('evaluations in training order'), nameLocation: 'middle', nameGap: 30 })
      : valueAxis(tokens, { type: xMode === 'date' ? 'time' : 'value', name: xMode === 'step' ? t('training step') : t('date'), nameLocation: 'middle', nameGap: 30, scale: true }),
    yAxis: valueAxis(tokens, { name: t('score'), nameLocation: 'middle', nameGap: 34, scale: true }),
    series: [
      ...chosen.map((entry) => {
        const b = benches.find((x) => x.entry === entry);
        return { name: entry, type: 'line', showSymbol: true, symbol: 'circle', symbolSize: 8, connectNulls: true, lineStyle: { width: 2 }, itemStyle: { color: color(entry) },
          data: evs.map((e, i) => { const v = b?.values[String(e._id)]?.value; return xMode === 'order' ? (isNum(v) ? v : null) : [xOf(e, i), isNum(v) ? v : null]; }) };
      }),
      { name: t('mean (core benchmarks)'), type: 'line', symbol: 'circle', symbolSize: 9, connectNulls: true, lineStyle: { width: 3, type: 'dashed' }, itemStyle: { color: tokens.text }, z: 5,
        data: evs.map((e, i) => (xMode === 'order' ? e.meanCommon : [xOf(e, i), e.meanCommon])) },
    ],
  };

  // "what changed": evaluation A -> B (default: previous substantial -> latest substantial)
  const full = evs.filter((e) => e.coverage >= 0.5 || !(data?.commonBenchmarks || []).length);
  const aId = pair[0] || (full.length > 1 ? String(full[full.length - 2]._id) : null);
  const bId = pair[1] || (full.length ? String(full[full.length - 1]._id) : null);
  const diffs = benches.map((b) => {
    const a = b.values[aId]; const c = b.values[bId];
    if (!isNum(a?.value) || !isNum(c?.value)) return null;
    const d = c.value - a.value;
    const s = isNum(a.stderr) && isNum(c.stderr) ? Math.sqrt(a.stderr ** 2 + c.stderr ** 2) : null;
    const sig = isNum(s) && s > 0 ? Math.abs(d) > 1.96 * s : null;
    const good = b.higherIsBetter ? d > 0 : d < 0;
    return { entry: b.entry, d, sig, good, a: a.value, b: c.value };
  }).filter(Boolean).sort((x, y) => y.d - x.d);
  const barOption = {
    grid: { left: 8, right: 40, top: 10, bottom: 24, containLabel: true },
    legend: false,
    tooltip: { trigger: 'item', formatter: (p) => { const r = diffs[p.dataIndex]; return `<b>${r.entry}</b><br/>${f1(r.a)} → ${f1(r.b)} (${r.d >= 0 ? '+' : ''}${f1(r.d)})<br/>${r.sig === true ? t('significant (outside the 95% interval)') : r.sig === false ? t('within noise') : t('no interval available')}`; } },
    xAxis: valueAxis(tokens, { name: t('change (points)'), nameLocation: 'middle', nameGap: 24 }),
    yAxis: categoryAxis(tokens, diffs.map((r) => r.entry), { inverse: true, axisLabel: { color: tokens.text, fontSize: 11, width: 200, overflow: 'truncate' } }),
    series: [{ type: 'bar', barWidth: 12, data: diffs.map((r) => ({ value: r.d,
      itemStyle: { color: r.sig === false || (r.sig === null && Math.abs(r.d) < 2) ? tokens.muted : r.good ? tokens.status.good : tokens.status.critical,
        borderRadius: r.d >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4] } })),
    label: { show: true, position: 'right', fontSize: 11, color: tokens.text, formatter: (p) => `${p.value >= 0 ? '+' : ''}${f1(p.value)}` } }],
  };

  const latest = full[full.length - 1];
  const first = full[0];
  const best = [...evs].filter((e) => isNum(e.meanCommon)).sort((x, y) => y.meanCommon - x.meanCommon)[0];
  const pager = useColumnPager(evs.length, { reserve: 260, colWidth: 110 });

  return (
    <>
      <PageTitle title={t('Model progress')} sub={t('One model across its evaluations (training checkpoints): what improved, what regressed, what to do next')}
        extra={evs.length > 0 && <Button icon={<EditOutlined />} onClick={() => setEditing(true)}>{t('Checkpoints')}</Button>} />
      <Space wrap style={{ marginBottom: 12 }}>
        <Select showSearch style={{ minWidth: 240 }} placeholder={t('model')} value={model || undefined} onChange={(v) => { const n = new URLSearchParams(); n.set('model', v); setParams(n); }}
          loading={models.loading} options={(models.data || []).map((m) => ({ value: m.model, label: `${m.model} (${m.nEvaluations})` }))} />
        <Select style={{ minWidth: 240 }} value={suiteParam === '__all' ? '__all' : suite || undefined} placeholder={t('suite')} onChange={(v) => set('suite', v)}
          options={[...(probe.data?.suites || []).map((s) => ({ value: s.suite, label: `${s.suite} (${s.n})` })), { value: '__all', label: t('all suites') }]} />
        <Segmented value={xMode} onChange={setXMode} options={[{ value: 'order', label: t('order') }, { value: 'step', label: t('training step'), disabled: !allSteps }, { value: 'date', label: t('date') }]} />
      </Space>
      {!model ? <Empty description={t('No completed evaluations yet')} /> : loading && !data ? <Card loading /> : !evs.length ? <Empty description={t('No completed evaluations of this model')} /> : (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          {!allSteps && evs.length > 1 && (
            <Typography.Text type="secondary">{t('Tip: give each evaluation a checkpoint label and training step ("Checkpoints" button) to order them by training progress.')}</Typography.Text>)}
          <Row gutter={[16, 16]}>
            <Col xs={12} lg={6}><Card size="small"><Statistic title={t('Evaluations')} value={evs.length} /></Card></Col>
            <Col xs={12} lg={6}><Card size="small"><Statistic title={t('Benchmarks')} value={benches.length} suffix={<Typography.Text type="secondary" style={{ fontSize: 13 }}>{t('{n} core', { n: (data.commonBenchmarks || []).length })}</Typography.Text>} /></Card></Col>
            <Col xs={12} lg={6}><Card size="small"><Statistic title={t('Latest mean (core)')} value={latest?.meanCommon ?? '–'} precision={1}
              suffix={isNum(latest?.meanCommon) && isNum(first?.meanCommon) && latest !== first
                ? <Typography.Text type={latest.meanCommon >= first.meanCommon ? 'success' : 'danger'} style={{ fontSize: 14 }}>{latest.meanCommon >= first.meanCommon ? '+' : ''}{f1(latest.meanCommon - first.meanCommon)}</Typography.Text> : null} /></Card></Col>
            <Col xs={12} lg={6}><Card size="small"><Statistic title={t('Best evaluation')} value={best ? f1(best.meanCommon) : '–'}
              suffix={best && <Typography.Text type="secondary" style={{ fontSize: 13 }}>{shortName(best, evs.indexOf(best))}</Typography.Text>} /></Card></Col>
          </Row>
          <Card size="small" title={t('Scores over checkpoints')}
            extra={<Select mode="multiple" maxCount={8} size="small" style={{ minWidth: 260, maxWidth: 520 }} value={chosen} onChange={setPicked} maxTagCount="responsive"
              placeholder={t('benchmarks (up to 8)')} options={benches.map((b) => ({ value: b.entry, label: b.entry }))} />}>
            <Chart option={lineOption} height={380} />
          </Card>
          <Row gutter={[16, 16]}>
            <Col xs={24} xl={12}>
              <Card size="small" title={t('What changed')} extra={evs.length < 2 ? null : <Space size={4} wrap>
                <Select size="small" style={{ width: 150 }} value={aId} onChange={(v) => setPair([v, pair[1]])} options={evs.map((e, i) => ({ value: String(e._id), label: shortName(e, i) }))} />
                <span>→</span>
                <Select size="small" style={{ width: 150 }} value={bId} onChange={(v) => setPair([pair[0], v])} options={evs.map((e, i) => ({ value: String(e._id), label: shortName(e, i) }))} />
              </Space>}>
                {evs.length < 2 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('Needs at least two evaluations of this model. Evaluate another checkpoint with the same suite.')} />
                  : diffs.length ? <Chart option={barOption} height={Math.max(180, diffs.length * 24 + 50)} /> : <Empty description={t('These two evaluations share no benchmark')} />}
                <Space size={12} wrap style={{ marginTop: 4 }}>
                  <Space size={4}><span className="swatch" style={{ background: tokens.status.good }} /><Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('better (significant)')}</Typography.Text></Space>
                  <Space size={4}><span className="swatch" style={{ background: tokens.status.critical }} /><Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('worse (significant)')}</Typography.Text></Space>
                  <Space size={4}><span className="swatch" style={{ background: tokens.muted }} /><Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('within noise')}</Typography.Text></Space>
                </Space>
              </Card>
            </Col>
            <Col xs={24} xl={12}><InsightList insights={data.insights} /></Col>
          </Row>
          <Card size="small" title={t('All scores')} extra={<ColumnPager pager={pager} noun={t('Evaluations')} />}>
            <div ref={pager.ref}>
              <ScoreTable evs={evs.slice(pager.start, pager.end)} allEvs={evs} benches={benches} tokens={tokens} mode={mode} t={t} />
            </div>
          </Card>
          <TrainingReportPanel model={model} suite={suite || undefined} />
          <AiPanel scope="model" keyName={model} suite={suite || undefined} />
        </Space>
      )}
      <div style={{ marginTop: 16 }}><ProgressOverview title={t('All models: training overview')} /></div>
      <CheckpointEditor open={editing} evs={evs} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />
    </>
  );
}

function ScoreTable({ evs, allEvs, benches, tokens, mode, t }) {
  const columns = [
    { title: t('Benchmark'), dataIndex: 'entry', width: 220, render: (n, b) => <Space direction="vertical" size={0}><b>{n}</b>
      <Typography.Text type="secondary" style={{ fontSize: 11 }}>{b.metric}{b.higherIsBetter ? '' : ` (${t('lower is better')})`}</Typography.Text></Space> },
    ...evs.map((e) => {
      const i = allEvs.indexOf(e);
      const prev = allEvs[i - 1];
      return {
        title: <Tooltip title={`${e.name} · ${fmtDate(e.date)}`}><Link to={`/evaluations/${e._id}?tab=results`}>{shortName(e, i)}</Link></Tooltip>, key: String(e._id), width: 110, align: 'right',
        onCell: (b) => {
          const vals = Object.values(b.values).map((v) => v.value).filter(isNum);
          const v = b.values[String(e._id)]?.value;
          const lo = Math.min(...vals); const hi = Math.max(...vals);
          const c = isNum(v) && hi > lo ? seqCell(tokens, 0.1 + ((b.higherIsBetter ? v - lo : hi - v) / (hi - lo)) * 0.7, mode) : null;
          return c ? { style: { background: c.bg, color: c.fg } } : {};
        },
        render: (_, b) => {
          const v = b.values[String(e._id)];
          if (!isNum(v?.value)) return <Typography.Text type="secondary">–</Typography.Text>;
          const p = prev && b.values[String(prev._id)];
          const d = isNum(p?.value) ? v.value - p.value : null;
          return (<Tooltip title={isNum(v.stderr) ? `±${f1(1.96 * v.stderr)} (95%)` : null}>
            <span className="tabular">{f1(v.value)}</span>
            {isNum(d) && Math.abs(d) >= 0.05 && <div style={{ fontSize: 11, opacity: 0.85 }}>{d >= 0 ? '▲' : '▼'} {f1(Math.abs(d))}</div>}
          </Tooltip>);
        },
      };
    }),
  ];
  return <Table size="small" rowKey="entry" pagination={false} dataSource={benches} columns={columns} />;
}

/** Give evaluations a checkpoint label and training step (only your own evaluations can be changed). */
function CheckpointEditor({ open, evs, onClose, onSaved }) {
  const { t } = useI18n();
  const act = useAction();
  const [rows, setRows] = useState({});
  useEffect(() => { if (open) setRows(Object.fromEntries(evs.map((e) => [String(e._id), { label: e.checkpoint?.label || '', step: e.checkpoint?.step ?? null }]))); }, [open, evs]);
  const save = async () => {
    const changed = evs.filter((e) => {
      const r = rows[String(e._id)];
      return r && (r.label !== (e.checkpoint?.label || '') || (r.step ?? null) !== (e.checkpoint?.step ?? null));
    });
    let failed = 0;
    for (const e of changed) {
      const r = rows[String(e._id)];
      try { await act(() => api.patch(`/evaluations/${e._id}`, { checkpoint: { label: r.label || null, step: r.step } })); } catch { failed += 1; }
    }
    if (!failed) onSaved();
  };
  return (
    <Modal open={open} onCancel={onClose} onOk={save} okText={t('Save')} title={t('Checkpoints')} width={Math.min(820, window.innerWidth - 32)}>
      <Typography.Paragraph type="secondary">{t('Label each evaluation with the training stage it measured. With a step on every evaluation, the charts can use training steps as the x-axis.')}</Typography.Paragraph>
      <Table size="small" rowKey={(e) => String(e._id)} pagination={false} dataSource={evs} columns={[
        { title: t('Evaluation'), render: (_, e) => <Space direction="vertical" size={0}><b style={{ overflowWrap: 'anywhere' }}>{e.name}</b>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>{fmtDate(e.date)} · {e.suiteName}</Typography.Text></Space> },
        { title: t('Checkpoint label'), width: 200, render: (_, e) => <Input size="small" placeholder="step 20k / SFT epoch 2" value={rows[String(e._id)]?.label}
          onChange={(ev) => setRows((r) => ({ ...r, [String(e._id)]: { ...r[String(e._id)], label: ev.target.value } }))} /> },
        { title: t('Training step'), width: 140, render: (_, e) => <InputNumber size="small" style={{ width: '100%' }} placeholder="20000" value={rows[String(e._id)]?.step}
          onChange={(v) => setRows((r) => ({ ...r, [String(e._id)]: { ...r[String(e._id)], step: v } }))} /> },
      ]} />
    </Modal>
  );
}
