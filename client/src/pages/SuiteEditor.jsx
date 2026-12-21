import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Alert, Button, Card, Col, ConfigProvider, Form, Input, InputNumber, Result, Row, Select, Space, Statistic, Table, Tag, Tooltip, Typography,
} from 'antd';
import { ArrowDownOutlined, ArrowUpOutlined, CopyOutlined, DeleteOutlined, ExperimentOutlined, SaveOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { CodeBlock, JsonInput, PageTitle, RequestTypes, useAction, useApi } from '../components/common.jsx';
import CopyDialog from '../components/CopyDialog.jsx';
import { useAuth } from '../auth.jsx';
import { fmtInt } from '../format.js';
import { useI18n } from '../i18n.jsx';

const EMPTY = { name: '', description: '', priority: 2, defaults: {}, tasks: [], exclude: [] };

/** One line under a suite entry: the settings the task brings by itself (empty fields of the entry fall back to these). */
function TaskDefaults({ value }) {
  const { t } = useI18n();
  if (!value) return null;
  const parts = [];
  if (value.num_fewshot !== null && value.num_fewshot !== undefined) parts.push(t('{n}-shot', { n: value.num_fewshot }));
  if (value.generation) parts.push(value.generation.length > 70 ? `${value.generation.slice(0, 70)}…` : value.generation);
  return (
    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
      <Tooltip title={<>{t('What the task does when the entry leaves a field empty (task YAML; see the Datasets page).')}{value.generation && <div style={{ marginTop: 4 }}>{value.generation}</div>}</>}>
        <span>{t('Task defaults')}: {parts.join(' · ') || '–'}</span>
      </Tooltip>
      {value.genKwargs && <Tooltip title={<>{t("The dataset's Generation settings (Datasets page). They apply in every suite; this entry's gen_kwargs win.")}<pre style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap' }}>{JSON.stringify(value.genKwargs, null, 1)}</pre></>}>
        <Tag color="blue" style={{ marginLeft: 6, fontSize: 11 }}>{t('+ dataset settings')}</Tag>
      </Tooltip>}
    </Typography.Text>
  );
}

export default function SuiteEditor() {
  const { t } = useI18n();
  const { id } = useParams();
  const navigate = useNavigate();
  const act = useAction();
  const { can } = useAuth();
  const isAdmin = can('configure'); // create / edit / copy suites: administrators and users with the `configure` permission
  const existing = useApi(id ? `/suites/${id}` : null);
  const options = useApi('/datasets/options');
  const [suite, setSuite] = useState(id ? null : EMPTY);
  const [preview, setPreview] = useState(null);
  const [adding, setAdding] = useState([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(null); // the suite as last loaded / saved (unsaved-changes check)
  const [copying, setCopying] = useState(false);

  useEffect(() => {
    if (existing.data) {
      const { name, description, priority, defaults, tasks, exclude } = existing.data;
      const loaded = { name, description, priority, defaults: defaults || {}, tasks: tasks.map(({ dataset, ...rest }) => rest), exclude: exclude || [] };
      setSuite(loaded);
      setSaved(loaded);
    }
  }, [existing.data]);

  useEffect(() => {
    if (!suite) return undefined;
    const timer = setTimeout(() => api.post('/suites/preview', suite).then(setPreview).catch(() => {}), 250);
    return () => clearTimeout(timer);
  }, [suite]);

  const byName = useMemo(() => new Map((options.data || []).map((d) => [d.name, d])), [options.data]);
  const infoByName = useMemo(() => new Map((preview?.tasks || []).map((k) => [k.name, k.dataset])), [preview]);
  // the task's own settings (task YAML + the dataset's Generation settings): what an empty field means
  const defaultsByName = useMemo(() => new Map((preview?.tasks || []).map((k) => [k.name, k.taskDefaults])), [preview]);
  const pickerOptions = useMemo(() => {
    const groups = { benchmarks: [], subtasks: [] };
    for (const d of options.data || []) {
      if (suite?.tasks.some((k) => k.name === d.name)) continue;
      (d.topLevel ? groups.benchmarks : groups.subtasks).push({
        value: d.name,
        label: <Space size={4}><span>{d.name}</span><RequestTypes types={d.requestTypes} />
          {d.kind !== 'task' && <Tag>{d.kind}</Tag>}{d.status === 'partial' && <Tag color="warning">{t('partial')}</Tag>}
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>{d.nDocs ? t('{n} docs', { n: fmtInt(d.nDocs) }) : ''}</Typography.Text></Space>,
      });
    }
    return [{ label: t('Benchmarks'), options: groups.benchmarks }, { label: t('Subtasks & tags'), options: groups.subtasks }];
  }, [options.data, suite, t]);

  if (!id && !isAdmin) return <Result status="403" title={t('No permission')} subTitle={t('Your account has no permission to create test suites. An administrator can grant it on the Users page.')} />;
  if (!suite) return null;
  const update = (patch) => setSuite((s) => ({ ...s, ...patch }));
  const setTask = (i, patch) => update({ tasks: suite.tasks.map((k, j) => (j === i ? { ...k, ...patch } : k)) });
  const move = (i, d) => {
    const tasks = [...suite.tasks];
    const [moved] = tasks.splice(i, 1);
    tasks.splice(i + d, 0, moved);
    update({ tasks });
  };

  const save = async () => {
    setSaving(true);
    try {
      const saved = await act(() => (id ? api.put(`/suites/${id}`, suite) : api.post('/suites', suite)), t('suite saved'));
      if (!id) navigate(`/suites/${saved._id}`, { replace: true });
      else existing.reload();
    } finally {
      setSaving(false);
    }
  };

  const stats = preview?.stats;
  const isProject = existing.data?.source === 'project';
  const readOnly = !isAdmin || Boolean(id && existing.data && !existing.data.canEdit);
  const dirty = Boolean(saved) && JSON.stringify(suite) !== JSON.stringify(saved);
  return (
    <>
      <PageTitle title={id ? t('Suite {name}', { name: existing.data?.name || '' }) : t('New test suite')} sub={readOnly ? t('The datasets and settings an evaluation with this suite runs') : t('Pick datasets, set few-shot counts, per-entry document limits and decoding protocol')}
        extra={[
          id && <Button key="e" icon={<ExperimentOutlined />} onClick={() => navigate(`/evaluations/new?suite=${id}`)}>{t('Evaluate')}</Button>,
          id && isAdmin && <Button key="c" icon={<CopyOutlined />} onClick={() => setCopying(true)}>{t('Copy')}</Button>,
          !readOnly && <Button key="s" type="primary" icon={<SaveOutlined />} loading={saving} disabled={Boolean(preview?.errors?.length)} onClick={save}>{t('Save')}</Button>,
        ].filter(Boolean)} />
      {readOnly && <Alert type="info" showIcon style={{ marginBottom: 12 }} message={t('View only: suites are managed by administrators.')} />}
      <CopyDialog kind="suite" item={copying ? existing.data : null} edited={dirty ? suite : null} onClose={() => setCopying(false)}
        onCopied={(c) => navigate(`/suites/${c._id}`)} />
      {isProject && !readOnly && <Alert type="info" showIcon style={{ marginBottom: 12 }} message={t('From eval_project {file}', { file: existing.data.projectFile })}
        description={t('Edits are stored in the dashboard only. Runs use the project file when the suite is unchanged, otherwise a generated YAML.')} />}
      <Row gutter={16}>
        <Col xs={24} xl={16}>
          <ConfigProvider componentDisabled={readOnly}>
          <Card size="small">
            <Form layout="vertical">
              <Row gutter={12}>
                <Col xs={24} md={10}><Form.Item label={t('Name')} required>
                  <Input value={suite.name} disabled={isProject} onChange={(e) => update({ name: e.target.value })} placeholder="my_suite" /></Form.Item></Col>
                <Col xs={12} md={4}><Form.Item label={t('Priority')} tooltip={t('lower = more important (shown first)')}>
                  <InputNumber value={suite.priority} onChange={(v) => update({ priority: v })} style={{ width: '100%' }} /></Form.Item></Col>
                <Col xs={12} md={5}><Form.Item label={t('Default few-shot')} tooltip={t("empty = each task's own default")}>
                  <InputNumber min={0} value={suite.defaults?.num_fewshot} onChange={(v) => update({ defaults: { ...suite.defaults, num_fewshot: v ?? undefined } })} style={{ width: '100%' }} /></Form.Item></Col>
                <Col xs={12} md={5}><Form.Item label={t('Default limit')} tooltip={t('documents per leaf task: a count (60) or a fraction (0.1)')}>
                  <InputNumber min={0} value={suite.defaults?.limit} onChange={(v) => update({ defaults: { ...suite.defaults, limit: v ?? undefined } })} style={{ width: '100%' }} /></Form.Item></Col>
              </Row>
              <Form.Item label={t('Description')}><Input value={suite.description} onChange={(e) => update({ description: e.target.value })} /></Form.Item>
              <Form.Item label={t('Add datasets')}>
                <Space.Compact style={{ width: '100%' }}>
                  <Select mode="multiple" showSearch value={adding} onChange={setAdding} options={pickerOptions} placeholder={t('search 1,400+ datasets: mmlu, gsm8k, ifeval…')}
                    style={{ width: '100%' }} optionFilterProp="value" loading={options.loading} maxTagCount="responsive" />
                  <Button type="primary" disabled={!adding.length} onClick={() => { update({ tasks: [...suite.tasks, ...adding.map((name) => ({ name }))] }); setAdding([]); }}>{t('Add')}</Button>
                </Space.Compact>
              </Form.Item>
            </Form>
            <Table size="small" rowKey="name" dataSource={suite.tasks} pagination={false}
              locale={{ emptyText: t('No datasets yet: add some above') }}
              columns={[
                { title: '#', width: 40, render: (_, __, i) => i + 1 },
                { title: t('Dataset'), dataIndex: 'name', render: (n) => {
                  const d = infoByName.get(n) || byName.get(n);
                  return <Space direction="vertical" size={0}><b>{n}</b>
                    {!d ? <Tag color="error">{t('unknown to the catalog')}</Tag> : <Space size={4}><RequestTypes types={d.requestTypes} />
                      {d.status !== 'ok' && <Tag color={d.status === 'partial' ? 'warning' : 'error'}>{d.status}</Tag>}
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>{d.nSubtasks > 1 ? t('{n} subtasks · ', { n: d.nSubtasks }) : ''}{d.nDocs ? t('{n} docs', { n: fmtInt(d.nDocs) }) : ''}</Typography.Text></Space>}
                    <TaskDefaults value={defaultsByName.get(n)} />
                  </Space>;
                } },
                { title: <Tooltip title={t("empty = the suite default, else the task's own (shown in grey)")}>{t('Few-shot')}</Tooltip>, width: 100, render: (_, k, i) => {
                  const own = defaultsByName.get(k.name)?.num_fewshot;
                  return <InputNumber size="small" min={0} value={k.num_fewshot} placeholder={String(suite.defaults?.num_fewshot ?? own ?? t('default'))} onChange={(v) => setTask(i, { num_fewshot: v ?? undefined })} />;
                } },
                { title: <Tooltip title={t('documents per leaf task: count or fraction')}>{t('Limit')}</Tooltip>, width: 100, render: (_, k, i) => <InputNumber size="small" min={0} value={k.limit} placeholder={t('all')} onChange={(v) => setTask(i, { limit: v ?? undefined })} /> },
                { title: <Tooltip title={t("Settings of this suite's protocol for the dataset. They override the task YAML and the dataset's Generation settings key by key.")}>{t('gen_kwargs (protocol)')}</Tooltip>, width: 220, render: (_, k, i) => <JsonInput rows={1} value={k.gen_kwargs} placeholder='{"temperature": 0.2}' onChange={(v) => setTask(i, { gen_kwargs: v })} /> },
                !readOnly && { title: '', width: 110, render: (_, __, i) => <Space size={0}>
                  <Button size="small" type="text" icon={<ArrowUpOutlined />} disabled={i === 0} onClick={() => move(i, -1)} />
                  <Button size="small" type="text" icon={<ArrowDownOutlined />} disabled={i === suite.tasks.length - 1} onClick={() => move(i, 1)} />
                  <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => update({ tasks: suite.tasks.filter((_, j) => j !== i) })} />
                </Space> },
              ].filter(Boolean)} />
            <Form layout="vertical" style={{ marginTop: 16 }}>
              <Form.Item label={t('Exclude leaf tasks (globs)')} tooltip={t('e.g. *gpqa* : tasks whose data is not local')}>
                <Select mode="tags" value={suite.exclude} onChange={(v) => update({ exclude: v })} placeholder="*gpqa*" tokenSeparators={[',', ' ']} />
              </Form.Item>
            </Form>
          </Card>
          </ConfigProvider>
        </Col>
        <Col xs={24} xl={8}>
          <Card size="small" title={t('Size')}>
            <Row gutter={8}>
              <Col span={8}><Statistic title={t('Entries')} value={stats?.nEntries ?? 0} /></Col>
              <Col span={8}><Statistic title={t('Leaf tasks')} value={stats?.nLeafTasks ?? 0} /></Col>
              <Col span={8}><Statistic title={t('Documents')} value={stats?.nDocs ?? 0} formatter={(v) => fmtInt(Number(v))} /></Col>
            </Row>
            <div style={{ marginTop: 8 }}><RequestTypes types={stats?.requestTypes} /></div>
            {stats?.nUnknown > 0 && <Alert style={{ marginTop: 8 }} type="warning" showIcon message={stats.nUnknown > 1 ? t('{n} entries are not in the dataset catalog', { n: stats.nUnknown }) : t('{n} entry is not in the dataset catalog', { n: stats.nUnknown })} description={t('evalkit will reject unknown names; sync the catalog if you added tasks to eval_project.')} />}
            {stats?.nUnavailable > 0 && <Alert style={{ marginTop: 8 }} type="error" showIcon message={stats.nUnavailable > 1 ? t('{n} entries have no local data', { n: stats.nUnavailable }) : t('{n} entry has no local data', { n: stats.nUnavailable })} />}
            {stats?.needsJudge && <Alert style={{ marginTop: 8 }} type="info" showIcon message={t('Contains a judged evaluation: choose a judge model when you start it.')} />}
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('Document counts are known for catalog-inspected datasets; use Inspect on the Datasets page for the rest.')}</Typography.Text>
          </Card>
          <Card size="small" title="YAML" style={{ marginTop: 16 }}>
            {preview?.errors?.length > 0 && <Alert type="warning" showIcon style={{ marginBottom: 8 }} message={preview.errors.join('; ')} />}
            <CodeBlock maxHeight={520}>{preview?.yaml}</CodeBlock>
          </Card>
        </Col>
      </Row>
    </>
  );
}
