import { useMemo, useState } from 'react';
import { Alert, Button, Card, Empty, Input, Modal, Radio, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { DeleteOutlined, DownloadOutlined, UndoOutlined } from '@ant-design/icons';
import { api } from '../../api.js';
import { Chart, RequestTypes, useAction } from '../../components/common.jsx';
import { chartHeight, ciBars } from '../../components/charts.js';
import { fmtCi, fmtDate, fmtDuration, fmtInt, fmtMetric, isNum, isProportion } from '../../format.js';
import { useTokens } from '../../theme.js';
import { useI18n } from '../../i18n.jsx';

function Subtasks({ entry, tasks }) {
  const { t } = useI18n();
  const tokens = useTokens();
  const h = entry.headline;
  const rows = tasks.filter((t) => t.entry === entry.entry).map((t) => {
    const r = t.rows.find((x) => x.metric === h?.metric && x.filter === h?.filter) || t.primary;
    return { ...t, row: r };
  }).sort((a, b) => (a.row?.value ?? 0) - (b.row?.value ?? 0));
  if (rows.length <= 1) {
    const only = rows[0];
    return only ? (
      <Table size="small" rowKey={(r) => `${r.metric}|${r.filter}`} pagination={false} dataSource={only.rows} columns={[
        { title: t('Metric'), dataIndex: 'metric', render: (m, r) => <Space>{m}{only.primary?.metric === m && only.primary?.filter === r.filter && <Tag color="blue">{t('headline')}</Tag>}</Space> },
        { title: t('Filter'), dataIndex: 'filter' },
        { title: t('Value'), dataIndex: 'value', align: 'right', render: (v, r) => <b className="tabular">{fmtMetric(v, r.metric)}</b> },
        { title: t('95% CI'), align: 'right', render: (_, r) => <span className="tabular">{fmtCi(r.ci95_low, r.ci95_high, r.metric)}</span> },
        { title: t('Docs'), dataIndex: 'n_evaluated', align: 'right', render: (n, r) => `${fmtInt(n)} / ${fmtInt(r.n_total)}` },
        { title: t('Shots'), dataIndex: 'num_fewshot' },
      ]} />
    ) : null;
  }
  const percent = isProportion(h?.metric);
  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      <Typography.Text type="secondary">{t('{metric} ({filter}) per subtask, lowest first. Small subtasks have wide intervals: compare only where they do not overlap.', { metric: h?.metric, filter: h?.filter })}</Typography.Text>
      <Chart height={chartHeight(rows.length, 20)} option={ciBars({ tokens, percent, name: h?.metric,
        items: rows.map((t) => ({ label: t.task.replace(`${entry.entry}_`, ''), value: t.row?.value, low: t.row?.ci95_low, high: t.row?.ci95_high, n: t.row?.n_evaluated })) })} />
    </Space>
  );
}

/** Ask for a reason and remove the results of some benchmarks (POST /evaluations/:id/exclude). */
function RemoveDialog({ ev, entries, onClose, onDone }) {
  const { t } = useI18n();
  const act = useAction();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = async () => {
    setBusy(true);
    try {
      await act(() => api.post(`/evaluations/${ev._id}/exclude`, { entries, reason }), t('{n} benchmarks removed from this evaluation', { n: entries.length }));
      onDone();
    } catch { /* message shown */ } finally { setBusy(false); }
  };
  return (
    <Modal open={entries.length > 0} title={t('Remove the results of {n} benchmarks?', { n: entries.length })} onCancel={onClose} onOk={ok}
      okText={t('Remove results')} okButtonProps={{ danger: true }} confirmLoading={busy} destroyOnClose>
      <Space direction="vertical" style={{ width: '100%' }}>
        <Space size={[4, 4]} wrap>{entries.map((e) => <Tag key={e}>{e}</Tag>)}</Space>
        <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
          {t('Their scores, subtasks and samples are deleted from the dashboard, so they no longer count in the leaderboard, comparisons, model progress and the comparison with published models. The evalkit job folder is not touched: you can restore them below the table, and a re-import skips them.')}
        </Typography.Paragraph>
        <Input.TextArea rows={2} maxLength={300} placeholder={t('reason (optional), e.g. answer extraction broken')} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Space>
    </Modal>
  );
}

