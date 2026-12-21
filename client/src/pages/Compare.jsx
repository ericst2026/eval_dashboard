import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, Card, Col, Empty, Radio, Row, Select, Space, Statistic, Switch, Table, Tag, Tooltip, Typography } from 'antd';
import { ArrowDownOutlined, ArrowUpOutlined, MinusOutlined, QuestionOutlined } from '@ant-design/icons';
import { Chart, ColumnPager, PageTitle, useApi, useColumnPager } from '../components/common.jsx';
import { chartHeight, dotCi, forest } from '../components/charts.js';
import { seriesColor, useTokens } from '../theme.js';
import { fmtDate, fmtDiff, fmtMetric, fmtP, isNum, jobTimeLabel } from '../format.js';
import { useI18n } from '../i18n.jsx';

const MAX = 8; // categorical palette size: never generate a 9th hue

function Direction({ d, holm }) {
  const { t } = useI18n();
  const tokens = useTokens();
  if (!d) return '–';
  const map = {
    better: [<ArrowUpOutlined key="i" style={{ color: tokens.status.good }} />, t('better')],
    worse: [<ArrowDownOutlined key="i" style={{ color: tokens.status.critical }} />, t('worse')],
    same: [<MinusOutlined key="i" />, t('no clear difference')],
    untestable: [<QuestionOutlined key="i" />, t('not testable')],
  };
  const [icon, label] = map[d.direction] || map.untestable;
  return <Space size={4}>{icon}<span>{label}</span>{['better', 'worse'].includes(d.direction) && holm === false && <Tooltip title={t('not significant after Holm correction for multiple comparisons')}><Tag>{t('not after Holm')}</Tag></Tooltip>}</Space>;
}

