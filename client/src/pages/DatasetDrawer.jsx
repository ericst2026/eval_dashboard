import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Descriptions, Drawer, Empty, Select, Space, Table, Tabs, Tag, Tooltip, Typography } from 'antd';
import { DeleteOutlined, ExperimentOutlined, LineChartOutlined, ReloadOutlined } from '@ant-design/icons';
import DeleteConfirm from '../components/DeleteConfirm.jsx';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { CodeBlock, JsonInput, RequestTypes, useAction, useApi } from '../components/common.jsx';
import { fmtDate, fmtInt, fmtMetric, fromNow } from '../format.js';
import { useI18n } from '../i18n.jsx';

const VERDICT = { ok: 'success', check: 'warning', change: 'error' };

export const isQ35 = (name) => /(^|_)q35_/.test(name || '');

/** Who made the benchmark, what it measures, how it is split, the settings its authors use, and the models evaluated on it. */
function AboutTab({ data }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const info = data.info;
  const models = data.evaluated?.models || [];
  return (
    <Space direction="vertical" style={{ width: '100%' }} size={16}>
      {isQ35(data.name) && <Alert type="info" showIcon message={t('A Qwen3.5 model-card task')}
        description={t('evalkit_q35_* tasks were added to eval_project to reproduce the scores of the Qwen3.5 model card: the same benchmark as the plain task, with the prompt, answer extraction and settings the card describes. Use them to compare with published Qwen3.5 numbers; use the plain task for the usual lm-eval setup.')} />}
      {info ? (
        <>
          <Descriptions size="small" bordered column={{ xs: 1, md: 2 }} items={[
            { label: t('Benchmark'), children: info.title || data.name, span: 2 },
            { label: t('Authors'), children: info.authors || '–' },
            { label: t('Organization'), children: info.organization || '–' },
            { label: t('Released'), children: info.released || '–' },
            { label: t('License'), children: info.license || data.license || '–' },
            { label: t('Paper'), span: 2, children: info.paper?.url ? <a href={info.paper.url} target="_blank" rel="noreferrer">{info.paper.title || info.paper.url}</a> : '–' },
            { label: t('Homepage / data'), span: 2, children: info.homepage ? <a href={info.homepage} target="_blank" rel="noreferrer">{info.homepage}</a> : '–' },
          ]} />
          {info.description && <Typography.Paragraph style={{ marginBottom: 0 }}>{info.description}</Typography.Paragraph>}
          {info.subjects && <div><Typography.Text strong>{t('Subjects')}</Typography.Text><Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>{info.subjects}</Typography.Paragraph></div>}
          {(info.recommended || info.verdict) && (
            <Card size="small" title={<Space>{t('Settings: official vs this project')}{info.verdict && <Tag color={VERDICT[info.verdict]}>{t(info.verdict)}</Tag>}</Space>}>
              {info.reason && <Typography.Paragraph>{info.reason}</Typography.Paragraph>}
              <Descriptions size="small" column={1} items={[
                info.recommended && { label: t('Official / model cards'), children: <SettingText value={info.recommended} /> },
                info.current && { label: t('This project'), children: <SettingText value={info.current} /> },
              ].filter(Boolean)} />
            </Card>
          )}
          {info.unverified && <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('Parts of this background could not be checked against a source; treat them as hints.')}</Typography.Text>}
        </>
      ) : (
        <Alert type="info" showIcon message={t('No background for this dataset yet')}
          description={t('Authors, paper and recommended settings come from datasets/info/benchmarks.json (see the developer guide). The task YAML and the Details tab show what eval_project runs.')} />
      )}
      <div>
        <Space style={{ marginBottom: 8 }} wrap>
          <Typography.Text strong>{t('Models evaluated on it')}</Typography.Text>
          <Typography.Text type="secondary">{t('{n} evaluation(s)', { n: data.evaluated?.nEvaluations || 0 })}</Typography.Text>
          {can('analysis') && models.length > 0 && <Link to={`/analysis/benchmark?entry=${encodeURIComponent(data.name)}`}>
            <Button size="small" icon={<LineChartOutlined />}>{t('Performance history')}</Button></Link>}
        </Space>
        {models.length ? (
          <Table size="small" rowKey="model" dataSource={models} pagination={{ pageSize: 10, hideOnSinglePage: true }} columns={[
            { title: t('Model'), dataIndex: 'model', render: (m, r) => <Link to={`/evaluations/${r.evaluation}`}>{m}</Link> },
            { title: t('Score'), dataIndex: 'value', align: 'right', render: (v, r) => <>{fmtMetric(v, r.metric)}{r.complete === false ? <Tooltip title={t('not every subtask finished')}> *</Tooltip> : ''}</> },
            { title: t('Metric'), dataIndex: 'metric', render: (m) => <span className="mono" style={{ fontSize: 12 }}>{m}</span> },
            { title: t('Suite'), dataIndex: 'suite' },
            { title: t('Finished'), dataIndex: 'finishedAt', render: fmtDate },
          ]} />
        ) : <Typography.Text type="secondary">{t('No finished evaluation includes this dataset yet.')}</Typography.Text>}
      </div>
    </Space>
  );
}

