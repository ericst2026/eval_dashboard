import { useEffect, useMemo, useState } from 'react';
import { Alert, Card, Col, Empty, Progress, Radio, Row, Space, Statistic, Steps, Tag, Tooltip, Typography } from 'antd';
import { LoadingOutlined } from '@ant-design/icons';
import { FitTable, RequestTypes, TaskStatus } from '../../components/common.jsx';
import { RunSlotsButton } from '../../components/RunSlots.jsx';
import { elapsed, fmtClock, fmtDuration, fmtInt } from '../../format.js';
import { tk, useI18n } from '../../i18n.jsx';

const PHASE = { starting: tk('starting Python and evalkit…'), planning: tk('planning: building tasks and checking the model…'), running: tk('running'), finishing: tk('finishing: storing and importing results…') };

// The stages of one dataset, as the server recognises them in the run output (server/src/services/runner.js trackStage).
const STAGES = [
  { key: 'load', label: tk('Load data'), doing: tk('loading the dataset') },
  { key: 'prompts', label: tk('Build prompts'), doing: tk('building the prompts') },
  { key: 'requests', label: tk('Model requests'), doing: tk('sending the requests to the model') },
  { key: 'scoring', label: tk('Scoring'), doing: tk('computing the metrics and writing the results') },
  { key: 'sandbox', label: tk('Run code'), doing: tk('running the generated programs against the tests (sandbox)') },
];
const STAGE = Object.fromEntries(STAGES.map((s) => [s.key, s]));
const FINISHED = ['done', 'failed'];

function useTick(active) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => set((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [active]);
}

/** Share of the current dataset that is done: the model requests are most of its time, scoring counts as done. */
function currentShare(cur) {
  if (!cur) return 0;
  if (cur.stage === 'scoring' || cur.stage === 'sandbox') return 1;
  const r = cur.requests;
  if (cur.stage === 'requests' && r?.stage === 'requests' && r.total && !/cached/i.test(r.label)) return r.done / r.total;
  return 0;
}

/**
 * Remaining time: the time per document so far in this attempt times the documents left. Counts from the first
 * dataset of this attempt (start-up and planning excluded; datasets of an earlier attempt took no time now) and
 * includes the part of the current dataset that is done. Rough: datasets of different kinds differ per document.
 */
function estimate(tasks, cur, now) {
  const work = tasks.filter((t) => !t.skipped);
  const starts = work.map((t) => t.startedAt).filter(Boolean).map((d) => new Date(d).getTime());
  if (!starts.length) return null;
  const spent = (now - Math.min(...starts)) / 1000;
  const share = (cur?.nDocs || 0) * currentShare(cur);
  const handled = (t) => FINISHED.includes(t.status) || (t.status === 'awaiting_sandbox' && t.name !== cur?.task);
  const doneDocs = work.filter(handled).reduce((s, t) => s + (t.nDocs || 0), 0) + share;
  const leftDocs = work.filter((t) => !handled(t)).reduce((s, t) => s + (t.nDocs || 0), 0) - share;
  if (doneDocs <= 0 || spent < 15) return null;
  return Math.max(0, (spent / doneDocs) * leftDocs);
}

const stageTimes = (stages, now) => (stages || []).map((s) => ({ ...s, seconds: ((s.endedAt ? new Date(s.endedAt) : now) - new Date(s.startedAt)) / 1000 }));

/** Load → prompts → requests → scoring (→ sandbox), each with its time; the current one live. */
function StageSteps({ cur, exec }) {
  const { t } = useI18n();
  const times = stageTimes(cur.stages, new Date());
  const keys = STAGES.filter((s) => s.key !== 'sandbox' || exec || cur.stage === 'sandbox').map((s) => s.key);
  const at = keys.indexOf(cur.stage);
  return (
    <Steps size="small" current={at} items={keys.map((k, i) => {
      const spent = times.filter((x) => x.stage === k).reduce((s, x) => s + x.seconds, 0);
      return { title: t(STAGE[k].label), icon: i === at ? <LoadingOutlined /> : undefined,
        description: i <= at && spent > 0 ? fmtDuration(spent) : i < at ? '–' : '' };
    })} />
  );
}

