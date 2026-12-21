import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Col, Descriptions, Form, Input, InputNumber, Row, Select, Space, Switch, Table, Tag, Tooltip, Typography } from 'antd';
import { ApiOutlined, ReloadOutlined, RobotOutlined } from '@ant-design/icons';

const PROVIDER_DEFAULTS = {
  anthropic: { model: 'claude-opus-5-5', apiKeyEnv: 'ANTHROPIC_API_KEY', maxTokens: 16000, timeoutS: 300 },
  openai: { model: 'Qwen/Qwen3-32B', apiKeyEnv: 'VLLM_API_KEY', maxTokens: 4096, timeoutS: 600, disableThinking: true },
};
import { useI18n } from '../i18n.jsx';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { PageTitle, useAction, useApi } from '../components/common.jsx';
import RunSlots from '../components/RunSlots.jsx';

export default function System() {
  const { t } = useI18n();
  const { data, loading, reload } = useApi('/system');
  const act = useAction();
  const { isAdmin } = useAuth();
  const ok = (v) => (v ? <Tag color="success">{t('ok')}</Tag> : <Tag color="error">{t('problem')}</Tag>);
  return (
    <>
      <PageTitle title={t('System')} sub={t('Where the dashboard reads and writes, and what it runs')} />
      {data && !data.pythonInfo?.ok && <Alert type="error" showIcon style={{ marginBottom: 12 }} message={t('Python with lm_eval was not found')}
        description={t('{python}: {error}. Set PYTHON in .env to the interpreter eval_project uses.', { python: data.python, error: data.pythonInfo?.error })} />}
      {data && !data.evalProjectFound && <Alert type="error" showIcon style={{ marginBottom: 12 }} message={t('eval_project not found')} description={t('No main.py in {path}. Set EVAL_PROJECT in .env.', { path: data.evalProject })} />}
      <Card loading={loading}>
        {data && (
          <Space direction="vertical" style={{ width: '100%' }}>
            <Descriptions bordered size="small" column={1} items={[
              { label: 'Node.js', children: data.node },
              { label: 'MongoDB', children: <>{data.mongo} {ok(data.mongo)}</> },
              { label: 'eval_project', children: <><span className="mono">{data.evalProject}</span> {ok(data.evalProjectFound)}</> },
              { label: 'Python', children: <><span className="mono">{data.python}</span> {data.pythonInfo?.ok ? `Python ${data.pythonInfo.python}, lm_eval ${data.pythonInfo.lm_eval}` : ''} {ok(data.pythonInfo?.ok)}</> },
              { label: t('evalkit job output'), children: <><span className="mono">{data.jobsDir}</span> <Tag>{data.outputMode === 'dashboard' ? t('inside eval_dashboard (EVALKIT_OUTPUT_DIR)') : t("eval_project's own outputs/")}</Tag></> },
              { label: t('Generated YAML files'), children: <span className="mono">{data.generatedConfigDir}</span> },
              { label: t('Dataset JSON folder'), children: <span className="mono">{data.datasetJsonDir}</span> },
              { label: t('Import scans'), children: <span className="mono">{data.importJobDirs.join('; ')}</span> },
              { label: t('Concurrent runs'), children: t('{n} running, at most {max}', { n: data.running, max: data.maxConcurrentRuns }) },
              { label: t('Per-sample records in MongoDB'), children: data.importSamples ? t('yes') : t('no (IMPORT_SAMPLES=false)') },
            ]} />
            <Alert type="info" showIcon message={t('Settings live in eval_dashboard/.env (see .env.example); restart the server after changing them.')} />
          </Space>
        )}
      </Card>
      <div style={{ marginTop: 16 }}><RunSlots /></div>
      {isAdmin && <Alert type="info" showIcon style={{ marginTop: 16 }} message={<span>{t('The analysis LLM (vLLM / Claude) is configured on the')} <Link to="/settings">{t('Settings')}</Link> {t('page.')}</span>} />}
      {data && <RuntimeCard report={data.runtime} canRun={isAdmin} onWarmup={async () => {
        const r = await act(() => api.post('/system/warmup'), (rep) => (rep.ok ? t('Runtime folders ready') : t('Some runtime folders are not usable')));
        reload();
        return r;
      }} />}
    </>
  );
}

const GB = 1024 ** 3;

