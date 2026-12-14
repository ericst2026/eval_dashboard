import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Alert, Button, Card, Col, Collapse, Descriptions, Form, Input, InputNumber, Radio, Row, Select, Space, Switch, Tag, Typography,
} from 'antd';
import {
  CaretRightOutlined, LockOutlined, SaveOutlined,
} from '@ant-design/icons';
import { api } from '../api.js';
import { CodeBlock, PageTitle, RequestTypes, useAction, useApi } from '../components/common.jsx';
import { fmtInt } from '../format.js';
import { useI18n } from '../i18n.jsx';

export default function NewEvaluation() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const act = useAction();
  const models = useApi('/models');
  const suites = useApi('/suites');
  const [form] = Form.useForm();
  const modelId = Form.useWatch('model', form);
  const suiteId = Form.useWatch('suite', form);
  const partial = Form.useWatch('partial', form);
  const sample = Form.useWatch('sample', form);
  const model = useApi(modelId ? `/models/${modelId}` : null);
  const suite = useApi(suiteId ? `/suites/${suiteId}` : null);
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    if (params.get('suite')) form.setFieldValue('suite', params.get('suite'));
    if (params.get('model')) form.setFieldValue('model', params.get('model'));
  }, [params, form]);

  const entryOptions = useMemo(() => (suite.data?.tasks || []).map((t) => ({ value: t.name })), [suite.data]);
  const isMock = model.data?.name === 'mock' || (model.data?.config?.base_urls || []).some((u) => /127\.0\.0\.1:8765|localhost:8765/.test(u));
  const needsJudge = suite.data?.stats?.needsJudge;

  const submit = async (start) => {
    const v = await form.validateFields();
    setBusy(start ? 'start' : 'save');
    try {
      const body = {
        model: v.model, suite: v.suite, name: v.name, notes: v.notes, start,
        checkpoint: (v.cpLabel || v.cpStep != null) ? { label: v.cpLabel || undefined, step: v.cpStep ?? undefined } : undefined,
        options: {
          limit: v.partial ? v.limit : undefined, sample: v.sample, seed: v.seed, samplingSeed: v.samplingSeed,
          bootstrapIters: v.bootstrapIters, tasks: v.tasks, exclude: v.exclude, judge: v.judge,
          rulerLengths: v.rulerLengths, startMock: v.startMock,
        },
      };
      const ev = await act(() => api.post('/evaluations', body), start ? t('evaluation started') : t('evaluation created (pending)'));
      navigate(`/evaluations/${ev._id}`);
    } finally {
      setBusy(null);
    }
  };

  const stats = suite.data?.stats;
  return (
    <>
      <PageTitle title={t('New evaluation')} sub={t('Pick a model and a test suite. Start writes the YAML files (if not identical to existing ones) and runs main.py.')} />
      <Row gutter={16}>
        <Col xs={24} xl={14}>
          <Card size="small">
            <Form form={form} layout="vertical" initialValues={{ partial: false, limit: 50, sample: 'first', seed: 1234, samplingSeed: 1234, bootstrapIters: 1000 }}>
              <Row gutter={12}>
                <Col xs={24} md={12}><Form.Item name="model" label={t('Model')} rules={[{ required: true, message: t('select a model') }]}>
                  <Select showSearch loading={models.loading} placeholder={t('model profile')}
                    optionFilterProp="search" options={(models.data || []).map((m) => ({ value: m._id, search: m.name,
                      label: <span>{m.visibility === 'private' && <LockOutlined style={{ marginRight: 6, opacity: 0.7 }} />}{m.name}
                        {!m.mine && m.ownerName && <span style={{ opacity: 0.55, marginLeft: 6, fontSize: 12 }}>· {m.ownerName}</span>}</span> }))} /></Form.Item></Col>
                <Col xs={24} md={12}><Form.Item name="suite" label={t('Test suite')} rules={[{ required: true, message: t('select a suite') }]}>
                  <Select showSearch optionFilterProp="label" loading={suites.loading} placeholder={t('suite')}
                    options={(suites.data || []).map((s) => ({ value: s._id, label: `${s.name} (${s.tasks.length})` }))} /></Form.Item></Col>
              </Row>
              <Form.Item name="name" label={t('Name')} tooltip={t('defaults to model · suite')}><Input placeholder={t('e.g. qwen3-8b nightly')} /></Form.Item>
              <Row gutter={12}>
                <Col xs={24} md={14}><Form.Item name="cpLabel" label={t('Checkpoint / training stage')} tooltip={t('optional: which training stage of the model this run measures (used by Analysis → Model progress)')}>
                  <Input placeholder={t('e.g. sft-v2, step-12000, epoch 3')} maxLength={80} /></Form.Item></Col>
                <Col xs={24} md={10}><Form.Item name="cpStep" label={t('Training step')} tooltip={t('optional number: orders the runs on the progress chart')}>
                  <InputNumber min={0} style={{ width: '100%' }} placeholder={t('e.g. 12000')} /></Form.Item></Col>
              </Row>

              <Form.Item label={t('Documents')}>
                <Space wrap>
                  <Form.Item name="partial" noStyle valuePropName="checked"><Switch checkedChildren={t('partial')} unCheckedChildren={t('full')} /></Form.Item>
                  {partial && <>
                    <Form.Item name="limit" noStyle rules={[{ required: true }]}><InputNumber min={0} step={10} addonAfter={t('per task')} style={{ width: 170 }} /></Form.Item>
                    <Form.Item name="sample" noStyle><Radio.Group optionType="button" options={[{ value: 'first', label: t('first N') }, { value: 'random', label: t('seeded random') }]} /></Form.Item>
                    {sample === 'random' && <Form.Item name="seed" noStyle><InputNumber addonBefore={t('seed')} style={{ width: 150 }} /></Form.Item>}
                  </>}
                </Space>
                <Typography.Paragraph type="secondary" style={{ fontSize: 12, margin: '4px 0 0' }}>{t('A count (200) or a fraction (0.1) of every leaf task. Suite entries with their own limit use the smaller one.')}</Typography.Paragraph>
              </Form.Item>

              <Row gutter={12}>
                <Col xs={24} md={12}><Form.Item name="tasks" label={t('Only these entries')} tooltip={t('--tasks: empty = the whole suite')}>
                  <Select mode="multiple" allowClear options={entryOptions} placeholder={t('whole suite')} /></Form.Item></Col>
                <Col xs={24} md={12}><Form.Item name="exclude" label={t('Exclude (names or globs)')} tooltip={t('--exclude, e.g. *gpqa*')}>
                  <Select mode="tags" tokenSeparators={[',', ' ']} placeholder="*gpqa*" /></Form.Item></Col>
              </Row>
              {needsJudge && <Form.Item name="judge" label={t('Judge model')} rules={[{ required: true, message: t('this suite has a judged evaluation') }]}
                tooltip={t('a model profile served by vLLM that grades the answers')}>
                <Select showSearch options={(models.data || []).filter((m) => m.config.backend === 'vllm').map((m) => ({ value: m.name }))} /></Form.Item>}
              {isMock && <Form.Item name="startMock" valuePropName="checked" label={t('Start the mock vLLM server for this run (--start-mock)')}><Switch /></Form.Item>}

              <Collapse size="small" items={[{ key: 'adv', label: t('Advanced'), children: (
                <Row gutter={12}>
                  <Col xs={12} md={8}><Form.Item name="samplingSeed" label={t('Sampling seed')} tooltip={t('use a different value for each repeated run of a sampling configuration')}><InputNumber style={{ width: '100%' }} /></Form.Item></Col>
                  <Col xs={12} md={8}><Form.Item name="bootstrapIters" label={t('Bootstrap iterations')} tooltip={t('stderr of non-mean metrics; 0 = skip')}><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
                  <Col xs={24} md={8}><Form.Item name="rulerLengths" label={t('RULER lengths')} tooltip={t("context lengths in tokens; capped at the model's max_length")}>
                    <Select mode="tags" placeholder="4096, 8192, 16384, 32768" tokenSeparators={[',', ' ']} /></Form.Item></Col>
                  <Col span={24}><Form.Item name="notes" label={t('Notes')}><Input.TextArea rows={2} /></Form.Item></Col>
                </Row>) }]} />

              <Space style={{ marginTop: 16 }}>
                <Button icon={<SaveOutlined />} loading={busy === 'save'} onClick={() => submit(false)}>{t('Create (pending)')}</Button>
                <Button type="primary" icon={<CaretRightOutlined />} loading={busy === 'start'} onClick={() => submit(true)}>{t('Create & start')}</Button>
              </Space>
            </Form>
          </Card>
        </Col>
        <Col xs={24} xl={10}>
          {model.data && (
            <Card size="small" title={<>{t('Model')} <Tag>{model.data.config.backend}</Tag></>}>
              <Descriptions size="small" column={1} items={[
                { label: t('Serves'), children: model.data.config.served_model_name || model.data.config.model_path || '–' },
                { label: t('Chat template'), children: model.data.config.apply_chat_template ? t('yes') : t('no') },
                { label: t('Thinking'), children: model.data.config.thinking === undefined ? '–' : String(model.data.config.thinking) },
                { label: t('Decoding'), children: <span className="mono">{JSON.stringify(model.data.config.gen_kwargs || {})}</span> },
              ]} />
              <Collapse ghost size="small" items={[{ key: 'y', label: 'YAML', children: <CodeBlock maxHeight={300}>{model.data.yaml}</CodeBlock> }]} />
            </Card>
          )}
          {suite.data && (
            <Card size="small" title={t('Suite')} style={{ marginTop: 16 }}>
              <Space wrap style={{ marginBottom: 8 }}>
                <Tag>{t('{n} entries', { n: stats.nEntries })}</Tag><Tag>{t('{n} leaf tasks', { n: stats.nLeafTasks })}</Tag>
                <Tag>{t('{n} documents (full)', { n: fmtInt(stats.nDocs) })}</Tag><RequestTypes types={stats.requestTypes} />
              </Space>
              {stats.nUnavailable > 0 && <Alert type="error" showIcon style={{ marginBottom: 8 }} message={t('{n} entries have no local data; exclude them or the run stops there', { n: stats.nUnavailable })} />}
              {model.data?.config?.thinking && stats.requestTypes.some((t) => t === 'LL' || t === 'PPL') && (
                <Alert type="warning" showIcon style={{ marginBottom: 8 }} message={t('Thinking-mode profiles run generation tasks only; evalkit refuses LL / PPL tasks.')} />)}
              {model.data?.config?.endpoint === 'chat' && stats.requestTypes.some((t) => t === 'LL' || t === 'PPL') && (
                <Alert type="warning" showIcon style={{ marginBottom: 8 }} message={t('The chat endpoint cannot score LL / PPL tasks; evalkit will refuse the suite.')} />)}
              <Collapse ghost size="small" items={[{ key: 'y', label: 'YAML', children: <CodeBlock maxHeight={300}>{suite.data.yaml}</CodeBlock> }]} />
            </Card>
          )}
        </Col>
      </Row>
    </>
  );
}
