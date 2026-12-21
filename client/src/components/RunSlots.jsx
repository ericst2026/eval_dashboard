import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Modal, Popconfirm, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { DeleteOutlined, PoweroffOutlined, ReloadOutlined, StopOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { useAction, useApi } from './common.jsx';
import { fromNow } from '../format.js';
import { useSocketEvent } from '../socket.js';
import { tk, useI18n } from '../i18n.jsx';

const PHASE = { starting: tk('starting'), planning: tk('planning'), running: tk('running'), finishing: tk('finishing') };
const QUIET_MIN = 15; // no output for this long: probably stuck

/** Keeps /evaluations/slots fresh: on status changes (not on every progress tick) and every 15 s. */
function useSlots(enabled = true) {
  const slots = useApi(enabled ? '/evaluations/slots' : null);
  const timer = useRef(null);
  const reload = slots.reload;
  useSocketEvent('evaluation:update', (u) => {
    if (!enabled || (u.status === 'running' && !('cancelRequested' in u) && !('queued' in u))) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => reload(), 600);
  });
  useSocketEvent('evaluation:deleted', () => enabled && reload());
  useEffect(() => {
    if (!enabled) return undefined;
    const id = setInterval(() => reload(), 15000);
    return () => { clearInterval(id); clearTimeout(timer.current); };
  }, [enabled, reload]);
  return slots;
}

function Holder({ r, t }) {
  if (r.hidden) return <Typography.Text type="secondary">{r.missing ? t('a deleted evaluation') : t('a private evaluation')}{r.ownerName ? ` · ${r.ownerName}` : ''}</Typography.Text>;
  return (
    <Space direction="vertical" size={0}>
      <Link to={`/evaluations/${r._id}`}><b>{r.name}</b></Link>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>{r.modelName} · {r.suiteName}{r.ownerName ? ` · ${r.mine ? t('yours') : r.ownerName}` : ''}</Typography.Text>
    </Space>
  );
}

function ProcessState({ r, t }) {
  if (r.exited) return <Tooltip title={t('main.py has ended; the dashboard is still importing the last results. If this lasts, force stop frees the slot.')}><Tag color="warning">{t('ended, finishing')}</Tag></Tooltip>;
  if (!r.processAlive) return <Tooltip title={t('The process is gone but the end was not noticed: the slot stays taken until it is force-stopped.')}><Tag color="error">{t('process gone')}</Tag></Tooltip>;
  if (r.cancelRequested) return <Tooltip title={t('Stop was requested, but main.py is still running. Force stop kills it and frees the slot.')}><Tag color="warning">{t('stopping…')}</Tag></Tooltip>;
  return <Tag color="processing">{t('running')}{r.pid ? ` · pid ${r.pid}` : ''}</Tag>;
}