function RuntimeCard({ report, onWarmup, canRun }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); try { await onWarmup(); } catch { /* shown by useAction */ } finally { setBusy(false); } };
  const state = (d) => {
    if (d.error) return <Tag color={d.required ? 'error' : 'warning'}>{d.error}</Tag>;
    if (d.writable === null) return <Tag>{t('exists (not ours, not probed)')}</Tag>;
    return <Space size={4}><Tag color="success">{t('writable')}</Tag>{d.created && <Tag color="processing">{t('created')}</Tag>}</Space>;
  };
  return (
    <Card style={{ marginTop: 16 }} title={t('Runtime folder')}
      extra={canRun && <Button icon={<ReloadOutlined />} loading={busy} onClick={run}>{t('Run warmup')}</Button>}>
      {!report ? <Typography.Text type="secondary">{t('No warmup has run in this server process.')}</Typography.Text> : (
        <Space direction="vertical" style={{ width: '100%' }}>
          <Space wrap>
            {report.ok ? <Tag color="success">{t('ready')}</Tag> : <Tag color="error">{t('not usable')}</Tag>}
            <Typography.Text type="secondary">
              {t('last warmup {at} ({ms} ms)', { at: new Date(report.at).toLocaleString(), ms: report.ms })}
              {report.disk ? ` · ${t('{free} of {total} GB free', { free: (report.disk.free / GB).toFixed(1), total: (report.disk.total / GB).toFixed(0) })}` : ''}
              {report.cleaned?.length ? ` · ${t('removed {n} leftover file(s)', { n: report.cleaned.length })}` : ''}
            </Typography.Text>
          </Space>
          {report.warnings?.map((w) => <Alert key={w} type="warning" showIcon message={w} />)}
          <Table size="small" pagination={false} rowKey="key" dataSource={report.dirs} columns={[
            { title: t('Folder'), dataIndex: 'key', width: 130 },
            { title: t('Path'), dataIndex: 'path', render: (p, d) => <><div className="mono">{p}</div>{d.note && <Typography.Text type="secondary" style={{ fontSize: 12 }}>{d.note}</Typography.Text>}</> },
            { title: t('State'), width: 260, render: (_, d) => state(d) },
          ]} />
        </Space>
      )}
    </Card>
  );
}

