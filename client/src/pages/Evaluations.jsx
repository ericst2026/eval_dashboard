import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Input, Popconfirm, Segmented, Select, Space, Table, Tag, Tooltip, Typography } from 'antd';
import {
  CaretRightOutlined, CopyOutlined, DeleteOutlined, DiffOutlined, ExperimentOutlined, RedoOutlined, StopOutlined, ThunderboltOutlined,
} from '@ant-design/icons';
import { api } from '../api.js';
import { EvalProgress, fitPagination, PageTitle, StatusTag, useAction, useApi, useFitPageSize, Visibility } from '../components/common.jsx';
import CopyEvaluationDialog from '../components/CopyEvaluationDialog.jsx';
import { RunSlotsButton } from '../components/RunSlots.jsx';
import { cpLabel, elapsed, fmtDate, fmtDuration, fmtMetric } from '../format.js';
import { useSocketEvent } from '../socket.js';
import { useI18n } from '../i18n.jsx';
import { useAuth } from '../auth.jsx';

export function EvalActions({ ev, onChange, size = 'small' }) {
  const { t } = useI18n();
  const act = useAction();
  const navigate = useNavigate();
  const [copying, setCopying] = useState(null);
  const { can } = useAuth();
  const run = (fn, msg) => act(fn, msg).then(onChange).catch(() => {});
  // stop / unqueue: the owner, admins and users with the `operate` permission (public ones);
  // start / resume / run again: the same, with the `run` permission. Live updates carry no flags: the server decides then.
  const operate = (ev.canOperate ?? ev.canManage) !== false;
  const manage = operate && can('run');
  const running = ev.status === 'running';
  return (
    <Space size={4} wrap>
      {manage && ev.status === 'pending' && !ev.queued && <Button size={size} type="primary" icon={<CaretRightOutlined />}
        onClick={() => run(() => api.post(`/evaluations/${ev._id}/start`), t('started'))}>{t('Start')}</Button>}
      {operate && (running || (ev.status === 'pending' && ev.queued)) && !(running && ev.cancelRequested) && (
        <Popconfirm title={running ? t('Stop main.py? Finished tasks are kept; you can resume later.') : t('Take it out of the queue?')}
          onConfirm={() => run(() => api.post(`/evaluations/${ev._id}/cancel`), t('stopping'))}>
          <Button size={size} danger icon={<StopOutlined />}>{running ? t('Stop') : t('Unqueue')}</Button></Popconfirm>)}
      {operate && running && ev.cancelRequested && (
        <Popconfirm title={t('Force stop?')} description={<div style={{ maxWidth: 300 }}>{t('Kills main.py and its child processes and frees the run slot at once. The evaluation is marked as stopped; finished tasks can be read again from the job folder or continued with Resume.')}</div>}
          okButtonProps={{ danger: true }} onConfirm={() => run(() => api.post(`/evaluations/${ev._id}/force-stop`), t('force-stopped; the run slot is free'))}>
          <Tooltip title={t('Stop was requested, but main.py is still running')}><Button size={size} danger icon={<ThunderboltOutlined />}>{t('Force stop')}</Button></Tooltip></Popconfirm>)}
      {manage && ev.status === 'error' && ev.jobId && ev.origin !== 'imported' && <Tooltip title={<div style={{ maxWidth: 340 }}>{t('Continue the evalkit job: finished tasks are skipped, cached requests reused.')} {t("It uses the model's current connection settings (URLs, timeout, concurrency, retries). Settings that change the answers (generation settings, chat template, max length, model path) must be as when the job started; to change those, use Run again.")}</div>}>
        <Button size={size} icon={<RedoOutlined />} onClick={() => run(() => api.post(`/evaluations/${ev._id}/resume`), t('resuming'))}>{t('Resume')}</Button></Tooltip>}
      {manage && ev.status === 'error' && ev.origin !== 'imported' && (
        <Popconfirm title={t('Run this evaluation again from the start?')}
          description={<div style={{ maxWidth: 320 }}>{t('Its results so far are replaced by the new run (the old evalkit job folder is kept). To continue the old job instead, use Resume; to keep these results, use Copy.')}</div>}
          onConfirm={() => run(() => api.post(`/evaluations/${ev._id}/rerun`), t('started again'))}>
          <Button size={size} icon={<ExperimentOutlined />}>{t('Run again')}</Button></Popconfirm>)}
      {ev.origin !== 'reference' && can('run') && <Tooltip title={t('New evaluation with the same suite and options')}>
        <Button size={size} icon={<CopyOutlined />} onClick={() => setCopying(ev)}>{t('Copy')}</Button></Tooltip>}
      <CopyEvaluationDialog ev={copying} onClose={() => setCopying(null)} onCopied={(c) => navigate(`/evaluations/${c._id}`)} />
    </Space>
  );
}

