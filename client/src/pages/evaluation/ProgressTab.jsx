import { useEffect, useMemo, useState } from 'react';
import { Alert, Card, Col, Empty, Progress, Radio, Row, Space, Statistic, Steps, Table, Tag, Tooltip, Typography } from 'antd';
import { LoadingOutlined } from '@ant-design/icons';
import { FitTable, RequestTypes, TaskStatus } from '../../components/common.jsx';
import { elapsed, fmtDuration, fmtInt } from '../../format.js';
import { tk, useI18n } from '../../i18n.jsx';

const PHASE = { starting: tk('starting Python and evalkit…'), planning: tk('planning: building tasks and checking the model…'), running: tk('running'), finishing: tk('finishing: storing and importing results…') };

function useTick(active) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => set((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [active]);
}

export default function ProgressTab({ ev }) {
  const { t } = useI18n();
  const p = ev.progress || {};
  const running = ev.status === 'running';
  useTick(running);
  const [filter, setFilter] = useState('all');
  const tasks = p.tasks || [];
  const docsTotal = tasks.reduce((s, t) => s + (t.nDocs || 0), 0);
  const docsDone = tasks.filter((t) => ['done', 'awaiting_sandbox'].includes(t.status)).reduce((s, t) => s + (t.nDocs || 0), 0);
  const spent = elapsed(ev.startedAt, ev.finishedAt);
  // ETA from documents finished in this attempt (skipped tasks of a resumed job do not count)
  const attemptDocs = tasks.filter((t) => ['done', 'awaiting_sandbox'].includes(t.status) && !t.skipped).reduce((s, t) => s + (t.nDocs || 0), 0);
  const remainingDocs = docsTotal - docsDone;
  const eta = running && attemptDocs > 0 && spent > 30 ? (spent / attemptDocs) * remainingDocs : null;
  const cur = p.current;
  const req = cur?.requests;

  const stepIndex = { pending: 0, running: 1, completed: 2, error: 2 }[ev.status];
  const rows = useMemo(() => tasks.filter((t) => filter === 'all' || (filter === 'remaining' ? !['done', 'awaiting_sandbox'].includes(t.status) : t.status === filter)), [tasks, filter]);

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card size="small">
        <Steps size="small" current={stepIndex} status={ev.status === 'error' ? 'error' : running ? 'process' : undefined} items={[
          { title: t('Pending'), description: ev.queued ? t('queued: waiting for a free slot') : t('created') },
          { title: t('In progress'), description: running ? (PHASE[p.phase] ? t(PHASE[p.phase]) : t('running')) : ev.startedAt ? t('started') : '', icon: running ? <LoadingOutlined /> : undefined },
          { title: ev.status === 'error' ? t('Error') : t('Completed'), description: ev.status === 'error' ? t('stopped') : ev.status === 'completed' ? t('finished') : '' },
        ]} />
      </Card>
      {ev.status === 'error' && ev.error && <Alert type="error" showIcon message={t('The evaluation stopped')} description={<span className="mono">{ev.error}</span>} />}
      {ev.queued && <Alert type="info" showIcon message={t('Queued')} description={t('Another evaluation is using the run slot (MAX_CONCURRENT_RUNS). This one starts automatically.')} />}
      <Row gutter={[16, 16]}>
        <Col xs={12} md={6}><Card size="small"><Statistic title={t('Datasets finished')} value={`${p.nDone || 0} / ${p.nTasks || 0}`} /></Card></Col>
        <Col xs={12} md={6}><Card size="small"><Statistic title={t('Failed')} value={p.nFailed || 0} valueStyle={p.nFailed ? { color: '#dc3c3d' } : undefined} /></Card></Col>
        <Col xs={12} md={6}><Card size="small"><Statistic title={running ? t('Elapsed') : t('Duration')} value={fmtDuration(spent)} /></Card></Col>
        <Col xs={12} md={6}><Card size="small"><Tooltip title={t('rough estimate from the documents finished so far')}><Statistic title={t('Remaining (estimate)')} value={eta ? fmtDuration(eta) : '–'} /></Tooltip></Card></Col>
      </Row>
      <Card size="small" title={t('Overall progress')}>
        <Progress percent={p.nTasks ? Math.round(((p.nDone || 0) / p.nTasks) * 100) : 0} status={ev.status === 'error' ? 'exception' : running ? 'active' : ev.status === 'completed' ? 'success' : 'normal'}
          format={() => t('{done}/{total} datasets', { done: p.nDone || 0, total: p.nTasks || 0 })} />
        {docsTotal > 0 && <Progress percent={Math.round((docsDone / docsTotal) * 100)} size="small" strokeColor="#84b9f3"
          format={() => t('{done} / {total} documents', { done: fmtInt(docsDone), total: fmtInt(docsTotal) })} />}
      </Card>
      {running && (
        <Card size="small" title={t('Now evaluating')}>
          {cur ? (
            <Space direction="vertical" style={{ width: '100%' }}>
              <Space wrap>
                <Typography.Title level={4} style={{ margin: 0 }}>{cur.task}</Typography.Title>
                {cur.entry !== cur.task && <Tag>{cur.entry}</Tag>}
                <Tag>{t('dataset {index} of {total}', { index: cur.index, total: p.nTasks })}</Tag>
                {cur.nDocs != null && <Tag>{t('{n} documents', { n: fmtInt(cur.nDocs) })}</Tag>}
                <Typography.Text type="secondary">{t('for {duration}', { duration: fmtDuration(elapsed(cur.startedAt)) })}</Typography.Text>
              </Space>
              {req ? (
                <div>
                  <Typography.Text type="secondary">{req.label}{req.rate ? ` · ${req.rate}` : ''}{req.eta ? ` · ${t('{eta} left in this step', { eta: req.eta })}` : ''}</Typography.Text>
                  <Progress percent={req.total ? Math.round((req.done / req.total) * 100) : 0} status="active" format={() => `${fmtInt(req.done)}/${fmtInt(req.total)}`} />
                </div>
              ) : <Typography.Text type="secondary">{t('preparing requests…')}</Typography.Text>}
            </Space>
          ) : <Typography.Text type="secondary">{PHASE[p.phase] ? t(PHASE[p.phase]) : t('waiting for the next dataset…')}</Typography.Text>}
        </Card>
      )}
      {p.remaining?.length > 0 && (
        <Card size="small" title={t('Still to evaluate ({n})', { n: p.remaining.length })}>
          <Space size={[4, 4]} wrap>{p.remaining.slice(0, 200).map((t) => <Tag key={t} color={t === cur?.task ? 'processing' : undefined}>{t}</Tag>)}
            {p.remaining.length > 200 && <Tag>+{p.remaining.length - 200}</Tag>}</Space>
        </Card>
      )}
      <Card size="small" title={t('Datasets')} extra={<Radio.Group size="small" value={filter} onChange={(e) => setFilter(e.target.value)} optionType="button"
        options={[{ value: 'all', label: t('all') }, { value: 'remaining', label: t('remaining') }, { value: 'running', label: t('running') }, { value: 'done', label: t('done') }, { value: 'failed', label: t('failed') }]} />}>
        {tasks.length ? (
          <FitTable rowHeight={40} size="small" rowKey="name" dataSource={rows} pagination={{ hideOnSinglePage: true }} columns={[
            { title: '#', dataIndex: 'index', width: 50 },
            { title: t('Dataset'), dataIndex: 'name', render: (n, t) => <Space direction="vertical" size={0}><b>{n}</b>{t.entry !== n && <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t.entry}</Typography.Text>}</Space> },
            { title: t('Type'), dataIndex: 'requestType', responsive: ['md'], render: (r) => <RequestTypes types={r ? [r] : []} /> },
            { title: t('Docs'), dataIndex: 'nDocs', responsive: ['md'], align: 'right', render: fmtInt },
            { title: t('Status'), dataIndex: 'status', render: (s, t) => <TaskStatus status={s} skipped={t.skipped} /> },
            { title: t('Duration'), render: (_, t) => (t.startedAt ? fmtDuration(elapsed(t.startedAt, t.finishedAt)) : '–') },
            { title: t('Error'), dataIndex: 'error', render: (e) => (e ? <Typography.Text type="danger" className="mono">{e}</Typography.Text> : null) },
          ]} />
        ) : <Empty description={ev.status === 'pending' ? t('The plan appears when the evaluation starts') : t('evalkit has not sent its plan yet')} />}
      </Card>
    </Space>
  );
}
