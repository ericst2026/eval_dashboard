import { useMemo, useState } from 'react';
import { Alert, Button, Popconfirm, Segmented, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { DeleteOutlined, ReloadOutlined, UndoOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { PageTitle, useAction, useApi } from '../components/common.jsx';
import { fmtDate, fromNow } from '../format.js';
import { tk, useI18n } from '../i18n.jsx';

const KIND = {
  evaluation: { label: tk('Evaluation'), color: 'blue' },
  model: { label: tk('Model'), color: 'geekblue' },
  suite: { label: tk('Test suite'), color: 'purple' },
  dataset: { label: tk('Dataset'), color: 'cyan' },
  user: { label: tk('User'), color: 'orange' },
  reference: { label: tk('Reference source'), color: 'gold' },
};

/**
 * Trash: everything deleted on the platform (soft delete, server/src/services/trash.js). Deleted items are
 * hidden everywhere else and keep their names. Restore brings an item back as it was; "Delete permanently"
 * (administrators) removes it and its stored results for good. evalkit job folders are never touched.
 */
export default function Trash() {
  const { t } = useI18n();
  const act = useAction();
  const { data, loading, reload } = useApi('/trash');
  const [kind, setKind] = useState('all');
  const rows = useMemo(() => (data || []).filter((r) => kind === 'all' || r.kind === kind), [data, kind]);
  const counts = useMemo(() => (data || []).reduce((m, r) => ({ ...m, [r.kind]: (m[r.kind] || 0) + 1 }), {}), [data]);
  const restore = async (r) => { await act(() => api.post(`/trash/${r.kind}/${encodeURIComponent(r.id)}/restore`), (x) => x?.note || t('{name} restored', { name: r.name })); reload(); };
  const purge = async (r) => { await act(() => api.del(`/trash/${r.kind}/${encodeURIComponent(r.id)}`), t('{name} deleted permanently', { name: r.name })); reload(); };
  const columns = [
    { title: t('Type'), key: 'kind', width: 140, render: (_, r) => <Tag color={KIND[r.kind]?.color}>{t(KIND[r.kind]?.label || r.kind)}</Tag> },
    { title: t('Name'), key: 'name', render: (_, r) => <Space direction="vertical" size={0}><b>{r.name}</b>
      {r.detail && <Typography.Text type="secondary" style={{ fontSize: 12 }}>{r.detail}</Typography.Text>}
      {r.jobId && <Typography.Text type="secondary" className="mono" style={{ fontSize: 11 }}>{r.jobId}</Typography.Text>}
      {r.deletedNote && <Typography.Text type="secondary" style={{ fontSize: 12 }}>{r.deletedNote}</Typography.Text>}</Space> },
    { title: t('Deleted'), key: 'deletedAt', width: 180, sorter: (a, b) => new Date(a.deletedAt) - new Date(b.deletedAt), defaultSortOrder: 'descend',
      render: (_, r) => <Tooltip title={fmtDate(r.deletedAt)}>{fromNow(r.deletedAt)}</Tooltip> },
    { title: t('By'), key: 'by', width: 130, render: (_, r) => r.deletedByName || '–' },
    { title: '', key: 'actions', width: 240, render: (_, r) => (
      <Space>
        <Button size="small" icon={<UndoOutlined />} disabled={!r.canRestore} onClick={() => restore(r)}>{t('Restore')}</Button>
        {r.canPurge && <Popconfirm title={t('Delete {name} permanently?', { name: r.name })} okButtonProps={{ danger: true }} okText={t('Delete permanently')}
          description={<div style={{ maxWidth: 320 }}>{r.kind === 'evaluation' ? t('Its stored results and samples are removed; the evalkit job folder is kept and can be imported again.') : t('This cannot be undone.')}</div>}
          onConfirm={() => purge(r)}>
          <Button size="small" danger icon={<DeleteOutlined />}>{t('Delete permanently')}</Button></Popconfirm>}
      </Space>) },
  ];
  return (
    <>
      <PageTitle title={t('Trash')} sub={t('Deleted items: hidden everywhere else, restorable here')}
        extra={<Button icon={<ReloadOutlined />} onClick={reload}>{t('Refresh')}</Button>} />
      <Alert type="info" showIcon style={{ marginBottom: 12 }} message={t('Deleting moves an item here. Before that, the delete dialog checks what depends on it: an item in use (a model of a running evaluation, a dataset a test suite uses, ...) cannot be deleted. A deleted item keeps its name until it is deleted permanently.')}
        description={<a href="/docs/user-guide.html#trash">{t('More in the user guide')}</a>} />
      <Segmented style={{ marginBottom: 12 }} value={kind} onChange={setKind}
        options={[{ value: 'all', label: `${t('All')} (${(data || []).length})` },
          ...Object.entries(KIND).filter(([k]) => counts[k]).map(([k, v]) => ({ value: k, label: `${t(v.label)} (${counts[k]})` }))]} />
      <Table rowKey={(r) => `${r.kind}:${r.id}`} loading={loading} dataSource={rows} columns={columns} size="small" pagination={{ pageSize: 50, hideOnSinglePage: true }}
        locale={{ emptyText: t('The Trash is empty') }} />
    </>
  );
}