export default function ResultsTab({ ev, results, onChanged }) {
  const { t } = useI18n();
  const tokens = useTokens();
  const act = useAction();
  const [view, setView] = useState('chart');
  const [selected, setSelected] = useState([]);
  const [removing, setRemoving] = useState([]);
  const entries = results?.entries || [];
  const tasks = results?.tasks || [];
  const excluded = results?.excluded || [];
  const canEdit = ev.canManage && ev.status !== 'running';
  const restore = async (names) => {
    try {
      const r = await act(() => api.post(`/evaluations/${ev._id}/restore`, { entries: names }),
        (x) => (x.note ? t('restored, but the job folder is gone: the results cannot be read again') : t('{n} benchmarks restored', { n: names.length })));
      if (r) onChanged?.();
    } catch { /* message shown */ }
  };
  const excludedCard = excluded.length > 0 && (
    <Alert type="warning" showIcon message={t('{n} benchmarks removed from this evaluation', { n: excluded.length })}
      description={(
        <Space direction="vertical" size={4} style={{ width: '100%' }}>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('They do not count anywhere (leaderboard, comparisons, progress, published-score comparison) and re-imports skip them.')}</Typography.Text>
          {excluded.map((x) => (
            <Space key={x.entry} wrap size={8}>
              <Tag>{x.entry}</Tag>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>{[x.reason, x.byName, x.at ? fmtDate(x.at) : null].filter(Boolean).join(' · ')}</Typography.Text>
              {canEdit && <Button size="small" icon={<UndoOutlined />} onClick={() => restore([x.entry])}>{t('Restore')}</Button>}
            </Space>))}
        </Space>)} />
  );
  const chartItems = useMemo(() => entries.filter((e) => e.headline && isProportion(e.headline.metric) && e.headline.higher_is_better !== false)
    .map((e) => ({ label: e.entry, value: e.headline.value, low: e.headline.ci95_low, high: e.headline.ci95_high, n: e.headline.n_evaluated,
      extra: `${e.headline.metric} (${e.headline.filter})${e.complete ? '' : ` · ${t('{done}/{total} subtasks', { done: e.nDone, total: e.nSubtasks })}`}` })), [entries, t]);
  const others = entries.filter((e) => e.headline && !(isProportion(e.headline.metric) && e.headline.higher_is_better !== false));

  if (!entries.length) {
    return (
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <Empty description={ev.status === 'running' ? t('Results appear here as soon as the first dataset is finished') : t('No results stored')} />
        {excludedCard}
      </Space>);
  }
  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card size="small" title={t('Benchmarks: headline score with 95% interval')}
        extra={<Space>
          <Radio.Group size="small" optionType="button" value={view} onChange={(e) => setView(e.target.value)} options={[{ value: 'chart', label: t('chart') }, { value: 'table', label: t('table') }]} />
          <Button size="small" icon={<DownloadOutlined />} href={`/api/evaluations/${ev._id}/export?format=csv`}>CSV</Button>
          <Button size="small" icon={<DownloadOutlined />} href={`/api/evaluations/${ev._id}/export?format=json`}>JSON</Button>
        </Space>}>
        {view === 'chart' && chartItems.length > 0 && <Chart height={chartHeight(chartItems.length)} option={ciBars({ items: chartItems, tokens, name: t('score (%)') })} />}
        {view === 'chart' && others.length > 0 && (
          <Typography.Paragraph type="secondary" style={{ marginTop: 8 }}>
            {t('Not shown in the chart (not a 0-100 score): {list}', { list: others.map((e) => `${e.entry} ${e.headline.metric} = ${fmtMetric(e.headline.value, e.headline.metric)}`).join(' · ') })}
          </Typography.Paragraph>)}
        {view === 'table' && <Typography.Text type="secondary">{t('Expand a row below for every metric and the subtasks.')}</Typography.Text>}
      </Card>
      {canEdit && (
        <Space wrap>
          <Button icon={<DeleteOutlined />} danger disabled={!selected.length} onClick={() => setRemoving(selected)}>
            {t('Remove results of {n} selected', { n: selected.length })}</Button>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('Tick benchmarks with wrong results (e.g. broken answer extraction) to leave them out of every comparison.')}</Typography.Text>
        </Space>)}
      <Table size="small" rowKey="entry" dataSource={entries} pagination={false}
        rowSelection={canEdit ? { selectedRowKeys: selected, onChange: setSelected } : undefined}
        expandable={{ expandedRowRender: (e) => <Subtasks entry={e} tasks={tasks} /> }}
        columns={[
          { title: t('Benchmark'), dataIndex: 'entry', render: (n, e) => <Space><b>{n}</b>{!e.complete && <Tooltip title={t('numbers change until every subtask is finished')}><Tag color="warning">{e.nDone}/{e.nSubtasks}</Tag></Tooltip>}</Space> },
          { title: t('Type'), dataIndex: 'requestTypes', render: (t) => <RequestTypes types={t} /> },
          { title: t('Metric'), responsive: ['md'], render: (_, e) => <span className="mono">{e.headline?.metric} · {e.headline?.filter}</span> },
          { title: t('Score'), align: 'right', sorter: (a, b) => (a.headline?.value ?? 0) - (b.headline?.value ?? 0),
            render: (_, e) => <b className="tabular">{fmtMetric(e.headline?.value, e.headline?.metric)}</b> },
          { title: '± (95%)', align: 'right', render: (_, e) => (isNum(e.headline?.stderr) ? <span className="tabular">{fmtMetric(1.96 * e.headline.stderr, e.headline.metric)}</span> : '–') },
          { title: t('95% CI'), align: 'right', responsive: ['xl'], render: (_, e) => <span className="tabular">{fmtCi(e.headline?.ci95_low, e.headline?.ci95_high, e.headline?.metric)}</span> },
          { title: t('Docs'), align: 'right', responsive: ['lg'], render: (_, e) => <span className="tabular">{fmtInt(e.headline?.n_evaluated)}</span> },
          { title: t('Subtasks'), dataIndex: 'nSubtasks', align: 'right' },
          { title: t('Time'), align: 'right', responsive: ['lg'], render: (_, e) => fmtDuration(tasks.filter((t) => t.entry === e.entry).reduce((s, t) => s + (t.durationS || 0), 0)) },
          ...(canEdit ? [{ title: '', width: 48, render: (_, e) => (
            <Tooltip title={t('Remove these results')}><Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label={t('Remove these results')}
              onClick={() => setRemoving([e.entry])} /></Tooltip>) }] : []),
        ]} />
      {excludedCard}
      <RemoveDialog ev={ev} entries={removing} onClose={() => setRemoving([])}
        onDone={() => { setRemoving([]); setSelected([]); onChanged?.(); }} />
    </Space>
  );
}
