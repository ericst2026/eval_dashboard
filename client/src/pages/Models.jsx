import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Col, Collapse, Descriptions, Drawer, Dropdown, Form, Input, InputNumber, Popconfirm, Radio, Row, Select, Space,
  Switch, Table, Tag, Tooltip, Typography,
} from 'antd';
import {
  ApiOutlined, CopyOutlined, DeleteOutlined, DownOutlined, EditOutlined, ImportOutlined, PlusOutlined, UndoOutlined,
} from '@ant-design/icons';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { CodeBlock, FitTable, JsonInput, PageTitle, useAction, useApi, Visibility } from '../components/common.jsx';
import { fromNow } from '../format.js';
import CopyDialog from '../components/CopyDialog.jsx';
import { tk, useI18n } from '../i18n.jsx';

/** Where tokenizers are looked up by name; relative = from the folder that contains eval_project (server: evalkitSchema.js). */
const DEFAULT_TOKENIZER_PATH = 'eval_project\\data\\tokenizers';

const TEMPLATES = {
  vllm: {
    name: 'my-model', backend: 'vllm', endpoint: 'completions', served_model_name: 'org/model', base_urls: ['http://127.0.0.1:8000/v1'],
    max_concurrent_per_replica: 16, timeout_s: 900, retry: { max_retries: 3 }, max_length: 32768, max_gen_toks: 2048,
    gen_kwargs: { temperature: 0.0 }, apply_chat_template: true, system_instruction: null, api_key_env: null,
    tokenizer_path: DEFAULT_TOKENIZER_PATH,
  },
  hf: {
    name: 'my-local-model', backend: 'hf', model_path: '${DATA_DIR}/models/org/model', device: 'auto', dtype: 'auto', batch_size: 1,
    max_length: 4096, max_gen_toks: 1024, gen_kwargs: { temperature: 0.0 }, apply_chat_template: true, system_instruction: null,
    tokenizer_path: DEFAULT_TOKENIZER_PATH,
  },
  dummy: { name: 'my-dummy', backend: 'dummy', max_gen_toks: 64 },
};

/** profile config -> form values */
function toForm(cfg) {
  return {
    ...cfg,
    base_urls: (cfg.base_urls || []).join('\n'),
    retry_max: cfg.retry?.max_retries,
    thinking: cfg.thinking === true ? 'true' : cfg.thinking === false ? 'false' : 'unset',
  };
}

/** form values -> profile config (empty fields left out) */
function fromForm(v) {
  const cfg = { ...v };
  delete cfg.retry_max;
  cfg.base_urls = String(v.base_urls || '').split(/[\s,]+/).filter(Boolean);
  if (!cfg.base_urls.length) delete cfg.base_urls;
  if (v.retry_max !== undefined && v.retry_max !== null) cfg.retry = { max_retries: v.retry_max };
  if (v.thinking === 'true') cfg.thinking = true; else if (v.thinking === 'false') cfg.thinking = false; else delete cfg.thinking;
  for (const k of Object.keys(cfg)) if (cfg[k] === undefined || cfg[k] === '') delete cfg[k];
  if (cfg.backend !== 'hf') for (const k of ['model_path', 'device', 'dtype', 'batch_size']) delete cfg[k];
  if (cfg.backend !== 'vllm') for (const k of ['base_urls', 'served_model_name', 'endpoint', 'max_concurrent_per_replica', 'api_key_env', 'chat_extra_body']) delete cfg[k];
  return cfg;
}