/** Run slots (MAX_CONCURRENT_RUNS): what holds each one, what waits, and stop / force stop / delete. */
export default function RunSlots({ enabled = true, bordered = true }) {
  const { t } = useI18n();
  const act = useAction();
  const { data, loading, reload } = useSlots(enabled);
  const done = () => reload();
  const runs = data?.runs || [];
  const rows = data ? Array.from({ length: Math.max(data.max, runs.length) }, (_, i) => ({ slot: i + 1, ...(runs[i] || { free: true }) })) : [];
  const stuck = runs.filter((r) => r.exited || !r.processAlive || (r.lastOutputAt && Date.now() - new Date(r.lastOutputAt) > QUIET_MIN * 60000));

  const columns = [
    { title: '#', dataIndex: 'slot', width: 44 },
    { title: t('Held by'), render: (_, r) => (r.free ? <Typography.Text type="secondary">{t('free')}</Typography.Text> : <Holder r={r} t={t} />) },
    { title: t('Running since'), width: 115, render: (_, r) => (r.free ? null : fromNow(r.startedAt)) },
    { title: t('Last output'), width: 115, render: (_, r) => {
      if (r.free) return null;
      const quiet = r.lastOutputAt && Date.now() - new Date(r.lastOutputAt) > QUIET_MIN * 60000;
      return <Typography.Text type={quiet ? 'warning' : undefined}>{r.lastOutputAt ? fromNow(r.lastOutputAt) : t('none yet')}</Typography.Text>;
    } },
    { title: t('Progress'), width: 140, render: (_, r) => (r.free ? null : (
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>{r.nTasks ? t('{done} of {n} tasks', { done: r.nDone, n: r.nTasks }) : t(PHASE[r.phase] || PHASE.starting)}{r.currentTask ? ` · ${r.currentTask}` : ''}</Typography.Text>)) },
    { title: t('Process'), width: 140, render: (_, r) => (r.free ? null : <ProcessState r={r} t={t} />) },
    { title: '', width: 210, render: (_, r) => (r.free || !(r.canOperate || r.canManage) ? null : (
      <Space size={4}>
        {!r.cancelRequested && !r.exited && r.processAlive && (
          <Popconfirm title={t('Stop main.py? Finished tasks are kept; you can resume later.')} onConfirm={() => act(() => api.post(`/evaluations/${r._id}/cancel`), t('stopping')).then(done).catch(() => {})}>
            <Button size="small" icon={<StopOutlined />}>{t('Stop')}</Button></Popconfirm>)}
        <Popconfirm title={t('Force stop?')} description={<div style={{ maxWidth: 300 }}>{t('Kills main.py and its child processes and frees the run slot at once. The evaluation is marked as stopped; finished tasks can be read again from the job folder or continued with Resume.')}</div>}
          okButtonProps={{ danger: true }} onConfirm={() => act(() => api.post(`/evaluations/${r._id}/force-stop`), t('force-stopped; the run slot is free')).then(done).catch(() => {})}>
          <Button size="small" danger icon={<ThunderboltOutlined />}>{t('Force stop')}</Button></Popconfirm>
        {r.canManage && <Popconfirm title={t('Force stop and delete this evaluation?')} description={t('Its stored results are deleted; the evalkit job folder is kept.')}
          okButtonProps={{ danger: true }} onConfirm={() => act(() => api.del(`/evaluations/${r._id}?force=1`), t('deleted')).then(done).catch(() => {})}>
          <Tooltip title={t('Force stop and delete')}><Button size="small" danger icon={<DeleteOutlined />} /></Tooltip></Popconfirm>}
      </Space>)) },
  ];

  return (
    <Card size="small" bordered={bordered} loading={loading && !data}
      title={<Space><PoweroffOutlined />{t('Run slots')}{data && <Tag color={data.used >= data.max ? 'orange' : 'green'}>{t('{used} of {max} in use', { used: data.used, max: data.max })}</Tag>}
        {data?.queue?.length ? <Tag>{t('{n} queued', { n: data.queue.length })}</Tag> : null}</Space>}
      extra={<Button size="small" type="text" icon={<ReloadOutlined />} onClick={reload} aria-label={t('reload')} />}>
      <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>
        {t('Run slots: {max} (MAX_CONCURRENT_RUNS in .env). Further evaluations wait in the queue and start in order when a slot is free.', { max: data?.max ?? 1 })}
      </Typography.Paragraph>
      {stuck.length > 0 && <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={t('A run looks stuck')}
        description={t('Its process has ended or printed nothing for {min} minutes. If it does not recover, force stop frees the slot for the queue.', { min: QUIET_MIN })} />}
      <Table size="small" rowKey="slot" pagination={false} dataSource={rows} columns={columns} />
      {data?.queue?.length > 0 && <>
        <Typography.Title level={5} style={{ marginTop: 16 }}>{t('Queue')}</Typography.Title>
        <Table size="small" rowKey={(r) => r._id || `h${r.position}`} pagination={false} dataSource={data.queue} columns={[
          { title: '#', dataIndex: 'position', width: 44 },
          { title: t('Evaluation'), render: (_, r) => <Holder r={r} t={t} /> },
          { title: t('Queued'), width: 130, render: (_, r) => fromNow(r.queuedAt) },
          { title: '', width: 130, render: (_, r) => (r.canOperate || r.canManage ? (
            <Popconfirm title={t('Take it out of the queue?')} onConfirm={() => act(() => api.post(`/evaluations/${r._id}/cancel`), t('taken out of the queue')).then(done).catch(() => {})}>
              <Button size="small" icon={<StopOutlined />}>{t('Unqueue')}</Button></Popconfirm>) : null) },
        ]} />
      </>}
    </Card>
  );
}

/** A small button with the slot usage that opens the run slots in a dialog. */
export function RunSlotsButton({ size = 'middle' }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const { data } = useSlots(true);
  return (
    <>
      <Button size={size} icon={<PoweroffOutlined />} onClick={() => setOpen(true)}>
        {t('Run slots')}{data ? ` ${data.used}/${data.max}` : ''}{data?.queue?.length ? ` · ${t('{n} queued', { n: data.queue.length })}` : ''}
      </Button>
      <Modal open={open} onCancel={() => setOpen(false)} footer={null} width={1100} title={null} destroyOnClose>
        <div style={{ marginTop: 24 }}><RunSlots enabled={open} bordered={false} /></div>
      </Modal>
    </>
  );
}
