import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, Col, Descriptions, Input, InputNumber, Popconfirm, Popover, Result, Row, Space, Switch, Tabs, Tag, Tooltip, Typography } from 'antd';
import { DeleteOutlined, DiffOutlined, EditOutlined, FundOutlined, NodeIndexOutlined, SyncOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { CodeBlock, EvalProgress, StatusTag, Visibility, useAction, useApi } from '../components/common.jsx';
import { cpLabel, fmtDate, fmtMetric } from '../format.js';
import { useEvaluationRoom, useSocketEvent } from '../socket.js';
import DeleteConfirm from '../components/DeleteConfirm.jsx';
import { useI18n } from '../i18n.jsx';
import { useAuth } from '../auth.jsx';
import { EvalActions } from './Evaluations.jsx';
import ProgressTab from './evaluation/ProgressTab.jsx';
import ResultsTab from './evaluation/ResultsTab.jsx';
import SamplesTab from './evaluation/SamplesTab.jsx';
import BreakdownTab from './evaluation/BreakdownTab.jsx';
import PerformanceTab from './evaluation/PerformanceTab.jsx';
import LogTab from './evaluation/LogTab.jsx';
import EvaluationReportPanel from '../components/EvaluationReportPanel.jsx';

function ConfigTab({ ev }) {
  const { t } = useI18n();
  const files = useApi(`/evaluations/${ev._id}/yaml`);
  return (
    <Space direction="vertical" style={{ width: '100%' }} size={16}>
      <Descriptions size="small" bordered column={{ xs: 1, lg: 2 }} items={[
        { label: t('evalkit job'), children: <span className="mono">{ev.jobId || '–'}</span> },
        { label: t('Job folder'), children: <span className="mono">{ev.jobDir || '–'}</span> },
        { label: t('Model YAML'), children: <span className="mono">{ev.modelYaml || '–'}</span> },
        { label: t('Suite YAML'), children: <span className="mono">{ev.suiteYaml || '–'}</span> },
        { label: t('Subset'), children: ev.subset },
        { label: t('Attempts'), children: ev.attempts },
        { label: t('Exit code'), children: ev.exitCode ?? '–' },
        { label: t('Origin'), children: ev.origin },
        { label: t('Options'), span: 2, children: <span className="mono">{JSON.stringify(ev.options)}</span> },
        { label: t('Command'), span: 2, children: <span className="mono">{(ev.command || []).join(' ') || '–'}</span> },
      ]} />
      <Row gutter={16}>
        <Col xs={24} lg={12}><Card size="small" title={t('Model profile used')}><CodeBlock>{files.data?.model?.content || JSON.stringify(ev.modelSnapshot, null, 2)}</CodeBlock></Card></Col>
        <Col xs={24} lg={12}><Card size="small" title={t('Suite used')}><CodeBlock>{files.data?.suite?.content || JSON.stringify(ev.suiteSnapshot, null, 2)}</CodeBlock></Card></Col>
      </Row>
    </Space>
  );
}

export default function EvaluationDetail() {
  const { t } = useI18n();
  const { can } = useAuth();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const act = useAction();
  const { data: ev, loading, error, reload, setData } = useApi(`/evaluations/${id}`);
  const results = useApi(`/evaluations/${id}/results`);
  const [editing, setEditing] = useState(false);
  const resultsTimer = useRef(null);
  useEvaluationRoom(id);

  useSocketEvent('evaluation:update', (u) => {
    if (String(u._id) !== String(id)) return;
    setData((d) => (d ? { ...d, ...u, progress: { ...(d.progress || {}), ...(u.progress || {}) } } : d));
    if (u.status && !['running', 'pending'].includes(u.status)) { reload(); results.reload(); }
  });
  useSocketEvent('evaluation:results', (u) => {
    if (String(u._id) !== String(id)) return;
    clearTimeout(resultsTimer.current);
    resultsTimer.current = setTimeout(() => results.reload(), 800);
    setData((d) => (d ? { ...d, summary: u.summary } : d));
  });
  useEffect(() => () => clearTimeout(resultsTimer.current), []);

  if (error) return <Result status="404" title={t('Evaluation not found')} extra={<Link to="/evaluations">{t('back to the list')}</Link>} />;
  if (!ev) return <Card loading={loading} />;

  const tab = params.get('tab') || (ev.status === 'completed' ? 'results' : 'progress');
  const tasks = results.data?.tasks || [];
  const running = ev.status === 'running';

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap', marginBottom: 12 }}>
        <Space direction="vertical" size={4}>
          <Space wrap align="center">
            {editing ? (
              <Input defaultValue={ev.name} autoFocus style={{ width: 360 }} onPressEnter={async (e) => {
                const r = await act(() => api.patch(`/evaluations/${id}`, { name: e.target.value }));
                setData((d) => ({ ...d, name: r.name })); setEditing(false);
              }} onBlur={() => setEditing(false)} />
            ) : (
              <Typography.Title level={3} style={{ margin: 0 }}>{ev.name}
                {ev.canManage && <Button type="text" size="small" icon={<EditOutlined />} onClick={() => setEditing(true)} aria-label={t('rename')} />}</Typography.Title>
            )}
            <StatusTag status={ev.status} queued={ev.queued} />
            <Visibility value={ev.visibility} owner={ev.mine ? t('yours') : ev.ownerName ? t('by {name}', { name: ev.ownerName }) : null} />
            <CheckpointTag ev={ev} onSaved={(r) => setData((d) => ({ ...d, checkpoint: r.checkpoint }))} />
            {ev.origin === 'imported' && <Tag>{t('imported from {source}', { source: ev.jobDir?.includes('eval_project') ? 'eval_project' : t('job folder') })}</Tag>}
          </Space>
          <Typography.Text type="secondary">
            {t('model')} {can('analysis') ? <Link to={`/analysis/history?model=${encodeURIComponent(ev.modelName)}`}><b>{ev.modelName}</b></Link> : <b>{ev.modelName}</b>} · {t('suite')} <b>{ev.suiteName}</b> · {ev.subset}
            · {t('created {date}', { date: fmtDate(ev.createdAt) })}{ev.finishedAt ? ` · ${t('finished {date}', { date: fmtDate(ev.finishedAt) })}` : ''}
            {ev.summary?.meanScore != null && <> · {t('mean score')} <b>{fmtMetric(ev.summary.meanScore, 'acc', 1)}</b></>}
          </Typography.Text>
        </Space>
        <Space wrap>
          <EvalActions ev={ev} size="middle" onChange={() => { reload(); results.reload(); }} />
          {ev.canManage && ev.origin === 'imported' && running && (
            <Tooltip title={t("Follow this externally started job by reading its job.json every 20 s (only while the file has been quiet, so evalkit's writes are not disturbed)")}>
              <Space><Switch checked={ev.watch} onChange={async (w) => { await act(() => api.post(`/evaluations/${id}/watch`, { watch: w })); reload(); }} /><Typography.Text>{t('follow')}</Typography.Text></Space>
            </Tooltip>)}
          {ev.status === 'completed' && <Button icon={<FundOutlined />} onClick={() => navigate(`/reference/compare?evaluation=${id}`)}>{t('vs published models')}</Button>}
          {ev.status !== 'pending' && can('analysis') && <Button icon={<DiffOutlined />} onClick={() => navigate(`/analysis/compare?ids=${id}`)}>{t('Compare…')}</Button>}
          {ev.canManage && ev.jobDir && !running && <Tooltip title={t('Read the job folder again')}><Button icon={<SyncOutlined />} onClick={async () => { await act(() => api.post(`/evaluations/${id}/reimport`), (r) => t('{n} tasks re-imported', { n: r.imported })); results.reload(); }} /></Tooltip>}
          {ev.canManage && !running && <DeleteConfirm kind="evaluation" id={id} url={`/evaluations/${id}`} title={t('Delete this evaluation?')} description={t('The evalkit job folder is kept.')} onDone={() => navigate('/evaluations')}>
            <Button danger icon={<DeleteOutlined />} /></DeleteConfirm>}
          {ev.canManage && running && <DeleteConfirm kind="evaluation" id={id} url={`/evaluations/${id}?force=1`} ignore={['running']} title={t('Force stop and delete this evaluation?')} description={t('main.py is killed and its run slot freed. The evalkit job folder is kept.')}
            onDone={() => navigate('/evaluations')}>
            <Tooltip title={t('Force stop and delete')}><Button danger icon={<DeleteOutlined />} /></Tooltip></DeleteConfirm>}
        </Space>
      </div>
      {running && <div style={{ maxWidth: 520, marginBottom: 8 }}><EvalProgress progress={ev.progress} status={ev.status} /></div>}
      {ev.notes && <Alert type="info" message={ev.notes} style={{ marginBottom: 12 }} />}
      <Tabs activeKey={tab} onChange={(k) => { const n = new URLSearchParams(params); n.set('tab', k); setParams(n, { replace: true }); }} items={[
        { key: 'progress', label: tabLabel(t('Progress'), t('Where the run is: datasets done, running and waiting, with start time, elapsed and remaining time.')), children: <ProgressTab ev={ev} /> },
        { key: 'results', label: tabLabel(`${t('Results')}${results.data?.entries?.length ? ` (${results.data.entries.length})` : ''}`, t('The score of every benchmark (suite entry) with its metric, interval and number of documents.')), children: <ResultsTab ev={ev} results={results.data} onChanged={() => { results.reload(); reload(); }} /> },
        { key: 'samples', label: tabLabel(t('Samples'), t('Each document: the prompt, the model output, the expected answer and the score; the matching answer is highlighted.')), children: <SamplesTab ev={ev} tasks={tasks} initialTask={params.get('task')} /> },
        { key: 'breakdown', label: tabLabel(t('Breakdown'), t('Score per category (subject, difficulty, ...) with 95% intervals, and tokens / latency of correct vs wrong answers: where the model is weak.')), children: <BreakdownTab ev={ev} tasks={tasks} /> },
        { key: 'performance', label: tabLabel(t('Performance'), t('Speed and cost of the run, not quality: time per dataset, documents per minute, tokens, latency and request errors.')), children: <PerformanceTab tasks={tasks} /> },
        ...(can('analysis') && results.data?.entries?.length ? [{ key: 'report', label: tabLabel(t('Analysis report'), t('Scores against reference levels per domain, weakest subjects and what to train next; optionally explained by a teacher LLM.')), children: <EvaluationReportPanel ev={ev} /> }] : []),
        { key: 'log', label: tabLabel(running ? <Space size={4}>{t('Log')} <Tag color="processing" style={{ marginInlineEnd: 0 }}>{t('live')}</Tag></Space> : t('Log'), t("Everything main.py printed, plus the dashboard's own lines.")), children: <LogTab id={id} running={running} /> },
        { key: 'config', label: tabLabel(t('Configuration'), t('The model and suite settings this run used, the generated YAML and the command.')), children: <ConfigTab ev={ev} /> },
      ]} destroyInactiveTabPane />
    </>
  );
}

