import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Alert, App, Button, Descriptions, Drawer, Input, Modal, Popconfirm, Segmented, Select, Space, Switch, Table, Tag, Tooltip, Typography, Upload,
} from 'antd';
import { CloudSyncOutlined, ExperimentOutlined, MinusCircleOutlined, PlusOutlined, SafetyCertificateOutlined, UploadOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { fitPagination, PageTitle, RequestTypes, useAction, useApi, useFitPageSize } from '../components/common.jsx';
import { fmtDate, fmtInt, fromNow } from '../format.js';
import { useSocketEvent } from '../socket.js';
import { useI18n } from '../i18n.jsx';

const statusTags = (t) => ({
  ok: <Tag color="success">{t('runnable')}</Tag>,
  partial: <Tooltip title={t('some leaf tasks have no local data')}><Tag color="warning">{t('partial')}</Tag></Tooltip>,
  unavailable: <Tooltip title={t('cannot run here: no local data, or it fails to build offline (see the row)')}><Tag color="error">{t('unavailable')}</Tag></Tooltip>,
  undefined: <Tooltip title={t('not checked yet: loaded from a JSON file and unknown to the eval_project catalog. "Sync from project" checks it if eval_project knows the name.')}><Tag>{t('not verified')}</Tag></Tooltip>,
});
const kindTags = (t) => ({ task: <Tag>{t('task')}</Tag>, group: <Tag color="geekblue">{t('group')}</Tag>, tag: <Tag color="cyan">{t('tag')}</Tag>, evaluation: <Tag color="purple">evalkit</Tag> });

function DatasetDrawer({ name, onClose }) {
  const { t } = useI18n();
  const STATUS_TAG = statusTags(t);
  const KIND_TAG = kindTags(t);
  const { data, loading, setData } = useApi(name ? `/datasets/${encodeURIComponent(name)}` : null);
  const { isAdmin } = useAuth();
  const [inspecting, setInspecting] = useState(false);
  const act = useAction();
  const inspect = async () => {
    setInspecting(true);
    try {
      setData(await act(() => api.post(`/datasets/${encodeURIComponent(name)}/inspect`), t('inspected')));
    } finally {
      setInspecting(false);
    }
  };
  const inspected = data?.inspected?.tasks;
  return (
    <Drawer open={Boolean(name)} onClose={onClose} width={Math.min(900, window.innerWidth)} title={name} loading={loading}
      extra={isAdmin && <Tooltip title={t('Build the dataset offline in eval_project (python) to get its exact leaf tasks, types and document counts')}>
        <Button icon={<ExperimentOutlined />} loading={inspecting} onClick={inspect}>{t('Inspect')}</Button></Tooltip>}>
      {data && (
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
          {data.unavailableSubtasks?.length > 0 && <Alert type="warning" showIcon style={{ marginBottom: 12 }}
            message={t('{n} leaf task(s) cannot run here; a suite with this entry runs only the others or fails on them', { n: data.unavailableSubtasks.length })}
            description={<><div style={{ marginBottom: 6 }}>{data.detail}</div><Space size={[4, 4]} wrap>
              {data.unavailableSubtasks.map((u) => <Tag key={u}>{u}</Tag>)}</Space></>} />}
          {data.needsJudge && <Alert type="info" showIcon message={t('Needs a judge model: pick one in the evaluation options.')} />}
          {inspected ? (
            <Table size="small" rowKey="name" dataSource={inspected} pagination={{ pageSize: 20, hideOnSinglePage: true }} columns={[
              { title: t('Leaf task'), dataIndex: 'name' },
              { title: t('Status'), dataIndex: 'status', render: (s, r) => (s === 'ok' ? <Tag color="success">ok</Tag> : <Tooltip title={r.error}><Tag color="error">{t('error')}</Tag></Tooltip>) },
              { title: t('Type'), dataIndex: 'request_type', render: (rt) => <RequestTypes types={rt ? [rt] : []} /> },
              { title: t('Docs'), dataIndex: 'n_docs', align: 'right', render: fmtInt },
              { title: t('Split'), dataIndex: 'eval_split' },
              { title: t('Few-shot split'), dataIndex: 'fewshot_split', responsive: ['xl'] },
              { title: t('Choices'), dataIndex: 'avg_choices', align: 'right', render: (v) => (v > 1 ? v.toFixed(1) : '–') },
            ]} />
          ) : data.subtasks?.length > 0 && (
            <div>
              <Typography.Title level={5}>{t('Leaf tasks ({n})', { n: data.subtasks.length })}</Typography.Title>
              <Space wrap size={[4, 4]}>{data.subtasks.map((u) => <Tag key={u}>{u}</Tag>)}</Space>
            </div>
          )}
        </Space>
      )}
    </Drawer>
  );
}

/** "Add datasets": pick candidates (pending, runnable) and add them to the inventory. */
function AddDatasetsDialog({ open, onClose, onAdded }) {
  const { t } = useI18n();
  const KIND_TAG = kindTags(t);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const act = useAction();
  const { data, loading } = useApi(open ? '/datasets' : null, { inventory: 'pending', topLevel: 'true', status: 'ok,partial', q: q || undefined, pageSize: 100, sort: 'name' });
  const add = async () => {
    setBusy(true);
    try {
      await act(() => api.post('/datasets/inventory', { names: picked }), (r) => t('{n} dataset(s) added', { n: r.added }));
      setPicked([]); onAdded();
    } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onCancel={onClose} width={Math.min(900, window.innerWidth - 32)} title={t('Add datasets')}
      okText={picked.length ? t('Add {n}', { n: picked.length }) : t('Add')} okButtonProps={{ disabled: !picked.length, loading: busy }} onOk={add}>
      <Typography.Paragraph type="secondary">
        {t('Candidates are datasets eval_project can run that no suite uses yet. Added datasets appear on the Datasets page; adding one to a suite adds it automatically.')}
      </Typography.Paragraph>
      <Input.Search placeholder={t('search: mmlu, gsm8k, ifeval, family, dataset path…')} allowClear onSearch={setQ} style={{ marginBottom: 8 }} autoFocus />
      <Table size="small" rowKey="name" loading={loading} dataSource={data?.items || []} pagination={{ pageSize: 10, showTotal: (n) => t('{n} candidates', { n: fmtInt(data?.total ?? n) }) }}
        rowSelection={{ selectedRowKeys: picked, onChange: setPicked, preserveSelectedRowKeys: true }}
        columns={[
          { title: t('Name'), dataIndex: 'name', render: (n, r) => <Space direction="vertical" size={0}><b>{n}</b>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{[r.family, r.datasetPath].filter(Boolean).join(' · ')}</Typography.Text></Space> },
          { title: t('Kind'), dataIndex: 'kind', render: (k) => KIND_TAG[k] },
          { title: t('Type'), dataIndex: 'requestTypes', render: (rt) => <RequestTypes types={rt} /> },
          { title: t('Docs'), dataIndex: 'nDocs', align: 'right', render: (n) => <span className="tabular">{fmtInt(n)}</span> },
        ]} />
    </Modal>
  );
}

export default function Datasets() {
  const { t } = useI18n();
  const STATUS_TAG = statusTags(t);
  const KIND_TAG = kindTags(t);
  const [filters, setFilters] = useState({ inventory: 'active', topLevel: true, status: [], kind: [], family: [], requestType: [], suite: [], q: '' });
  const [adding, setAdding] = useState(false);
  const fit = useFitPageSize({ rowHeight: 56 });
  const [pageState, setPageState] = useState({ page: 1, sort: 'name', order: 'asc' });
  const page = { ...pageState, pageSize: fit.pageSize };
  const setPage = (f) => setPageState((cur) => { const n = typeof f === 'function' ? f({ ...cur, pageSize: fit.pageSize }) : f; const { pageSize, ...rest } = n; return rest; });
  const [open, setOpen] = useState(null);
  const { data, loading, reload } = useApi('/datasets', { ...filters, topLevel: filters.topLevel ? 'true' : undefined, ...page });
  const facets = useApi('/datasets/facets');
  const suites = useApi('/suites');
  const [sync, setSync] = useState(null);
  const act = useAction();
  const { message } = App.useApp();
  const { isAdmin } = useAuth();

  useEffect(() => { if (facets.data?.sync) setSync(facets.data.sync); }, [facets.data]);
  useSocketEvent('datasets:sync', (s) => {
    setSync(s);
    if (!s.running) { reload(); facets.reload(); }
  });
  useSocketEvent('datasets:changed', () => { reload(); facets.reload(); });

  const set = (k) => (v) => { setFilters((f) => ({ ...f, [k]: v })); setPage((p) => ({ ...p, page: 1 })); };
  const opt = (list) => (list || []).map((x) => ({ value: x.value, label: `${x.value} (${x.count})` }));

  const upload = async (file) => {
    const text = await file.text();
    let payload;
    try { payload = JSON.parse(text); } catch (err) { await act(() => Promise.reject(new Error(t('not JSON: {message}', { message: err.message })))); return false; }
    const r = await act(() => api.post('/datasets/upload', { filename: file.name, payload }), (x) => t('{n} datasets loaded from {file} and listed under "In use"', { n: x.loaded, file: x.file }));
    if (r?.unverified) message.warning(t('{n} of them are not in the eval_project catalog (status "not verified"): evalkit can only run names it knows.', { n: r.unverified }), 8);
    setFilters((f) => ({ ...f, inventory: 'active' }));
    reload(); facets.reload();
    return false;
  };

  return (
    <>
      <PageTitle title={t('Datasets')} sub={t('The datasets your test suites use (plus ones you added). Candidates: everything else eval_project can really run here.')}
        extra={[
          ...(isAdmin ? [
          <Button key="add" type="primary" icon={<PlusOutlined />} onClick={() => setAdding(true)}>{t('Add datasets')}</Button>,
          <Upload key="u" accept=".json,application/json" showUploadList={false} beforeUpload={upload}>
            <Tooltip title={t('Load a dataset JSON file. It is saved in eval_dashboard/datasets/ and loaded at every start.')}><Button icon={<UploadOutlined />}>{t('Load JSON')}</Button></Tooltip>
          </Upload>,
          <Tooltip key="v" title={t('Build every leaf task of eval_project offline (~5 min) to find out which really run, then re-export')}>
            <Popconfirm title={t('Verify all datasets?')} description={t('Builds ~1,300 tasks offline with 4 Python workers (about 5 minutes).')}
              onConfirm={() => act(() => api.post('/datasets/sync', { verify: true }), t('verification started'))}>
              <Button icon={<SafetyCertificateOutlined />} disabled={sync?.running}>{t('Verify all')}</Button></Popconfirm></Tooltip>,
          <Tooltip key="s" title={t('Re-export the catalog from eval_project with the last verification (python, ~30 s) and load it')}>
            <Button icon={<CloudSyncOutlined />} loading={sync?.running}
              onClick={() => act(() => api.post('/datasets/sync'), t('sync started'))}>{t('Sync from project')}</Button></Tooltip>,
        ] : [])]} />
      {sync?.running && <Alert type="info" showIcon style={{ marginBottom: 12 }}
        message={sync.phase === 'verifying' ? t('Verifying every dataset (building each task offline, about 5 minutes)…') : t('Exporting the catalog from eval_project…')} />}
      {!sync?.running && sync?.verifiedAt && <Typography.Paragraph type="secondary" style={{ marginTop: -8 }}>
        {t('Runnable status verified {date}: a dataset is listed as ok only when all its leaf tasks load their documents offline.', { date: fmtDate(sync.verifiedAt) })}</Typography.Paragraph>}
      {sync?.lastError && <Alert type="error" showIcon closable style={{ marginBottom: 12 }} message={t('Last sync failed')} description={sync.lastError} />}
      <Space wrap style={{ marginBottom: 12 }}>
        <Segmented value={filters.inventory} onChange={set('inventory')} options={[
          { value: 'active', label: t('In use ({n})', { n: fmtInt(facets.data?.inventory?.active) }) },
          { value: 'pending', label: t('Candidates ({n})', { n: fmtInt(facets.data?.inventory?.pending) }) },
        ]} />
        <Input.Search placeholder={t('name, dataset path, family')} allowClear style={{ width: 240 }} onSearch={set('q')} />
        <Select mode="multiple" allowClear placeholder={t('status')} style={{ minWidth: 160 }} value={filters.status} onChange={set('status')} options={opt(facets.data?.statuses)} />
        <Select mode="multiple" allowClear placeholder={t('kind')} style={{ minWidth: 140 }} value={filters.kind} onChange={set('kind')} options={opt(facets.data?.kinds)} />
        <Select mode="multiple" allowClear placeholder={t('request type')} style={{ minWidth: 150 }} value={filters.requestType} onChange={set('requestType')} options={opt(facets.data?.requestTypes)} />
        <Select mode="multiple" allowClear showSearch placeholder={t('family')} style={{ minWidth: 180 }} value={filters.family} onChange={set('family')} options={opt(facets.data?.families)} />
        <Select mode="multiple" allowClear showSearch placeholder={t('used by suite')} style={{ minWidth: 180 }} value={filters.suite} onChange={set('suite')}
          options={(suites.data || []).map((s) => ({ value: s.name }))} />
        <Space><Switch checked={filters.topLevel} onChange={set('topLevel')} /><Typography.Text>{t('benchmarks only (hide subtasks)')}</Typography.Text></Space>
      </Space>
      <div ref={fit.ref}>
      <Table rowKey="name" loading={loading} dataSource={data?.items || []} size="small"
        pagination={fitPagination(fit, { current: page.page, total: data?.total, showTotal: (n) => t('{n} datasets', { n: fmtInt(n) }) })}
        onChange={(p, _f, sorter) => setPage({ page: p.current, pageSize: p.pageSize, sort: sorter.field || 'name', order: sorter.order === 'descend' ? 'desc' : 'asc' })}
        onRow={(r) => ({ onClick: () => setOpen(r.name), style: { cursor: 'pointer' } })}
        columns={[
          { title: t('Name'), dataIndex: 'name', sorter: true, render: (n, r) => <Space direction="vertical" size={0}><b>{n}</b>
            {r.description && <Typography.Text type="secondary" style={{ fontSize: 12 }}>{r.description}</Typography.Text>}</Space> },
          { title: t('Kind'), dataIndex: 'kind', render: (k) => KIND_TAG[k] },
          { title: t('Status'), dataIndex: 'status', render: (s, r) => (s === 'ok' ? STATUS_TAG[s] : (
            <Tooltip title={r.detail || undefined}><Space direction="vertical" size={0}>{STATUS_TAG[s]}
              {r.kind !== 'task' && r.nSubtasks ? <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('{n}/{total} run', { n: r.nAvailable, total: r.nSubtasks })}</Typography.Text> : null}
            </Space></Tooltip>)) },
          { title: t('Type'), dataIndex: 'requestTypes', render: (rt) => <RequestTypes types={rt} /> },
          { title: t('Family'), dataIndex: 'family', sorter: true, responsive: ['xl'] },
          { title: t('Dataset'), dataIndex: 'datasetPath', responsive: ['xl'], render: (p) => <span className="mono">{p || '–'}</span> },
          { title: t('Leaf tasks'), dataIndex: 'nSubtasks', sorter: true, align: 'right', render: (n, r) => (r.kind === 'task' || r.kind === 'evaluation' ? '–' : `${r.nAvailable}/${n}`) },
          { title: t('Docs'), dataIndex: 'nDocs', sorter: true, align: 'right', render: (n) => <span className="tabular">{fmtInt(n)}</span> },
          { title: filters.inventory === 'active' ? t('Used by') : '', responsive: ['lg'], render: (_, r) => (
            r.inventory !== 'active'
              ? isAdmin && <Button size="small" icon={<PlusOutlined />} onClick={(e) => { e.stopPropagation(); act(() => api.post('/datasets/inventory', { names: [r.name] }), t('added')).then(() => { reload(); facets.reload(); }).catch(() => {}); }}>{t('Add')}</Button>
              : r.inSuites?.length
                ? <Tooltip title={r.inSuites.join(', ')}><Space size={[4, 4]} wrap>{r.inSuites.slice(0, 2).map((x) => <Tag key={x} style={{ marginInlineEnd: 0 }}>{x}</Tag>)}
                  {r.inSuites.length > 2 && <Tag style={{ marginInlineEnd: 0 }}>+{r.inSuites.length - 2}</Tag>}</Space></Tooltip>
                : <Space size={4}><Tag color="blue" style={{ marginInlineEnd: 0 }}>{t('added')}</Tag>
                  {isAdmin && <Tooltip title={t('remove from the datasets in use (back to candidates)')}><Button size="small" type="text" icon={<MinusCircleOutlined />}
                    onClick={(e) => { e.stopPropagation(); act(() => api.post('/datasets/inventory', { names: [r.name], action: 'remove' }), t('removed')).then(() => { reload(); facets.reload(); }).catch(() => {}); }} /></Tooltip>}</Space>) },
        ]} />
      </div>
      <Typography.Paragraph type="secondary" style={{ marginTop: 8 }}>
        {t('Your own JSON files in eval_dashboard/datasets/ load automatically (format in its README).')}{' '}
        {t('Build a suite from these datasets on the {page} page.', { page: <Link to="/suites">{t('Test suites')}</Link> })}
      </Typography.Paragraph>
      <DatasetDrawer name={open} onClose={() => setOpen(null)} />
      <AddDatasetsDialog open={adding} onClose={() => setAdding(false)} onAdded={() => { setAdding(false); reload(); facets.reload(); }} />
    </>
  );
}