function ModelForm({ form, backend, tokenizer }) {
  // task_gen_kwargs: settings per task inside a model profile (evalkit still applies them). They belong to the task:
  // new settings go to the Datasets page (generation settings of a task); old profiles show theirs read-only here.
  const legacyTaskKwargs = Form.useWatch('task_gen_kwargs', { form, preserve: true });
  const { t } = useI18n();
  const section = (title, children) => ({ key: title, label: t(title), children, forceRender: true });
  return (
    <Form form={form} layout="vertical" requiredMark="optional">
      <Row gutter={12}>
        <Col span={12}><Form.Item name="name" label={t('Name')} rules={[{ required: true, pattern: /^[A-Za-z0-9._-]+$/, message: t('letters, digits, . _ -') }]}>
          <Input placeholder="qwen3-8b-instruct" /></Form.Item></Col>
        <Col span={6}><Form.Item name="backend" label={t('Backend')} rules={[{ required: true }]}>
          <Select options={[{ value: 'vllm', label: t('vllm (server)') }, { value: 'hf', label: t('hf (local weights)') }, { value: 'dummy', label: t('dummy (random)') }]} /></Form.Item></Col>
        {backend === 'vllm' && <Col span={6}><Form.Item name="endpoint" label={t('Endpoint')} tooltip={t('completions: LL + PPL + GEN + EXEC; chat: generation only')}>
          <Select options={[{ value: 'completions' }, { value: 'chat' }]} /></Form.Item></Col>}
      </Row>
      <Form.Item name="description" label={t('Description')}><Input /></Form.Item>
      <Collapse size="small" defaultActiveKey={['Server', 'Local model', 'Generation', 'Chat template & thinking']} items={[
        backend === 'vllm' && section(tk('Server'), <>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="served_model_name" label={t('Served model name')} tooltip={t('the id GET /v1/models reports')}><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="api_key_env" label={t('API key env var')} tooltip={t('name of an environment variable; the key itself is never stored')}><Input placeholder="VLLM_API_KEY" /></Form.Item></Col>
          </Row>
          <Form.Item name="base_urls" label={t('Base URLs (one per replica, ending in /v1)')}><Input.TextArea rows={2} placeholder="http://10.0.0.5:8000/v1" /></Form.Item>
          <Row gutter={12}>
            <Col span={8}><Form.Item name="max_concurrent_per_replica" label={t('Concurrent requests / replica')}><InputNumber min={1} style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="timeout_s" label={t('Timeout (s)')}><InputNumber min={1} style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="retry_max" label={t('Max retries')}><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
          </Row>
          <Form.Item name="chat_extra_body" label={t('Extra JSON for chat requests')}><JsonInput rows={2} /></Form.Item>
        </>),
        backend === 'hf' && section(tk('Local model'), <>
          <Form.Item name="model_path" label={t('Model path')} tooltip={t('model folder (config.json + *.safetensors) or one .safetensors file; ${DATA_DIR} and ${PROJECT_ROOT} work')}
            rules={[{ required: true }]}><Input /></Form.Item>
          <Row gutter={12}>
            <Col span={8}><Form.Item name="device" label={t('Device')}><Select options={['auto', 'cpu', 'cuda', 'cuda:0', 'cuda:1'].map((v) => ({ value: v }))} /></Form.Item></Col>
            <Col span={8}><Form.Item name="dtype" label="dtype"><Select options={['auto', 'float32', 'bfloat16', 'float16'].map((v) => ({ value: v }))} /></Form.Item></Col>
            <Col span={8}><Form.Item name="batch_size" label={t('Batch size')}><Input placeholder={t('1 or auto')} /></Form.Item></Col>
          </Row>
        </>),
        section(tk('Generation'), <>
          <Row gutter={12}>
            <Col span={8}><Form.Item name="max_length" label={t('Context window (max_length)')}><InputNumber min={1} style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="max_gen_toks" label="max_gen_toks"><InputNumber min={1} style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="tokenizer" label={t('Tokenizer')} tooltip={t('local folder, or a model name looked up in the tokenizer path; empty = looked up from served_model_name')}><Input /></Form.Item></Col>
          </Row>
          <Form.Item name="tokenizer_path" label={t('Tokenizer path')}
            tooltip={t('folder the tokenizer is looked up in by name (dashboard setting; the YAML gets the folder found). Relative paths start at the folder that contains eval_project.')}
            extra={tokenizer?.folder && (tokenizer.error ? <Typography.Text type="danger">{tokenizer.error}</Typography.Text>
              : tokenizer.lookedUp && tokenizer.tokenizer ? t('{name} → {folder}', { name: tokenizer.lookedUp, folder: tokenizer.tokenizer })
                : t('searched in {folder}', { folder: tokenizer.folder }))}>
            <Input placeholder={DEFAULT_TOKENIZER_PATH} /></Form.Item>
          <Form.Item name="gen_kwargs" label={t('gen_kwargs (override the task YAMLs)')}><JsonInput placeholder='{"temperature": 0.0}' /></Form.Item>
          {legacyTaskKwargs && Object.keys(legacyTaskKwargs).length > 0 && (
            <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={t('task_gen_kwargs: settings per task in this model profile')}
              description={<>
                <div>{t('These settings belong to the task, not to the model: set them as the task\'s generation settings on the Datasets page, then remove them here. Until then evalkit still applies them; they win over the suite\'s settings.')}</div>
                <CodeBlock maxHeight={160}>{JSON.stringify(legacyTaskKwargs, null, 2)}</CodeBlock>
              </>}
              action={<Button size="small" danger onClick={() => form.setFieldValue('task_gen_kwargs', undefined)}>{t('Remove')}</Button>} />)}
        </>),
        section(tk('Chat template & thinking'), <>
          <Row gutter={12}>
            <Col span={8}><Form.Item name="apply_chat_template" label={t('Apply chat template')} valuePropName="checked"><Switch /></Form.Item></Col>
            <Col span={8}><Form.Item name="thinking" label={t('Thinking mode')} tooltip={t('reasoning models only; needs the chat template')}>
              <Select options={[{ value: 'unset', label: t('model has none') }, { value: 'true', label: t('thinking') }, { value: 'false', label: t('non-thinking') }]} /></Form.Item></Col>
            <Col span={8}><Form.Item name="think_end_token" label={t('Think end token')}><Input placeholder="</think>" /></Form.Item></Col>
          </Row>
          <Form.Item name="system_instruction" label={t('System instruction')}><Input.TextArea rows={2} /></Form.Item>
          <Form.Item name="chat_template_args" label="chat_template_args"><JsonInput rows={2} /></Form.Item>
        </>),
      ].filter(Boolean)} />
    </Form>
  );
}