/** A tab title that explains itself on hover (the user guide has the details: "Evaluation details"). */
const tabLabel = (label, help) => <Tooltip title={help} mouseEnterDelay={0.4}><span>{label}</span></Tooltip>;

/** Training-stage tag: shows the checkpoint and lets the owner set or change it. */
function CheckpointTag({ ev, onSaved }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const act = useAction();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState(ev.checkpoint?.label || '');
  const [step, setStep] = useState(ev.checkpoint?.step ?? null);
  useEffect(() => { setLabel(ev.checkpoint?.label || ''); setStep(ev.checkpoint?.step ?? null); }, [ev.checkpoint?.label, ev.checkpoint?.step]);
  const text = cpLabel(ev);
  if (!text && !ev.canManage) return null;
  const save = async () => {
    const r = await act(() => api.patch(`/evaluations/${ev._id}`, { checkpoint: { label, step } }), t('checkpoint saved'));
    onSaved(r); setOpen(false);
  };
  const tag = (
    <Tag color={text ? 'purple' : 'default'} icon={<NodeIndexOutlined />} style={{ cursor: ev.canManage ? 'pointer' : 'default' }}>
      {text || t('set checkpoint')}
    </Tag>);
  if (!ev.canManage) return <Tooltip title={t('training checkpoint of this run')}>{tag}</Tooltip>;
  return (
    <Popover trigger="click" open={open} onOpenChange={setOpen} title={t('Checkpoint / training stage')} content={(
      <Space direction="vertical" style={{ width: 260 }}>
        <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} placeholder={t('label, e.g. sft-v2')} />
        <InputNumber value={step} onChange={setStep} min={0} style={{ width: '100%' }} placeholder={t('training step (optional)')} />
        <Space><Button type="primary" size="small" onClick={save}>{t('Save')}</Button>
          {can('analysis') && <Link to={`/analysis/progress?model=${encodeURIComponent(ev.modelName)}`}>{t('model progress →')}</Link>}</Space>
      </Space>)}>
      {tag}
    </Popover>);
}
