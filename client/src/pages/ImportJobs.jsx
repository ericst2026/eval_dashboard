import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Input, Segmented, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { ImportOutlined, ReloadOutlined, WarningOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { fitPagination, PageTitle, useAction, useApi, useFitPageSize } from '../components/common.jsx';
import { fmtDate } from '../format.js';
import { useI18n } from '../i18n.jsx';

export default function ImportJobs() {
  const { t } = useI18n();
  const { data, loading, reload } = useApi('/evaluations/jobs');
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const act = useAction();
  const fit = useFitPageSize({ rowHeight: 40 });
  const [q, setQ] = useState('');
  const [show, setShow] = useState('all');
  const [page, setPage] = useState(1);
  // newest first; filter by text and by whether the job is already in the dashboard
  const jobs = useMemo(() => (data || [])
    .filter((j) => (show === 'all' || (show === 'new' ? !j.imported : j.imported))
      && (!q || `${j.jobId} ${j.model} ${j.suite}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))), [data, q, show]);
  const running = (data || []).filter((j) => selected.includes(j.jobId) && j.status === 'running');

  const run = async (jobIds, force = false) => {
    setBusy(true);
    try {
      const r = await act(() => api.post('/evaluations/jobs/import', { jobIds, force }));
      const ok = r.results.filter((x) => !x.error).length;
      const bad = r.results.filter((x) => x.error);
      await act(() => (bad.length ? Promise.reject(new Error(t('{n} failed: {details}', { n: bad.length, details: bad.map((b) => `${b.jobId}: ${b.error}`).join('; ') }))) : Promise.resolve()), t('{n} job(s) imported', { n: ok })).catch(() => {});
      setSelected([]);
      reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageTitle title={t('Import evalkit jobs')} sub={t('Existing job folders (e.g. runs started with python main.py) become evaluations with all their results. Folders are only read.')}
        extra={[
          <Button key="r" icon={<ReloadOutlined />} onClick={reload}>{t('Rescan')}</Button>,
          <Button key="i" type="primary" icon={<ImportOutlined />} loading={busy} disabled={!selected.length} onClick={() => run(selected)}>{t('Import')} {selected.length || ''}</Button>,
        ]} />
      {running.length > 0 && <Alert type="warning" showIcon icon={<WarningOutlined />} style={{ marginBottom: 12 }}
        message={t('{n} selected job(s) are still running', { n: running.length })}
        description={t("Importing reads their job.json once. On Windows a read at the exact moment evalkit replaces that file makes its write fail, so prefer importing after the run ends. Imported running jobs are not followed unless you switch 'follow' on.")} />}
      <Space wrap style={{ marginBottom: 12 }}>
        <Input.Search allowClear placeholder={t('job id, model or suite')} style={{ width: 260 }} onSearch={(v) => { setQ(v); setPage(1); }} />
        <Segmented value={show} onChange={(v) => { setShow(v); setPage(1); }} options={[
          { value: 'all', label: t('all ({n})', { n: (data || []).length }) },
          { value: 'new', label: t('not imported ({n})', { n: (data || []).filter((j) => !j.imported).length }) },
          { value: 'imported', label: t('imported ({n})', { n: (data || []).filter((j) => j.imported).length }) }]} />
      </Space>
      <div ref={fit.ref}>
      <Table rowKey="jobId" loading={loading} dataSource={jobs} size="small"
        pagination={fitPagination(fit, { current: page, onChange: setPage, showTotal: (n, [a, b]) => t('{a}–{b} of {n} jobs', { a, b, n }) })}
        rowSelection={{ selectedRowKeys: selected, onChange: setSelected, getCheckboxProps: (j) => ({ disabled: j.imported && j.root?.includes('eval_dashboard') }) }}
        columns={[
          { title: t('Job'), dataIndex: 'jobId', render: (j) => <span className="mono">{j}</span> },
          { title: t('Model'), dataIndex: 'model' },
          { title: t('Suite'), dataIndex: 'suite' },
          { title: t('evalkit status'), dataIndex: 'status', render: (s) => <Tag color={s === 'finished' ? 'success' : s === 'failed' ? 'error' : 'processing'}>{s}</Tag> },
          { title: t('Tasks'), render: (_, j) => `${j.nDone}/${j.nTasks}` },
          { title: t('Created'), dataIndex: 'createdAt', responsive: ['lg'], render: fmtDate },
          { title: t('Folder'), dataIndex: 'root', responsive: ['xl'], render: (r) => <Tooltip title={r}><Typography.Text type="secondary" className="mono clamp-2" style={{ maxWidth: 220 }}>{r}</Typography.Text></Tooltip> },
          { title: t('In dashboard'), dataIndex: 'imported', render: (i, j) => (i
            ? <Space><Tag color="blue">{t('imported')}</Tag><a onClick={() => run([j.jobId], true)}>{t('re-import')}</a></Space> : <Tag>{t('not yet')}</Tag>) },
        ]} />
      </div>
      <Typography.Paragraph type="secondary" style={{ marginTop: 8 }}>
        {t("Scanned folders are set by IMPORT_JOB_DIRS in .env (and the dashboard's own job folder).")}{' '}
        {t('Imported evaluations appear under {page}.', { page: <Link to="/evaluations">{t('Evaluations')}</Link> })}
      </Typography.Paragraph>
    </>
  );
}