function SettingText({ value }) {
  if (value == null) return '–';
  if (typeof value === 'string') return value;
  return <span className="mono" style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>{Object.entries(value).filter(([k]) => k !== 'source' && k !== 'sources')
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join('\n')}</span>;
}

/** Example documents per subject: as the model sees the prompt, the target, and the choices. */
function SamplesTab({ name }) {
  const { t } = useI18n();
  const [per, setPer] = useState(3);
  const [state, setState] = useState({ loading: false, data: null, error: null });
  const [group, setGroup] = useState(null);
  const load = (refresh) => {
    setState((s) => ({ ...s, loading: true, error: null }));
    api.get(`/datasets/${encodeURIComponent(name)}/samples`, { per, ...(refresh ? { refresh: 1 } : {}) })
      .then((d) => { setState({ loading: false, data: d, error: null }); setGroup(d.groups?.[0]?.name ?? null); })
      .catch((e) => setState({ loading: false, data: null, error: e.message }));
  };
  useEffect(() => { setState({ loading: false, data: null, error: null }); setGroup(null); }, [name]);
  const data = state.data;
  const current = data?.groups?.find((g) => g.name === group);
  const byText = data?.by === 'subtask' ? t('by subtask (each subject is its own task)') : data?.by ? t('by the field "{field}" of the data', { field: data.by }) : t('one group');
  return (
    <Space direction="vertical" style={{ width: '100%' }} size={12}>
      <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
        {t('Builds the dataset offline in eval_project and shows the first documents of each subject: the prompt as the model sees it (without the few-shot examples), the expected answer and, for multiple choice, the choices. The first time takes up to a few minutes.')}
      </Typography.Paragraph>
      <Space wrap>
        <Select value={per} onChange={setPer} style={{ width: 150 }} options={[1, 3, 5, 10].map((n) => ({ value: n, label: t('{n} per subject', { n }) }))} />
        <Button type="primary" loading={state.loading} onClick={() => load(false)}>{data ? t('Show again') : t('Show samples')}</Button>
        {data && <Tooltip title={t('build again (after the data changed)')}><Button icon={<ReloadOutlined />} onClick={() => load(true)} loading={state.loading} /></Tooltip>}
      </Space>
      {state.error && <Alert type="error" showIcon message={state.error} />}
      {data && (
        <>
          <Space wrap>
            <Typography.Text>{t('{n} subject(s), {by}', { n: data.groups.length, by: byText })}</Typography.Text>
            <Select showSearch value={group} onChange={setGroup} style={{ minWidth: 320 }} optionFilterProp="label"
              options={data.groups.map((g) => ({ value: g.name, label: `${g.name}${g.n_docs != null ? ` (${fmtInt(g.n_docs)})` : ''}${g.error ? ` – ${t('error')}` : ''}` }))} />
          </Space>
          {data.note && <Alert type="info" showIcon message={data.note} />}
          {current?.error && <Alert type="error" showIcon message={current.error} />}
          {current?.samples?.length === 0 && !current.error && <Empty description={t('no documents')} />}
          {current?.samples?.map((s, i) => (
            <Card key={i} size="small" title={t('Sample {n}', { n: i + 1 })}>
              {s.prompt !== undefined && <><Typography.Text strong>{t('Prompt')}</Typography.Text><CodeBlock maxHeight={260}>{String(s.prompt)}</CodeBlock></>}
              {Array.isArray(s.choices) && <><Typography.Text strong>{t('Choices')}</Typography.Text>
                <ol start={0} style={{ marginTop: 4 }}>{s.choices.map((c, j) => <li key={j}><span className="mono" style={{ fontSize: 12 }}>{String(c)}</span></li>)}</ol></>}
              {s.target !== undefined && <><Typography.Text strong>{t('Target')}</Typography.Text>
                <CodeBlock maxHeight={160}>{Array.isArray(s.choices) && Number.isInteger(s.target) ? `${s.target} → ${s.choices[s.target]}` : String(s.target)}</CodeBlock></>}
              {['prompt_error', 'target_error', 'choices_error'].filter((k) => s[k]).map((k) => <Typography.Text key={k} type="danger" style={{ display: 'block', fontSize: 12 }}>{s[k]}</Typography.Text>)}
              {s.fields && <details><summary style={{ cursor: 'pointer' }}>{t('All fields of the document')}</summary><CodeBlock maxHeight={260}>{JSON.stringify(s.fields, null, 2)}</CodeBlock></details>}
            </Card>
          ))}
        </>
      )}
    </Space>
  );
}

