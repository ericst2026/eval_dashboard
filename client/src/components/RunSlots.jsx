import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, InputNumber, Modal, Popconfirm, Space, Switch, Table, Tag, Tooltip, Typography } from 'antd';
import {
  ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, PoweroffOutlined, ReloadOutlined, SearchOutlined, StopOutlined, ThunderboltOutlined,
  VerticalAlignBottomOutlined, VerticalAlignTopOutlined,
} from '@ant-design/icons';
import { api } from '../api.js';
import { useAction, useApi } from './common.jsx';
import { fromNow } from '../format.js';
import { useSocketEvent } from '../socket.js';
import { tk, useI18n } from '../i18n.jsx';

const PHASE = { starting: tk('starting'), planning: tk('planning'), running: tk('running'), finishing: tk('finishing') };
const QUIET_MIN = 15; // no output for this long: probably stuck

/** Keeps /evaluations/slots fresh: on status and queue changes (not on every progress tick) and every 15 s. */
export function useSlots(enabled = true) {
  const slots = useApi(enabled ? '/evaluations/slots' : null);
  const timer = useRef(null);
  const reload = slots.reload;
  const soon = () => { clearTimeout(timer.current); timer.current = setTimeout(() => reload(), 400); };
  useSocketEvent('evaluation:update', (u) => {
    if (!enabled || (u.status === 'running' && !('cancelRequested' in u) && !('queued' in u))) return;
    soon();
  });
  useSocketEvent('evaluation:deleted', () => enabled && reload());
  useSocketEvent('runs:changed', () => enabled && soon()); // queue settings, queue order, a status check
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
  return (
    <Space size={2} wrap>
      <Tag color="processing">{t('running')}{r.pid ? ` · pid ${r.pid}` : ''}</Tag>
      {r.attached && <Tooltip title={t('The dashboard server restarted while this evaluation ran ({when}). main.py kept running on its own; the server found it again and follows its log.', { when: fromNow(r.attachedAt) })}>
        <Tag color="purple">{t('followed again')}</Tag></Tooltip>}
    </Space>
  );
}

/** Administrators: how many evaluations run at the same time, and pause / resume the queue. */
function QueueSettings({ data, onSaved }) {
  const { t } = useI18n();
  const act = useAction();
  const [max, setMax] = useState(data.max);
  useEffect(() => setMax(data.max), [data.max]);
  const save = (patch, msg) => act(() => api.put('/evaluations/queue/settings', patch), msg).then(onSaved).catch(() => {});
  return (
    <Space wrap style={{ marginBottom: 12 }}>
      <Typography.Text>{t('Evaluations at the same time')}</Typography.Text>
      <InputNumber min={1} max={data.limit || 64} value={max} onChange={(v) => setMax(v)} style={{ width: 80 }} aria-label={t('Evaluations at the same time')} />
      <Button size="small" type="primary" disabled={!max || max === data.max} onClick={() => save({ maxConcurrent: max }, t('saved'))}>{t('Save')}</Button>
      <Tooltip title={t('Paused: nothing new starts; running evaluations go on. New and queued evaluations wait until the queue is resumed.')}>
        <Switch checked={!data.paused} onChange={(on) => save({ paused: !on }, on ? t('queue resumed') : t('queue paused'))}
          checkedChildren={t('starting')} unCheckedChildren={t('paused')} aria-label={t('The queue starts evaluations')} />
      </Tooltip>
    </Space>
  );
}

const CHECK_MESSAGE = {
  running: tk('main.py is running.'),
  followed: tk('main.py is running.'),
  reattached: tk('main.py is still running: the dashboard follows it again.'),
  completed: tk('main.py had ended: the evaluation is completed.'),
  error: tk('main.py had ended without finishing: the evaluation is marked as failed. Finished tasks are kept; Resume continues the job.'),
};