/** Analysis LLM settings (admin): Claude or an OpenAI-compatible server for "AI analysis". */
export function LlmCard() {
  const { t } = useI18n();
  const act = useAction();
  const status = useApi('/analysis/llm');
  const profiles = useApi('/models');
  const [form] = Form.useForm();
  const provider = Form.useWatch('provider', form);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState(null);
  useEffect(() => { if (status.data) form.setFieldsValue(status.data); }, [status.data, form]);
  const save = async () => {
    const v = await form.validateFields();
    await act(() => api.put('/analysis/llm', v), t('saved'));
    status.reload();
  };
  const runTest = async () => {
    const v = await form.validateFields();
    setTesting(true); setTest(null);
    try { setTest(await api.post('/analysis/llm/test', v)); } catch (err) { setTest({ error: err.message }); } finally { setTesting(false); }
  };
  const [served, setServed] = useState(null);
  const [detecting, setDetecting] = useState(false);
  const detect = async () => {
    const baseUrl = form.getFieldValue('baseUrl');
    setDetecting(true);
    try {
      const list = await act(() => api.get('/analysis/llm/models', { baseUrl, apiKeyEnv: form.getFieldValue('apiKeyEnv') || undefined }),
        (x) => t('{n} model(s) served at {url}', { n: x.length, url: baseUrl }));
      setServed(list);
      if (list.length && !list.some((m) => m.id === form.getFieldValue('model'))) form.setFieldsValue({ model: list[0].id });
    } catch { setServed(null); } finally { setDetecting(false); }
  };
  const fromProfile = (id) => {
    const m = (profiles.data || []).find((x) => x._id === id);
    if (m) form.setFieldsValue({ provider: 'openai', baseUrl: (m.config.base_urls || [])[0] || '', model: m.config.served_model_name || m.name, apiKeyEnv: m.config.api_key_env || '' });
  };
  return (
    <Card style={{ marginTop: 16 }} title={<Space><RobotOutlined />{t('Analysis LLM')}</Space>}
      extra={status.data && (status.data.ready ? <Tag color="success">{t('ready')}</Tag> : <Tag>{t('not configured')}</Tag>)}>
      <Typography.Paragraph type="secondary">
        {t("A stronger model that reads a model's evaluation history and writes the training report and progress reviews (Analysis → Model progress → Training report / AI analysis; Benchmark view). By default an open model served by vLLM; enter another vLLM URL any time and press Detect to pick a served model. API keys are read from the server's environment (.env) and never stored.")}
      </Typography.Paragraph>
      <Form form={form} layout="vertical" requiredMark={false}>
        <Row gutter={16}>
          <Col xs={24} md={6}><Form.Item name="enabled" label={t('Enabled')} valuePropName="checked"><Switch /></Form.Item></Col>
          <Col xs={24} md={9}><Form.Item name="provider" label={t('Provider')}>
            <Select onChange={(v) => form.setFieldsValue(PROVIDER_DEFAULTS[v] || {})}
              options={[{ value: 'openai', label: t('vLLM / OpenAI-compatible server') }, { value: 'anthropic', label: 'Anthropic (Claude)' }]} /></Form.Item></Col>
          <Col xs={24} md={9}><Form.Item label={t('Fill from a model profile')}>
            <Select allowClear placeholder={t('a vLLM model profile')} onChange={fromProfile}
              options={(profiles.data || []).filter((m) => m.config.backend === 'vllm').map((m) => ({ value: m._id, label: m.name }))} /></Form.Item></Col>
          <Col xs={24} md={8}><Form.Item name="model" label={t('Model')} rules={[{ required: true }]}
            extra={provider === 'anthropic' ? t('e.g. claude-opus-5-5 (default), claude-sonnet-5-5, claude-fable-5-2')
              : t('served model name, e.g. Qwen/Qwen3-32B (default), Qwen/Qwen2.5-72B-Instruct, meta-llama/Llama-3.3-70B-Instruct')}>
            {provider === 'openai' && served?.length
              ? <Select showSearch options={served.map((m) => ({ value: m.id, label: `${m.id}${m.maxModelLen ? ` · ${m.maxModelLen} tokens` : ''}` }))} />
              : <Input />}</Form.Item></Col>
          <Col xs={24} md={8}><Form.Item name="baseUrl" label={provider === 'anthropic' ? t('Base URL (optional, for a gateway)') : t('Base URL (…/v1)')}
            rules={provider === 'openai' ? [{ required: true }] : []}>
            {provider === 'openai'
              ? <Input placeholder="http://10.0.0.5:8000/v1" addonAfter={<Tooltip title={t('ask the server which models it serves (GET /v1/models)')}>
                <a onClick={detect}>{detecting ? t('detecting…') : t('Detect')}</a></Tooltip>} />
              : <Input placeholder="https://api.anthropic.com" />}</Form.Item></Col>
          <Col xs={24} md={8}><Form.Item name="apiKeyEnv" label={t('API key environment variable')}
            extra={status.data && (status.data.keySet ? t('set on the server') : t('not set on the server'))}><Input placeholder="ANTHROPIC_API_KEY" /></Form.Item></Col>
          {provider === 'anthropic' && <Col xs={12} md={6}><Form.Item name="effort" label={t('Effort')}>
            <Select options={['low', 'medium', 'high', 'xhigh', 'max'].map((v) => ({ value: v }))} /></Form.Item></Col>}
          {provider === 'openai' && <Col xs={12} md={6}><Form.Item name="temperature" label={t('Temperature')}><InputNumber min={0} max={2} step={0.1} style={{ width: '100%' }} /></Form.Item></Col>}
          {provider === 'openai' && <Col xs={12} md={6}><Form.Item name="disableThinking" label={<Tooltip title={t('sends chat_template_kwargs.enable_thinking=false (Qwen3-style templates answer directly; other models ignore it)')}>{t('No thinking phase')}</Tooltip>} valuePropName="checked"><Switch /></Form.Item></Col>}
          <Col xs={12} md={6}><Form.Item name="maxTokens" label={t('Max tokens')}><InputNumber min={256} max={64000} step={1000} style={{ width: '100%' }} /></Form.Item></Col>
          <Col xs={12} md={6}><Form.Item name="timeoutS" label={t('Timeout (s)')}><InputNumber min={10} max={1800} style={{ width: '100%' }} /></Form.Item></Col>
        </Row>
      </Form>
      <Space wrap>
        <Button type="primary" onClick={save}>{t('Save')}</Button>
        <Button icon={<ApiOutlined />} loading={testing} onClick={runTest}>{t('Test connection')}</Button>
        {test && (test.error ? <Typography.Text type="danger">{test.error}</Typography.Text>
          : <Typography.Text type="success">{t('OK')}: “{test.reply}” · {test.model} · {test.ms} ms</Typography.Text>)}
      </Space>
    </Card>
  );
}