/** Generation settings of the task itself (between the suite defaults and the entry's own gen_kwargs). */
function GenerationTab({ data, onSaved }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const act = useAction();
  const [value, setValue] = useState(data.genKwargs || undefined);
  useEffect(() => setValue(data.genKwargs || undefined), [data.genKwargs]);
  const editable = can('configure');
  const save = () => act(() => api.put(`/datasets/${encodeURIComponent(data.name)}/generation`, { genKwargs: value ?? null }), t('saved')).then(onSaved).catch(() => {});
  return (
    <Space direction="vertical" style={{ width: '100%' }} size={12}>
      <Typography.Paragraph style={{ marginBottom: 0 }}>
        {t('Settings that this task needs whatever model runs it: e.g. a large max_gen_toks for competition maths or long chain-of-thought answers, stop sequences (until) for a format, or the sampling its authors prescribe. New evaluations put them into every suite entry of this task.')}
      </Typography.Paragraph>
      <Alert type="info" showIcon message={t('Order in which generation settings apply (later wins)')}
        description={<>
          <ol style={{ margin: 0, paddingLeft: 18 }}>
            <li>{t("lm-eval's defaults (greedy, 256 tokens, stop at the few-shot delimiter), when the task YAML sets nothing")}</li>
            <li>{t('the task YAML of lm-eval / evalkit (generation_kwargs)')}</li>
            <li>{t("the model profile's gen_kwargs (a task designed to sample keeps its own sampling keys)")}</li>
            <li>{t('the suite entry: suite defaults, then')} <b>{t('these task settings')}</b>{t(", then the entry's own gen_kwargs")}</li>
            <li>{t("the model profile's task_gen_kwargs (old profiles only)")}</li>
          </ol>
          <div style={{ marginTop: 6 }}>{t("The model profile's max_gen_toks is used only when none of these sets a token limit. The evaluation itself adds no generation settings (only the sampling seed).")}</div>
        </>} />
      <JsonInput rows={6} value={value} onChange={setValue} placeholder='{"max_gen_toks": 32768}' />
      {data.info?.recommended && <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('Official / model cards')}: <SettingText value={data.info.recommended} /></Typography.Text>}
      {editable ? (
        <Space>
          <Button type="primary" onClick={save} disabled={JSON.stringify(value ?? null) === JSON.stringify(data.genKwargs ?? null)}>{t('Save')}</Button>
          {data.genKwargs && <Button onClick={() => setValue(undefined)}>{t('Clear')}</Button>}
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('Running and finished evaluations keep the settings they started with; Resume continues with those.')}</Typography.Text>
        </Space>
      ) : <Typography.Text type="secondary">{t('Users with the "configure" permission change these settings.')}</Typography.Text>}
    </Space>
  );
}