export default function ProgressTab({ ev }) {
  const { t } = useI18n();
  const p = ev.progress || {};
  const running = ev.status === 'running';
  useTick(running);
  const [filter, setFilter] = useState('all');
  const tasks = p.tasks || [];
  const cur = p.current;
  const req = cur?.requests;
  const now = Date.now();
  const docsTotal = tasks.reduce((s, x) => s + (x.nDocs || 0), 0);
  const docsDone = tasks.filter((x) => ['done', 'awaiting_sandbox'].includes(x.status) && x.name !== cur?.task).reduce((s, x) => s + (x.nDocs || 0), 0)
    + Math.round((cur?.nDocs || 0) * currentShare(cur));
  const spent = elapsed(ev.startedAt, ev.finishedAt);
  const eta = running ? estimate(tasks, cur, now) : null;
  const curTask = cur ? tasks.find((x) => x.name === cur.task) : null;
  const exec = curTask?.requestType === 'EXEC';

  const stepIndex = { pending: 0, running: 1, completed: 2, error: 2 }[ev.status];
  const rows = useMemo(() => tasks.filter((x) => filter === 'all' || (filter === 'remaining' ? !['done', 'awaiting_sandbox'].includes(x.status) : x.status === filter)), [tasks, filter]);
  const stat = (title, value, tip) => (
    <Col xs={12} md={8} xl={4}><Card size="small">{tip ? <Tooltip title={tip}><Statistic title={title} value={value} /></Tooltip> : <Statistic title={title} value={value} />}</Card></Col>);
  const finishing = running && eta !== null && eta < 5;

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card size="small">
        <Steps size="small" current={stepIndex} status={ev.status === 'error' ? 'error' : running ? 'process' : undefined} items={[
          { title: t('Pending'), description: ev.queued ? t('queued: waiting for a free slot') : t('created {time}', { time: fmtClock(ev.createdAt) }) },
          { title: t('In progress'), description: [ev.startedAt && t('started {time}', { time: fmtClock(ev.startedAt) }), running && t(PHASE[p.phase] || 'running')].filter(Boolean).join(' · '), icon: running ? <LoadingOutlined /> : undefined },
          { title: ev.status === 'error' ? t('Error') : t('Completed'), description: ev.status === 'error' ? t('stopped {time}', { time: fmtClock(ev.finishedAt) }) : ev.status === 'completed' ? t('finished {time}', { time: fmtClock(ev.finishedAt) }) : '' },
        ]} />
      </Card>
      {ev.status === 'error' && ev.error && <Alert type="error" showIcon message={t('The evaluation stopped')} description={<span className="mono">{ev.error}</span>} />}
      {ev.queued && <Alert type="info" showIcon message={t('Queued')} description={t('Another evaluation is using the run slot (MAX_CONCURRENT_RUNS). This one starts automatically.')}
        action={<RunSlotsButton size="small" />} />}
      <Row gutter={[16, 16]}>
        {stat(t('Datasets finished'), p.nTasks ? `${p.nDone || 0} / ${p.nTasks}` : '–')}
        {stat(t('Failed'), p.nFailed || 0)}
        {stat(t('Started'), ev.startedAt ? fmtClock(ev.startedAt) : '–')}
        {stat(running ? t('Elapsed') : t('Duration'), fmtDuration(spent))}
        {running
          ? stat(t('Remaining (estimate)'), finishing ? t('finishing') : eta !== null ? fmtDuration(eta) : '–',
            t('time per document so far × documents left (from the first dataset of this run, including the part of the current one that is done). Rough: datasets of different kinds take different times per document.'))
          : stat(t('Finished'), ev.finishedAt ? fmtClock(ev.finishedAt) : '–')}
        {running
          ? stat(t('Estimated finish'), eta !== null ? fmtClock(new Date(now + eta * 1000)) : '–', t('now + remaining (estimate)'))
          : stat(t('Average per dataset'), p.nTasks && spent ? fmtDuration(spent / p.nTasks) : '–')}
      </Row>
      <Card size="small" title={t('Overall progress')}>
        <Progress percent={p.nTasks ? Math.round(((p.nDone || 0) / p.nTasks) * 100) : 0} status={ev.status === 'error' ? 'exception' : running ? 'active' : ev.status === 'completed' ? 'success' : 'normal'}
          format={() => t('{done}/{total} datasets', { done: p.nDone || 0, total: p.nTasks || 0 })} />
        {docsTotal > 0 && <Progress percent={Math.round((docsDone / docsTotal) * 100)} size="small" strokeColor="#84b9f3"
          format={() => t('{done} / {total} documents', { done: fmtInt(docsDone), total: fmtInt(docsTotal) })} />}
      </Card>
      {running && (
        <Card size="small" title={t('Now evaluating')} extra={cur && <Typography.Text type="secondary">{t('started {time}', { time: fmtClock(cur.startedAt) })}</Typography.Text>}>
          {cur ? (
            <Space direction="vertical" style={{ width: '100%' }} size={12}>
              <Space wrap>
                <Typography.Title level={4} style={{ margin: 0 }}>{cur.task}</Typography.Title>
                {cur.entry !== cur.task && <Tag>{cur.entry}</Tag>}
                {curTask?.requestType && <RequestTypes types={[curTask.requestType]} />}
                <Tag>{t('dataset {index} of {total}', { index: cur.index, total: p.nTasks })}</Tag>
                {cur.nDocs != null && <Tag>{t('{n} documents', { n: fmtInt(cur.nDocs) })}</Tag>}
                <Typography.Text type="secondary">{t('for {duration}', { duration: fmtDuration(elapsed(cur.startedAt)) })}</Typography.Text>
              </Space>
              {cur.stages && <StageSteps cur={cur} exec={exec} />}
              {cur.stage && <Typography.Text>{t('Now: {doing}', { doing: t(STAGE[cur.stage]?.doing || cur.stage) })}
                <Typography.Text type="secondary">{` · ${t('for {duration}', { duration: fmtDuration(elapsed(cur.stages?.at(-1)?.startedAt)) })}`}</Typography.Text></Typography.Text>}
              {req && (!cur.stage || ['prompts', 'requests'].includes(cur.stage)) ? (
                <div>
                  <Typography.Text type="secondary">{req.label}{req.rate ? ` · ${req.rate}` : ''}{req.eta ? ` · ${t('{eta} left in this step', { eta: req.eta })}` : ''}</Typography.Text>
                  <Progress percent={req.total ? Math.round((req.done / req.total) * 100) : 0} status="active" format={() => `${fmtInt(req.done)}/${fmtInt(req.total)}`} />
                </div>
              ) : !cur.stage && <Typography.Text type="secondary">{t('preparing requests…')}</Typography.Text>}
              {cur.cached > 0 && <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {t('{cached} answers reused from the request cache, {left} sent to the model', { cached: fmtInt(cur.cached), left: fmtInt(cur.toRequest) })}</Typography.Text>}
            </Space>
          ) : <Typography.Text type="secondary">{PHASE[p.phase] ? t(PHASE[p.phase]) : t('waiting for the next dataset…')}</Typography.Text>}
        </Card>
      )}
      {p.remaining?.length > 0 && (
        <Card size="small" title={t('Still to evaluate ({n})', { n: p.remaining.length })}>
          <Space size={[4, 4]} wrap>{p.remaining.slice(0, 200).map((x) => <Tag key={x} color={x === cur?.task ? 'processing' : undefined}>{x}</Tag>)}
            {p.remaining.length > 200 && <Tag>+{p.remaining.length - 200}</Tag>}</Space>
        </Card>
      )}
      <Card size="small" title={t('Datasets')} extra={<Radio.Group size="small" value={filter} onChange={(e) => setFilter(e.target.value)} optionType="button"
        options={[{ value: 'all', label: t('all') }, { value: 'remaining', label: t('remaining') }, { value: 'running', label: t('running') }, { value: 'done', label: t('done') }, { value: 'failed', label: t('failed') }]} />}>
        {tasks.length ? (
          <FitTable rowHeight={40} size="small" rowKey="name" dataSource={rows} pagination={{ hideOnSinglePage: true }} columns={[
            { title: '#', dataIndex: 'index', width: 50 },
            { title: t('Dataset'), dataIndex: 'name', render: (n, x) => <Space direction="vertical" size={0}><b>{n}</b>{x.entry !== n && <Typography.Text type="secondary" style={{ fontSize: 12 }}>{x.entry}</Typography.Text>}</Space> },
            { title: t('Type'), dataIndex: 'requestType', responsive: ['md'], render: (r) => <RequestTypes types={r ? [r] : []} /> },
            { title: t('Docs'), dataIndex: 'nDocs', responsive: ['md'], align: 'right', render: fmtInt },
            { title: t('Status'), dataIndex: 'status', render: (s, x) => (
              <Space size={4} wrap><TaskStatus status={s} skipped={x.skipped} />
                {running && x.name === cur?.task && cur.stage && <Tag color="processing" style={{ marginInlineEnd: 0 }}>{t(STAGE[cur.stage]?.label || cur.stage)}
                  {cur.stage === 'requests' && req?.total ? ` ${Math.round((req.done / req.total) * 100)}%` : ''}</Tag>}</Space>) },
            { title: t('Started'), dataIndex: 'startedAt', responsive: ['lg'], render: (d) => (d ? <span className="tabular">{fmtClock(d)}</span> : '–') },
            { title: t('Duration'), render: (_, x) => {
              if (!x.startedAt) return '–';
              const live = running && x.name === cur?.task;
              const times = stageTimes(live ? cur.stages : x.stages, new Date());
              const text = <span className="tabular">{fmtDuration(elapsed(x.startedAt, live ? null : x.finishedAt))}</span>;
              return times.length ? <Tooltip title={<div>{x.finishedAt && !live && <div>{t('{from} – {to}', { from: fmtClock(x.startedAt), to: fmtClock(x.finishedAt) })}</div>}
                {times.map((s) => <div key={s.stage + s.startedAt}>{t(STAGE[s.stage]?.label || s.stage)}: {fmtDuration(s.seconds)}</div>)}</div>}>{text}</Tooltip> : text;
            } },
            { title: t('Error'), dataIndex: 'error', render: (e) => (e ? <Typography.Text type="danger" className="mono">{e}</Typography.Text> : null) },
          ]} />
        ) : <Empty description={ev.status === 'pending' ? t('The plan appears when the evaluation starts') : t('evalkit has not sent its plan yet')} />}
      </Card>
    </Space>
  );
}