export default function Compare() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const tokens = useTokens();
  const ids = (params.get('ids') || '').split(',').filter(Boolean).slice(0, MAX);
  const level = params.get('entry') ? 'task' : 'entry';
  const entry = params.get('entry') || '';
  const paired = params.get('paired') !== 'false';
  const evals = useApi('/evaluations', { status: 'completed,error,running', pageSize: 500 });
  const { data, loading, error } = useApi(ids.length >= 2 ? '/analysis/compare' : null, { ids, level, entry: entry || undefined, paired: paired ? undefined : 'false' });
  // one column per compared evaluation (value, difference, verdict, p); paged instead of scrolling sideways
  const pager = useColumnPager(Math.max(0, (data?.evaluations?.length || 1) - 1), { reserve: 340, colWidth: 175 });
  const set = (k, v) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n); };

  const options = useMemo(() => (evals.data?.items || []).map((e) => ({ value: e._id,
    label: `${e.name} — ${e.modelName} · ${e.suiteName} · ${e.subset} · ${fmtDate(e.createdAt)}` })), [evals.data]);
  const nameOf = (i) => (data?.evaluations?.[i] ? `${i === 0 ? '◆ ' : ''}${data.evaluations[i].modelName} · ${(data.evaluations[i].jobId && jobTimeLabel(data.evaluations[i].jobId)) || data.evaluations[i].name}` : '');
  const rows = data?.rows || [];
  const percent = rows.every((r) => r.proportion);
  const chartRows = rows.filter((r) => r.proportion);

  return (
    <>
      <PageTitle title={t('Compare evaluations')} sub={t('The first evaluation is the baseline. Differences use paired tests (exact McNemar) when both scored the same documents, else unpaired; Holm-corrected.')} />
      <Space direction="vertical" style={{ width: '100%', marginBottom: 12 }}>
        <Select mode="multiple" style={{ width: '100%' }} placeholder={t('pick 2 to 8 evaluations; the first is the baseline')} value={ids}
          onChange={(v) => set('ids', v.slice(0, MAX).join(','))} options={options} optionFilterProp="label" loading={evals.loading} maxCount={MAX} />
        <Space wrap>
          <Radio.Group optionType="button" value={level === 'task' ? 'task' : 'entry'} onChange={(e) => (e.target.value === 'entry' ? set('entry', '') : null)}
            options={[{ value: 'entry', label: t('benchmarks') }, { value: 'task', label: t('subtasks of…'), disabled: !entry }]} />
          {data && level === 'entry' && <Select allowClear placeholder={t('drill into a benchmark')} style={{ width: 240 }} value={entry || undefined}
            onChange={(v) => set('entry', v)} options={rows.map((r) => ({ value: r.key }))} />}
          {entry && <Tag closable color="blue" onClose={() => set('entry', '')}>{t('subtasks of {entry}', { entry })}</Tag>}
          <Space><Switch checked={paired} onChange={(v) => set('paired', v ? '' : 'false')} /><Typography.Text>{t('paired tests when possible')}</Typography.Text></Space>
        </Space>
      </Space>
      {ids.length < 2 && <Empty description={t('Pick at least two evaluations (or select rows on the Evaluations page and press Compare)')} />}
      {error && <Alert type="error" showIcon message={error.message} />}
      {data && (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Row gutter={[16, 16]}>
            {data.summary.map((s, i) => (
              <Col key={s.evaluationId} xs={24} md={12} xl={8}>
                <Card size="small" title={<Space><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: seriesColor(tokens, i + 1) }} />
                  <Link to={`/evaluations/${s.evaluationId}`}>{nameOf(i + 1)}</Link></Space>}>
                  <Row gutter={8}>
                    <Col span={6}><Statistic title={t('better')} value={s.better} suffix={<Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('({n} Holm)', { n: s.betterHolm })}</Typography.Text>} /></Col>
                    <Col span={6}><Statistic title={t('worse')} value={s.worse} suffix={<Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('({n} Holm)', { n: s.worseHolm })}</Typography.Text>} /></Col>
                    <Col span={6}><Statistic title={t('same')} value={s.same} /></Col>
                    <Col span={6}><Statistic title={t('mean Δ')} value={isNum(s.meanDiff) ? fmtDiff(s.meanDiff, 'acc', 1) : '–'} /></Col>
                  </Row>
                </Card>
              </Col>
            ))}
          </Row>
          {chartRows.length > 0 && (
            <Card size="small" title={t('Scores with 95% intervals (◆ = baseline)')} loading={loading}>
              <Chart height={chartHeight(chartRows.length, 20 + 6 * ids.length)} option={dotCi({
                tokens, percent: true, categories: chartRows.map((r) => r.key),
                series: data.evaluations.map((_, i) => ({ name: nameOf(i), color: seriesColor(tokens, i),
                  points: chartRows.map((r) => ({ value: r.values[i]?.value, low: r.values[i]?.ci95_low, high: r.values[i]?.ci95_high, n: r.values[i]?.n })) })),
              })} />
            </Card>
          )}
          <Row gutter={[16, 16]}>
            {data.evaluations.slice(1).map((_, j) => {
              const fr = rows.map((r) => ({ r, d: r.diffs[j] })).filter((x) => x.d && x.r.proportion === percent);
              if (!fr.length) return null;
              return (
                <Col key={j} xs={24} xl={data.evaluations.length > 2 ? 12 : 24}>
                  <Card size="small" title={t('Difference: {name} − baseline', { name: nameOf(j + 1) })}>
                    <Chart height={chartHeight(fr.length, 22)} option={forest({ tokens, percent, rows: fr.map(({ r, d }) => ({
                      label: r.key, diff: d.diff, low: d.ci95_low, high: d.ci95_high, p: d.p_value, method: d.method, direction: d.direction,
                      directionLabel: d.direction === 'better' ? t('better than baseline') : d.direction === 'worse' ? t('worse than baseline') : d.direction === 'same' ? t('no clear difference') : t('not testable') })) })} />
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('Green = significantly better, red = significantly worse (p < 0.05), gray = no clear difference. Intervals crossing 0 are not significant.')}</Typography.Text>
                  </Card>
                </Col>
              );
            })}
          </Row>
          <div ref={pager.ref}>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}><ColumnPager pager={pager} noun={t('Evaluations')} /></div>
          <Table size="small" rowKey="key" dataSource={rows} pagination={false} columns={[
            { title: level === 'task' ? t('Subtask') : t('Benchmark'), dataIndex: 'key', render: (k, r) => (
              <Space direction="vertical" size={0}>
                {level === 'entry' ? <a onClick={() => set('entry', k)}><b>{k}</b></a> : <b>{k}</b>}
                <Typography.Text type="secondary" className="mono" style={{ fontSize: 11 }}>{r.metric} · {r.filter}</Typography.Text>
              </Space>) },
            { title: <Tooltip title={nameOf(0)}><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: seriesColor(tokens, 0), marginRight: 4 }} />{t('baseline')}</Tooltip>,
              width: 110, align: 'right', render: (_, r) => <span className="tabular">{fmtMetric(r.values[0]?.value, r.metric)}</span> },
            ...data.evaluations.slice(1).map((_, j) => j).slice(pager.start, pager.end).map((j) => ({
              title: <Tooltip title={nameOf(j + 1)}><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: seriesColor(tokens, j + 1), marginRight: 4 }} />#{j + 2}</Tooltip>,
              key: `e${j}`, width: 175, align: 'right', render: (_, r) => {
                const d = r.diffs[j];
                return (
                  <Space direction="vertical" size={0} style={{ alignItems: 'flex-end' }}>
                    <span className="tabular">{fmtMetric(r.values[j + 1]?.value, r.metric)}</span>
                    <Space size={4}><b className="tabular">{fmtDiff(d?.diff, r.metric)}</b><Direction d={d} holm={d?.significant_holm} /></Space>
                    <Tooltip title={<>{d?.method}{d?.contingency && <><br />{t('both right {both}, only baseline {onlyA}, only #{n} {onlyB}, neither {neither}', { both: d.contingency.both, onlyA: d.contingency.onlyA, n: j + 2, onlyB: d.contingency.onlyB, neither: d.contingency.neither })}</>}</>}>
                      <Typography.Text type="secondary" style={{ fontSize: 11 }}>p {fmtP(d?.p_value)}{d?.method?.startsWith('paired') ? ` · ${t('paired')}` : ''}</Typography.Text>
                    </Tooltip>
                  </Space>);
              },
            })),
          ]} />
          </div>
        </Space>
      )}
    </>
  );
}