const statusTags = (t) => ({
  ok: <Tag color="success">{t('runnable')}</Tag>,
  partial: <Tooltip title={t('some leaf tasks have no local data')}><Tag color="warning">{t('partial')}</Tag></Tooltip>,
  unavailable: <Tooltip title={t('cannot run here: no local data, or it fails to build offline (see the row)')}><Tag color="error">{t('unavailable')}</Tag></Tooltip>,
  undefined: <Tooltip title={t('not checked yet: loaded from a JSON file and unknown to the eval_project catalog. "Sync from project" checks it if eval_project knows the name.')}><Tag>{t('not verified')}</Tag></Tooltip>,
});
const kindTags = (t) => ({ task: <Tag>{t('task')}</Tag>, group: <Tag color="geekblue">{t('group')}</Tag>, tag: <Tag color="cyan">{t('tag')}</Tag>, evaluation: <Tag color="purple">evalkit</Tag> });
export { statusTags, kindTags };

/** Technical details from the catalog and from "Inspect". */
function DetailsTab({ data }) {
  const { t } = useI18n();
  const STATUS_TAG = statusTags(t);
  const KIND_TAG = kindTags(t);
  const inspected = data.inspected?.tasks;
  return (
    <Space direction="vertical" style={{ width: '100%' }} size={16}>
      <Descriptions size="small" bordered column={{ xs: 1, md: 2 }} items={[
        { label: t('Kind'), children: KIND_TAG[data.kind] },
        { label: t('Status'), children: STATUS_TAG[data.status] },
        { label: t('Family'), children: data.family },
        { label: t('Request types'), children: <RequestTypes types={data.requestTypes} /> },
        { label: t('Dataset'), children: <span className="mono">{data.datasetPath}{data.datasetName ? ` / ${data.datasetName}` : ''}</span> },
        { label: t('Documents'), children: fmtInt(data.nDocs) },
        { label: t('Leaf tasks'), children: t('{n} runnable of {total}', { n: data.nAvailable ?? '–', total: data.nSubtasks ?? '–' }) },
        { label: t('Default few-shot'), children: data.defaultNumFewshot ?? t('task default') },
        { label: t('License'), children: data.license || '–' },
        { label: t('Revision'), children: <span className="mono">{data.revision || '–'}</span> },
        { label: t('Task YAML'), children: <span className="mono">{data.yamlPath || '–'}</span>, span: 2 },
        { label: t('Used by suites'), span: 2, children: data.inSuites?.length ? <Space wrap>{data.inSuites.map((s) => <Tag key={s}>{s}</Tag>)}</Space> : t('none') },
        { label: t('Detail'), span: 2, children: data.detail },
        { label: t('Source'), children: data.source },
        { label: t('Synced'), children: fromNow(data.syncedAt) },
      ]} />
      {data.unavailableSubtasks?.length > 0 && <Alert type="warning" showIcon
        message={t('{n} leaf task(s) cannot run here; a suite with this entry runs only the others or fails on them', { n: data.unavailableSubtasks.length })}
        description={<><div style={{ marginBottom: 6 }}>{data.detail}</div><Space size={[4, 4]} wrap>
          {data.unavailableSubtasks.map((u) => <Tag key={u}>{u}</Tag>)}</Space></>} />}
      {data.needsJudge && <Alert type="info" showIcon message={t('Needs a judge model: pick one in the evaluation options.')} />}
      {inspected ? (
        <>
          <Typography.Text type="secondary">{t('Inspected {when}', { when: fromNow(data.inspected.at) })}</Typography.Text>
          <Table size="small" rowKey="name" dataSource={inspected} pagination={{ pageSize: 20, hideOnSinglePage: true }} columns={[
            { title: t('Leaf task'), dataIndex: 'name' },
            { title: t('Status'), dataIndex: 'status', render: (s, r) => (s === 'ok' ? <Tag color="success">ok</Tag> : <Tooltip title={r.error}><Tag color="error">{t('error')}</Tag></Tooltip>) },
            { title: t('Type'), dataIndex: 'request_type', render: (rt) => <RequestTypes types={rt ? [rt] : []} /> },
            { title: t('Docs'), dataIndex: 'n_docs', align: 'right', render: fmtInt },
            { title: t('Split'), dataIndex: 'eval_split' },
            { title: t('Few-shot split'), dataIndex: 'fewshot_split', responsive: ['xl'] },
            { title: t('Choices'), dataIndex: 'avg_choices', align: 'right', render: (v) => (v > 1 ? v.toFixed(1) : '–') },
          ]} />
        </>
      ) : data.subtasks?.length > 0 && (
        <div>
          <Typography.Title level={5}>{t('Leaf tasks ({n})', { n: data.subtasks.length })}</Typography.Title>
          <Space wrap size={[4, 4]}>{data.subtasks.map((u) => <Tag key={u}>{u}</Tag>)}</Space>
        </div>
      )}
    </Space>
  );
}