/** Run slots: what holds each one, what waits, and stop / force stop / delete; administrators also set the queue. */
export default function RunSlots({ enabled = true, bordered = true }) {
  const { t } = useI18n();
  const act = useAction();
  const { data, loading, reload } = useSlots(enabled);
  const done = () => reload();
  const runs = data?.runs || [];
  const rows = data ? Array.from({ length: Math.max(data.max, runs.length) }, (_, i) => ({ slot: i + 1, ...(runs[i] || { free: true }) })) : [];
  const stuck = runs.filter((r) => r.exited || !r.processAlive || (r.lastOutputAt && Date.now() - new Date(r.lastOutputAt) > QUIET_MIN * 60000));
  const admin = Boolean(data?.canAdminister);
  const queue = data?.queue || [];
  const check = (r) => act(() => api.post(`/evaluations/${r._id}/check`)).then((res) => {
    const state = ['ended', 'gone'].includes(res?.state) ? res?.evaluation?.status : res?.state;
    Modal.info({ title: t('Status check'), content: CHECK_MESSAGE[state] ? t(CHECK_MESSAGE[state]) : t('Status: {state}', { state: state || '?' }) });
    done();
  }).catch(() => {});
  const move = (r, to) => act(() => api.post('/evaluations/queue/move', { id: r._id, to })).then(done).catch(() => {});

  const columns = [
    { title: '#', dataIndex: 'slot', width: 44 },
    { title: t('Held by'), render: (_, r) => (r.free ? <Typography.Text type="secondary">{t('free')}</Typography.Text> : <Holder r={r} t={t} />) },
    { title: t('Running since'), width: 115, responsive: ['xl'], render: (_, r) => (r.free ? null : fromNow(r.startedAt)) },
    { title: t('Last output'), width: 115, responsive: ['lg'], render: (_, r) => {
      if (r.free) return null;
      const quiet = r.lastOutputAt && Date.now() - new Date(r.lastOutputAt) > QUIET_MIN * 60000;
      return <Typography.Text type={quiet ? 'warning' : undefined}>{r.lastOutputAt ? fromNow(r.lastOutputAt) : t('none yet')}</Typography.Text>;
    } },
    { title: t('Progress'), width: 140, responsive: ['md'], render: (_, r) => (r.free ? null : (
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>{r.nTasks ? t('{done} of {n} tasks', { done: r.nDone, n: r.nTasks }) : t(PHASE[r.phase] || PHASE.starting)}{r.currentTask ? ` · ${r.currentTask}` : ''}</Typography.Text>)) },
    { title: t('Process'), width: 170, responsive: ['sm'], render: (_, r) => (r.free ? null : <ProcessState r={r} t={t} />) },
    { title: '', width: 210, render: (_, r) => (r.free || !(r.canOperate || r.canManage) ? null : (
      <Space size={4} wrap>
        <Tooltip title={t('Check now whether main.py is still running')}>
          <Button size="small" icon={<SearchOutlined />} onClick={() => check(r)} aria-label={t('Check status')} /></Tooltip>
        {!r.cancelRequested && !r.exited && r.processAlive && (
          <Popconfirm title={t('Stop main.py? Finished tasks are kept; you can resume later.')} onConfirm={() => act(() => api.post(`/evaluations/${r._id}/cancel`), t('stopping')).then(done).catch(() => {})}>
            <Button size="small" icon={<StopOutlined />}>{t('Stop')}</Button></Popconfirm>)}
        <Popconfirm title={t('Force stop?')} description={<div style={{ maxWidth: 300 }}>{t('Kills main.py and its child processes and frees the run slot at once. The evaluation is marked as stopped; finished tasks can be read again from the job folder or continued with Resume.')}</div>}
          okButtonProps={{ danger: true }} onConfirm={() => act(() => api.post(`/evaluations/${r._id}/force-stop`), t('force-stopped; the run slot is free')).then(done).catch(() => {})}>
          <Button size="small" danger icon={<ThunderboltOutlined />}>{t('Force stop')}</Button></Popconfirm>
        {r.canManage && <Popconfirm title={t('Force stop and delete this evaluation?')} description={t('It moves to the Trash with its results; the evalkit job folder is kept.')}
          okButtonProps={{ danger: true }} onConfirm={() => act(() => api.del(`/evaluations/${r._id}?force=1`), t('moved to the Trash')).then(done).catch(() => {})}>
          <Tooltip title={t('Force stop and delete')}><Button size="small" danger icon={<DeleteOutlined />} /></Tooltip></Popconfirm>}
      </Space>)) },
  ];
  const queueColumns = [
    { title: '#', dataIndex: 'position', width: 44 },
    { title: t('Evaluation'), render: (_, r) => <Holder r={r} t={t} /> },
    { title: t('Queued'), width: 130, render: (_, r) => fromNow(r.queuedAt) },
    ...(admin ? [{ title: t('Order'), width: 150, render: (_, r, i) => (r._id ? (
      <Space size={2}>
        <Tooltip title={t('to the top')}><Button size="small" type="text" icon={<VerticalAlignTopOutlined />} disabled={i === 0} onClick={() => move(r, 'top')} aria-label={t('to the top')} /></Tooltip>
        <Tooltip title={t('up')}><Button size="small" type="text" icon={<ArrowUpOutlined />} disabled={i === 0} onClick={() => move(r, 'up')} aria-label={t('up')} /></Tooltip>
        <Tooltip title={t('down')}><Button size="small" type="text" icon={<ArrowDownOutlined />} disabled={i === queue.length - 1} onClick={() => move(r, 'down')} aria-label={t('down')} /></Tooltip>
        <Tooltip title={t('to the bottom')}><Button size="small" type="text" icon={<VerticalAlignBottomOutlined />} disabled={i === queue.length - 1} onClick={() => move(r, 'bottom')} aria-label={t('to the bottom')} /></Tooltip>
      </Space>) : null) }] : []),
    { title: '', width: 130, render: (_, r) => (r.canOperate || r.canManage ? (
      <Popconfirm title={t('Take it out of the queue?')} onConfirm={() => act(() => api.post(`/evaluations/${r._id}/cancel`), t('taken out of the queue')).then(done).catch(() => {})}>
        <Button size="small" icon={<StopOutlined />}>{t('Unqueue')}</Button></Popconfirm>) : null) },
  ];

  return (
    <Card size="small" bordered={bordered} loading={loading && !data}
      title={<Space wrap><PoweroffOutlined />{t('Run slots')}{data && <Tag color={data.used >= data.max ? 'orange' : 'green'}>{t('{used} of {max} in use', { used: data.used, max: data.max })}</Tag>}
        {queue.length ? <Tag>{t('{n} queued', { n: queue.length })}</Tag> : null}{data?.paused && <Tag color="red">{t('queue paused')}</Tag>}</Space>}
      extra={<Button size="small" type="text" icon={<ReloadOutlined />} onClick={reload} aria-label={t('reload')} />}>
      <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>
        {t('{max} evaluations run at the same time; further ones wait in the queue and start in order when a slot is free. Runs do not depend on the dashboard server: when it restarts, it finds running evaluations again.', { max: data?.max ?? 3 })}
        {data && !admin && ` ${t('Administrators set the number and the order.')}`}
      </Typography.Paragraph>
      {admin && data && <QueueSettings data={data} onSaved={done} />}
      {data?.paused && <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={t('The queue is paused')}
        description={t('Running evaluations go on, but nothing new starts until an administrator resumes the queue.')} />}
      {stuck.length > 0 && <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={t('A run looks stuck')}
        description={t('Its process has ended or printed nothing for {min} minutes. Check its status; if it does not recover, force stop frees the slot for the queue.', { min: QUIET_MIN })} />}
      <Table size="small" rowKey="slot" pagination={false} dataSource={rows} columns={columns} tableLayout="auto" />
      {queue.length > 0 && <>
        <Typography.Title level={5} style={{ marginTop: 16 }}>{t('Queue')}</Typography.Title>
        <Table size="small" rowKey={(r) => r._id || `h${r.position}`} pagination={false} dataSource={queue} columns={queueColumns} />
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
        {t('Run slots')}{data ? ` ${data.used}/${data.max}` : ''}{data?.queue?.length ? ` · ${t('{n} queued', { n: data.queue.length })}` : ''}{data?.paused ? ` · ${t('paused')}` : ''}
      </Button>
      <Modal open={open} onCancel={() => setOpen(false)} footer={null} width={1150} title={null} destroyOnClose>
        <div style={{ marginTop: 24 }}><RunSlots enabled={open} bordered={false} /></div>
      </Modal>
    </>
  );
}