function ModelDrawer({ open, model, template, onClose, onSaved }) {
  const { t } = useI18n();
  const [form] = Form.useForm();
  const backend = Form.useWatch('backend', form);
  const values = Form.useWatch([], form);
  const [preview, setPreview] = useState({ yaml: '', errors: [] });
  const [saving, setSaving] = useState(false);
  const [visibility, setVisibility] = useState('public');
  const act = useAction();
  const readOnly = Boolean(model) && !model.canEdit;
  const shared = Boolean(model) && !model.owner; // project profile: always public

  useEffect(() => {
    if (!open) return;
    setVisibility(model?.visibility || 'public');
    form.resetFields();
    form.setFieldsValue(toForm(model ? model.config : TEMPLATES[template || 'vllm']));
  }, [open, model, template, form]);

  useEffect(() => {
    if (!open || !values) return undefined;
    const timer = setTimeout(() => {
      api.post('/models/preview', { config: fromForm(values) }).then(setPreview).catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [open, values]);

  const save = async () => {
    await form.validateFields();
    setSaving(true);
    try {
      const config = fromForm(form.getFieldsValue(true));
      const body = shared ? { config } : { config, visibility };
      const saved = await act(() => (model ? api.put(`/models/${model._id}`, body) : api.post('/models', body)),
        (r) => (r.evaluationsUpdated ? t('model saved; {n} evaluation(s) are now {visibility}', { n: r.evaluationsUpdated, visibility: t(visibility) }) : t('model saved')));
      onSaved(saved);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer open={open} onClose={onClose} width={Math.min(1100, window.innerWidth)} destroyOnClose
      title={model ? (readOnly ? model.name : t('Edit {name}', { name: model.name })) : t('New model profile')}
      extra={readOnly ? <Button onClick={onClose}>{t('Close')}</Button>
        : <Space><Button onClick={onClose}>{t('Cancel')}</Button><Button type="primary" loading={saving} onClick={save}>{t('Save')}</Button></Space>}>
      {readOnly && <Alert type="info" showIcon style={{ marginBottom: 12 }} message={t('View only: model profiles are managed by administrators.')} />}
      {!readOnly && (
        <div style={{ marginBottom: 16 }}>
          <Typography.Text strong>{t('Who can use this model')}</Typography.Text>
          <div style={{ marginTop: 6 }}>
            <Radio.Group value={shared ? 'public' : visibility} disabled={shared} onChange={(e) => setVisibility(e.target.value)}
              optionType="button" buttonStyle="solid" options={[{ value: 'public', label: t('Public') }, { value: 'private', label: t('Private') }]} />
          </div>
          <Typography.Text type="secondary" style={{ fontSize: 13 }}>
            {shared ? t('Shared project profiles are always public.')
              : visibility === 'public' ? t('Everyone can evaluate this model and see its evaluations.')
                : t('Only you can evaluate this model and see its evaluations. Changing this also updates its existing evaluations.')}
          </Typography.Text>
        </div>
      )}
      {model?.source === 'project' && (
        <Alert type="info" showIcon style={{ marginBottom: 12 }}
          message={t('From eval_project {file}', { file: model.projectFile })}
          description={t('Edits are stored in the dashboard; the project file is never changed. When a run starts, the dashboard writes its own YAML unless the profile is identical to the project file.')} />
      )}
      <Row gutter={20}>
        <Col xs={24} lg={14}><fieldset disabled={readOnly} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
          <ModelForm form={form} backend={backend} tokenizer={preview.tokenizer} /></fieldset></Col>
        <Col xs={24} lg={10}>
          <Typography.Title level={5}>{t('YAML that main.py will read')}</Typography.Title>
          {preview.errors?.length > 0 && <Alert type="warning" showIcon style={{ marginBottom: 8 }} message={t('Not valid for evalkit yet')}
            description={<ul style={{ margin: 0, paddingLeft: 18 }}>{preview.errors.map((e) => <li key={e}>{e}</li>)}</ul>} />}
          <CodeBlock maxHeight={640}>{preview.yaml}</CodeBlock>
          {model?.comments && <><Typography.Title level={5} style={{ marginTop: 16 }}>{t('Notes from the project file')}</Typography.Title>
            <CodeBlock maxHeight={240}>{model.comments}</CodeBlock></>}
        </Col>
      </Row>
    </Drawer>
  );
}

export default function Models() {
  const { t } = useI18n();
  const { data, loading, reload } = useApi('/models');
  const [drawer, setDrawer] = useState({ open: false });
  const [checks, setChecks] = useState({});
  const [q, setQ] = useState('');
  const [copying, setCopying] = useState(null);
  const act = useAction();
  const { isAdmin, can } = useAuth();

  const rows = useMemo(() => (data || []).filter((m) => !q || `${m.name} ${m.description} ${m.config?.served_model_name || ''}`.toLowerCase().includes(q.toLowerCase())), [data, q]);

  const check = async (m) => {
    setChecks((c) => ({ ...c, [m._id]: { loading: true } }));
    try {
      const r = await api.post(`/models/${m._id}/check`);
      setChecks((c) => ({ ...c, [m._id]: r }));
    } catch (err) {
      setChecks((c) => ({ ...c, [m._id]: { error: err.message } }));
    }
  };

  const columns = [
    { title: t('Name'), dataIndex: 'name', sorter: (a, b) => a.name.localeCompare(b.name), render: (n, m) => (
      <Space direction="vertical" size={0}>
        <a onClick={() => setDrawer({ open: true, model: m })}><b>{n}</b></a>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>{m.description}</Typography.Text>
      </Space>) },
    { title: t('Backend'), render: (_, m) => <Space size={4} wrap><Tag>{m.config.backend}</Tag>{m.config.endpoint && <Tag>{m.config.endpoint}</Tag>}
      {m.config.thinking === true && <Tag color="purple">{t('thinking')}</Tag>}{m.config.apply_chat_template && <Tag color="geekblue">{t('chat template')}</Tag>}</Space>,
      filters: ['vllm', 'hf', 'dummy'].map((v) => ({ text: v, value: v })), onFilter: (v, m) => m.config.backend === v },
    { title: t('Serves / path'), responsive: ['xl'], render: (_, m) => <Typography.Text className="mono" type="secondary">
      {m.config.backend === 'vllm' ? `${m.config.served_model_name} @ ${(m.config.base_urls || []).join(', ')}` : m.config.model_path || '–'}</Typography.Text> },
    { title: t('Decoding'), responsive: ['xxl'], render: (_, m) => <Typography.Text className="mono" type="secondary">
      {m.config.gen_kwargs ? Object.entries(m.config.gen_kwargs).slice(0, 3).map(([k, v]) => `${k}=${v}`).join(' ') : '–'}</Typography.Text> },
    { title: t('Access'), render: (_, m) => <Visibility value={m.visibility} owner={m.owner ? (m.mine ? 'you' : m.ownerName) : 'shared'} />,
      filters: [{ text: t('public'), value: 'public' }, { text: t('private'), value: 'private' }, { text: t('mine'), value: 'mine' }],
      onFilter: (v, m) => (v === 'mine' ? m.mine : m.visibility === v) },
    { title: t('Source'), responsive: ['lg'], render: (_, m) => (m.source === 'project'
      ? <Tooltip title={m.projectFile}><Tag color={m.modified ? 'orange' : 'green'}>{m.modified ? t('project (edited)') : t('project')}</Tag></Tooltip>
      : <Tag color="blue">{t('dashboard')}</Tag>),
      filters: [{ text: t('project'), value: 'project' }, { text: t('dashboard'), value: 'dashboard' }], onFilter: (v, m) => m.source === v },
    { title: t('Evaluations'), dataIndex: 'nEvaluations', align: 'right', sorter: (a, b) => a.nEvaluations - b.nEvaluations,
      render: (n, m) => <Tooltip title={m.lastEvaluation ? t('last {when}', { when: fromNow(m.lastEvaluation) }) : ''}>{n}</Tooltip> },
    { title: t('Reachable'), render: (_, m) => {
      const c = checks[m._id];
      if (!c) return <Button size="small" icon={<ApiOutlined />} onClick={() => check(m)}>{t('Check')}</Button>;
      if (c.loading) return <Tag>{t('checking…')}</Tag>;
      if (c.error) return <Tag color="error">{c.error}</Tag>;
      return <Space direction="vertical" size={0}>{c.results.map((r) => (
        <Tooltip key={r.url} title={r.error || (r.models ? t('serves: {models}', { models: r.models.join(', ') }) : r.url)}>
          <Tag color={r.ok && r.servesModel !== false ? 'success' : r.ok ? 'warning' : 'error'}>
            {r.ok ? (r.servesModel === false ? t('up, model not served') : `ok${r.ms !== undefined ? ` ${r.ms} ms` : ''}`) : r.error}</Tag>
        </Tooltip>))}</Space>;
    } },
    { title: '', width: 140, render: (_, m) => (
      <Space size={0}>
        {m.canEdit && <Tooltip title={t('Edit')}><Button type="text" icon={<EditOutlined />} onClick={() => setDrawer({ open: true, model: m })} /></Tooltip>}
        {can('configure') && <Tooltip title={t('Copy')}><Button type="text" icon={<CopyOutlined />} onClick={() => setCopying(m)} /></Tooltip>}
        {m.canEdit && m.source === 'project' && m.modified && <Popconfirm title={t('Restore the settings of the project file?')} onConfirm={async () => { await act(() => api.post(`/models/${m._id}/reset`), t('restored')); reload(); }}>
          <Tooltip title={t('Restore project file')}><Button type="text" icon={<UndoOutlined />} /></Tooltip></Popconfirm>}
        {m.canEdit && <Popconfirm title={t('Delete {name}?', { name: m.name })} description={t('Results of its evaluations are kept.')} onConfirm={async () => { await act(() => api.del(`/models/${m._id}`), t('deleted')); reload(); }}>
          <Button type="text" danger icon={<DeleteOutlined />} /></Popconfirm>}
      </Space>) },
  ];

  return (
    <>
      <PageTitle title={t('Models')} sub={t('Model profiles (configs/models/*.yaml). Public models can be evaluated by everyone; private ones only by their owner.')}
        extra={[
          <Input.Search key="q" placeholder={t('search')} allowClear onChange={(e) => setQ(e.target.value)} style={{ width: 200 }} />,
          isAdmin && <Popconfirm key="i" title={t('Import configs/models/*.yaml from eval_project?')} description={t('New files are added; unchanged project profiles are refreshed; your edits are kept.')}
            onConfirm={async () => { await act(() => api.post('/models/import-project'), (r) => t('imported: {created} new, {updated} refreshed, {kept} kept', { created: r.created, updated: r.updated, kept: r.kept })); reload(); }}>
            <Button icon={<ImportOutlined />}>{t('Sync from project')}</Button></Popconfirm>,
          can('configure') && <Dropdown key="n" menu={{ items: [{ key: 'vllm', label: t('vLLM server') }, { key: 'hf', label: t('Local safetensors (hf)') }, { key: 'dummy', label: t('Dummy (random answers)') }],
            onClick: ({ key }) => setDrawer({ open: true, template: key }) }}>
            <Button type="primary" icon={<PlusOutlined />}>{t('New model')} <DownOutlined /></Button>
          </Dropdown>,
        ].filter(Boolean)} />
      <FitTable rowHeight={64} rowKey="_id" loading={loading} dataSource={rows} columns={columns} size="middle" pagination={{ hideOnSinglePage: true }}
        expandable={{ expandedRowRender: (m) => (
          <Descriptions size="small" column={{ xs: 1, md: 3 }} items={Object.entries(m.config).filter(([k]) => !['name', 'description'].includes(k))
            .map(([k, v]) => ({ key: k, label: k, children: <span className="mono">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</span> }))} />) }} />
      <ModelDrawer {...drawer} onClose={() => setDrawer({ open: false })} onSaved={() => { setDrawer({ open: false }); reload(); }} />
      <CopyDialog kind="model" item={copying} onClose={() => setCopying(null)}
        onCopied={async (c) => { await reload(); setDrawer({ open: true, model: { ...c, canEdit: true, mine: true } }); }} />
    </>
  );
}
