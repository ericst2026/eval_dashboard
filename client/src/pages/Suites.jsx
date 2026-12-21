import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Input, Popconfirm, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { CopyOutlined, DeleteOutlined, EditOutlined, ExperimentOutlined, EyeOutlined, ImportOutlined, PlusOutlined, UndoOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { FitTable, PageTitle, useAction, useApi } from '../components/common.jsx';
import CopyDialog from '../components/CopyDialog.jsx';
import DeleteConfirm from '../components/DeleteConfirm.jsx';
import { useI18n } from '../i18n.jsx';

export default function Suites() {
  const { t } = useI18n();
  const { data, loading, reload } = useApi('/suites');
  const navigate = useNavigate();
  const act = useAction();
  const [q, setQ] = useState('');
  const [copying, setCopying] = useState(null);
  const { isAdmin, can } = useAuth();
  const rows = useMemo(() => (data || []).filter((s) => !q || `${s.name} ${s.description} ${s.tasks.map((k) => k.name).join(' ')}`
    .toLowerCase().includes(q.toLowerCase())), [data, q]);

  return (
    <>
      <PageTitle title={t('Test suites')} sub={t('Named groups of datasets that are evaluated together (configs/suites/*.yaml)')}
        extra={[
          <Input.Search key="q" placeholder={t('search suites or datasets')} allowClear onChange={(e) => setQ(e.target.value)} style={{ width: 240 }} />,
          isAdmin && <Popconfirm key="i" title={t('Import configs/suites/*.yaml from eval_project?')} description={t('New files are added; unchanged project suites are refreshed; your edits are kept.')}
            onConfirm={async () => { await act(() => api.post('/suites/import-project'), (r) => t('imported: {created} new, {updated} refreshed, {kept} kept', { created: r.created, updated: r.updated, kept: r.kept })); reload(); }}>
            <Button icon={<ImportOutlined />}>{t('Sync from project')}</Button></Popconfirm>,
          can('configure') && <Button key="n" type="primary" icon={<PlusOutlined />} onClick={() => navigate('/suites/new')}>{t('New suite')}</Button>,
        ].filter(Boolean)} />
      <FitTable rowHeight={64} rowKey="_id" loading={loading} dataSource={rows} size="middle" pagination={{ hideOnSinglePage: true }}
        columns={[
          { title: t('Name'), dataIndex: 'name', sorter: (a, b) => a.name.localeCompare(b.name), render: (n, s) => (
            <Space direction="vertical" size={0}><Link to={`/suites/${s._id}`}><b>{n}</b></Link>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>{s.description}</Typography.Text></Space>) },
          { title: t('Owner'), responsive: ['xl'], render: (_, s) => <Typography.Text type="secondary">{s.owner ? s.ownerName || '–' : t('shared')}</Typography.Text> },
          { title: t('Priority'), responsive: ['xl'], dataIndex: 'priority', align: 'right', sorter: (a, b) => a.priority - b.priority },
          { title: t('Datasets'), render: (_, s) => (
            <Space size={[4, 4]} wrap style={{ maxWidth: 560 }}>
              {s.tasks.slice(0, 10).map((k) => (
                <Tooltip key={k.name} title={[k.num_fewshot !== undefined && k.num_fewshot !== null && t('{n}-shot', { n: k.num_fewshot }),
                  k.limit && t('limit {n}', { n: k.limit }), k.gen_kwargs && `gen_kwargs ${JSON.stringify(k.gen_kwargs)}`].filter(Boolean).join(', ') || t('task defaults')}>
                  <Tag style={{ marginInlineEnd: 0 }}>{k.name}{k.num_fewshot !== undefined && k.num_fewshot !== null ? ` ·${k.num_fewshot}` : ''}</Tag>
                </Tooltip>))}
              {s.tasks.length > 10 && <Tag>+{s.tasks.length - 10}</Tag>}
            </Space>) },
          { title: t('Entries'), align: 'right', render: (_, s) => s.tasks.length, sorter: (a, b) => a.tasks.length - b.tasks.length },
          { title: t('Source'), responsive: ['xl'], render: (_, s) => (s.source === 'project'
            ? <Tooltip title={s.projectFile}><Tag color={s.modified ? 'orange' : 'green'}>{s.modified ? t('project (edited)') : t('project')}</Tag></Tooltip>
            : <Tag color="blue">{t('dashboard')}</Tag>) },
          { title: t('Runs'), dataIndex: 'nEvaluations', align: 'right', responsive: ['xl'] },
          { title: '', width: 170, render: (_, s) => (
            <Space size={0}>
              <Tooltip title={t('Evaluate with this suite')}><Button type="text" icon={<ExperimentOutlined />} onClick={() => navigate(`/evaluations/new?suite=${s._id}`)} /></Tooltip>
              <Tooltip title={s.canEdit ? t('Edit') : t('View')}><Button type="text" icon={s.canEdit ? <EditOutlined /> : <EyeOutlined />} onClick={() => navigate(`/suites/${s._id}`)} /></Tooltip>
              {can('configure') && <Tooltip title={t('Copy')}><Button type="text" icon={<CopyOutlined />} onClick={() => setCopying(s)} /></Tooltip>}
              {s.canEdit && s.source === 'project' && s.modified && <Popconfirm title={t("Restore the project file's settings?")} onConfirm={async () => { await act(() => api.post(`/suites/${s._id}/reset`), t('restored')); reload(); }}>
                <Button type="text" icon={<UndoOutlined />} /></Popconfirm>}
              {s.canEdit && <DeleteConfirm kind="suite" id={s._id} url={`/suites/${s._id}`} title={t('Delete {name}?', { name: s.name })} onDone={reload}>
                <Button type="text" danger icon={<DeleteOutlined />} /></DeleteConfirm>}
            </Space>) },
        ]} />
      <CopyDialog kind="suite" item={copying} onClose={() => setCopying(null)} onCopied={(c) => navigate(`/suites/${c._id}`)} />
    </>
  );
}