export default function Evaluations() {
  const { t } = useI18n();
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState([]);
  const fit = useFitPageSize({ rowHeight: 92 });
  const [pageNo, setPageNo] = useState(1);
  const page = { page: pageNo, pageSize: fit.pageSize };
  const setPage = (f) => setPageNo((typeof f === 'function' ? f(page) : f).page);
  const filters = { status: params.get('status') || '', model: params.get('model') || '', suite: params.get('suite') || '', q: params.get('q') || '',
    mine: params.get('mine') || '' };
  const { data, loading, reload, setData } = useApi('/evaluations', { ...filters, ...page });
  const models = useApi('/models');
  const suites = useApi('/suites');
  const navigate = useNavigate();
  const act = useAction();
  const deletable = (data?.items || []).filter((e) => selected.includes(e._id) && e.canManage).map((e) => e._id);

  useSocketEvent('evaluation:update', (u) => {
    setData((d) => {
      if (!d) return d;
      const i = d.items.findIndex((e) => String(e._id) === String(u._id));
      if (i < 0) { if (!u.progress) reload(); return d; }
      const items = [...d.items];
      items[i] = { ...items[i], ...u, progress: { ...items[i].progress, ...(u.progress || {}) } };
      return { ...d, items };
    });
  });
  useSocketEvent('evaluation:deleted', () => reload());

  const setFilter = (k) => (v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    setParams(next);
    setPage((p) => ({ ...p, page: 1 }));
  };

  const columns = [
    { title: t('Evaluation'), dataIndex: 'name', render: (n, e) => (
      <Space direction="vertical" size={0}>
        <Space size={6} wrap><Link to={`/evaluations/${e._id}`}><b>{n}</b></Link>{cpLabel(e) && <Tag color="purple" style={{ marginInlineEnd: 0 }}>{cpLabel(e)}</Tag>}</Space>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {can('analysis') ? <Link to={`/analysis/history?model=${encodeURIComponent(e.modelName)}`}>{e.modelName}</Link> : e.modelName} · {e.suiteName}{e.subset ? ` · ${e.subset}` : ''}
        </Typography.Text>
        <Typography.Text type="secondary" className="mono" style={{ fontSize: 11 }}>{e.jobId || t('no evalkit job yet')}</Typography.Text>
      </Space>) },
    { title: t('Status'), dataIndex: 'status', width: 150, render: (s, e) => (
      <Space direction="vertical" size={4}>
        <Space size={4} wrap><StatusTag status={s} queued={e.queued} />{e.origin === 'imported' && <Tag style={{ marginInlineEnd: 0 }}>{t('imported')}</Tag>}</Space>
        <Visibility value={e.visibility} owner={e.mine ? t('you') : e.ownerName || '–'} />
      </Space>) },
    { title: t('Progress'), width: 195, render: (_, e) => (
      <Space direction="vertical" size={0} style={{ width: '100%' }}>
        <EvalProgress progress={e.progress} status={e.status} size="small" />
        {e.status === 'running' && <Typography.Text type="secondary" className="clamp-2" style={{ fontSize: 12 }}>
          {e.progress?.current ? `▶ ${e.progress.current.task}` : e.progress?.phase || ''}
          {e.progress?.current?.requests ? ` · ${e.progress.current.requests.done}/${e.progress.current.requests.total}` : ''}</Typography.Text>}
        {e.status === 'error' && e.error && <Tooltip title={e.error}><Typography.Text type="danger" className="clamp-2" style={{ fontSize: 12 }}>{e.error}</Typography.Text></Tooltip>}
      </Space>) },
    { title: t('Result'), width: 150, responsive: ['xl'], render: (_, e) => (
      <Space direction="vertical" size={0}>
        {e.summary?.meanScore != null
          ? <Tooltip title={t('mean headline score over {n} benchmarks (proportion metrics)', { n: e.summary.nEntries })}><b className="tabular">{fmtMetric(e.summary.meanScore, 'acc', 1)}</b></Tooltip>
          : <Typography.Text type="secondary">–</Typography.Text>}
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>{fmtDate(e.createdAt)}</Typography.Text>
        {e.startedAt && <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {fmtDuration(elapsed(e.startedAt, e.finishedAt || (e.status === 'running' ? null : e.updatedAt)))}</Typography.Text>}
      </Space>) },
    { title: '', width: 150, render: (_, e) => <EvalActions ev={e} onChange={reload} /> },
  ];

  return (
    <>
      <PageTitle title={t('Evaluations')} sub={t('Pending → In progress → Completed / Error, updated live')}
        extra={[
          <RunSlotsButton key="slots" />,
          can('analysis') && <Button key="c" icon={<DiffOutlined />} disabled={selected.length < 2} onClick={() => navigate(`/analysis/compare?ids=${selected.join(',')}`)}>
            {t('Compare')} {selected.length > 1 ? `(${selected.length})` : ''}</Button>,
          <Popconfirm key="d" title={t('Move {n} evaluation(s) to the Trash?', { n: deletable.length })}
            description={deletable.length < selected.length ? t('{n} selected evaluation(s) are not yours and are skipped. evalkit job folders are kept.', { n: selected.length - deletable.length }) : t('evalkit job folders are kept.')}
            disabled={!deletable.length}
            onConfirm={async () => { for (const id of deletable) await act(() => api.del(`/evaluations/${id}`), t('moved to the Trash')).catch(() => {}); setSelected([]); reload(); }}>
            <Button danger icon={<DeleteOutlined />} disabled={!deletable.length}>{t('Delete')}</Button></Popconfirm>,
          can('run') && <Button key="n" type="primary" icon={<ExperimentOutlined />} onClick={() => navigate('/evaluations/new')}>{t('New evaluation')}</Button>,
        ]} />
      <Space wrap style={{ marginBottom: 12 }}>
        <Segmented value={filters.mine ? 'mine' : 'all'} onChange={(v) => setFilter('mine')(v === 'mine' ? 'true' : '')}
          options={[{ value: 'all', label: t('All I can see') }, { value: 'mine', label: t('Mine') }]} />
        <Input.Search placeholder={t('name or job id')} allowClear defaultValue={filters.q} onSearch={setFilter('q')} style={{ width: 220 }} />
        <Select allowClear placeholder={t('status')} style={{ width: 150 }} value={filters.status || undefined} onChange={setFilter('status')}
          options={[{ value: 'pending', label: t('Pending') }, { value: 'running', label: t('In progress') }, { value: 'completed', label: t('Completed') }, { value: 'error', label: t('Error') }]} />
        <Select allowClear showSearch placeholder={t('model')} style={{ width: 200 }} value={filters.model || undefined} onChange={setFilter('model')}
          options={(models.data || []).map((m) => ({ value: m.name }))} />
        <Select allowClear showSearch placeholder={t('suite')} style={{ width: 200 }} value={filters.suite || undefined} onChange={setFilter('suite')}
          options={(suites.data || []).map((s) => ({ value: s.name }))} />
      </Space>
      <div ref={fit.ref}>
      <Table rowKey="_id" loading={loading && !data} dataSource={data?.items || []} columns={columns} size="middle"
        rowSelection={{ selectedRowKeys: selected, onChange: setSelected }}
        rowClassName={(e) => (e.visibility === 'private' ? 'row-private' : '')}
        pagination={fitPagination(fit, { current: page.page, total: data?.total, onChange: (p) => setPageNo(p) })} />
      </div>
    </>
  );
}