export default function DatasetDrawer({ name, onClose, onDeleted }) {
  const { t } = useI18n();
  const { data, loading, setData, reload } = useApi(name ? `/datasets/${encodeURIComponent(name)}` : null);
  const { isAdmin } = useAuth();
  const [inspecting, setInspecting] = useState(false);
  const [tab, setTab] = useState('about');
  useEffect(() => setTab('about'), [name]);
  const act = useAction();
  const inspect = async () => {
    setInspecting(true);
    try {
      const d = await act(() => api.post(`/datasets/${encodeURIComponent(name)}/inspect`), t('inspected'));
      setData((old) => ({ ...old, ...d }));
      setTab('details');
    } finally {
      setInspecting(false);
    }
  };
  return (
    <Drawer open={Boolean(name)} onClose={onClose} width={Math.min(1000, window.innerWidth)} loading={loading}
      title={<Space wrap>{name}{data?.info?.title && data.info.title !== name && <Typography.Text type="secondary">{data.info.title}</Typography.Text>}</Space>}
      extra={isAdmin && <Space>
        <Tooltip title={t('Inspect: build the dataset offline in eval_project (Python, no model involved) to list its exact leaf tasks with request type, splits and number of documents. It updates "Documents" and "Request types" and shows which subtasks fail to build here.')}>
          <Button icon={<ExperimentOutlined />} loading={inspecting} onClick={inspect}>{t('Inspect')}</Button></Tooltip>
        {/* only entries added with Load JSON: catalog entries come from eval_project */}
        {data && data.source !== 'catalog' && <DeleteConfirm kind="dataset" id={name} url={`/datasets/${encodeURIComponent(name)}`} title={t('Delete {name}?', { name })}
          onDone={() => { onClose(); onDeleted?.(); }}>
          <Button danger icon={<DeleteOutlined />} aria-label={t('Delete')} /></DeleteConfirm>}
      </Space>}>
      {data && (
        <Tabs activeKey={tab} onChange={setTab} items={[
          { key: 'about', label: t('About'), children: <AboutTab data={data} /> },
          { key: 'samples', label: t('Samples'), children: <SamplesTab name={data.name} /> },
          { key: 'generation', label: <>{t('Generation settings')}{data.genKwargs ? ' •' : ''}</>, children: <GenerationTab data={data} onSaved={reload} /> },
          { key: 'details', label: t('Details'), children: <DetailsTab data={data} /> },
        ]} />
      )}
    </Drawer>
  );
}
