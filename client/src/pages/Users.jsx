import { useMemo, useState } from 'react';
import { Alert, Button, Checkbox, Input, Popconfirm, Space, Tag, Tooltip, Typography } from 'antd';
import { CrownOutlined, DeleteOutlined, QuestionCircleOutlined, UserOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { FitTable, PageTitle, useAction, useApi } from '../components/common.jsx';
import { fmtDate, fromNow } from '../format.js';
import { tk, useI18n } from '../i18n.jsx';

/** What a regular user may do; administrators have all (server: services/access.js). */
export const PERMISSIONS = [
  { key: 'run', label: tk('Run'), help: tk('Create, copy, start, resume and run again evaluations') },
  { key: 'operate', label: tk("Others' runs"), help: tk("Start, stop, force stop, resume, run again and unqueue other users' public evaluations") },
  { key: 'analysis', label: tk('Analysis'), help: tk('The Analyze pages: leaderboard, compare, model progress, benchmark view, trends, AI analysis') },
  { key: 'configure', label: tk('Models & suites'), help: tk('Create, edit, copy and delete model profiles and test suites') },
];

/** Administrators: list accounts, grant / revoke administrator rights and permissions, delete accounts. */
export default function Users() {
  const { t } = useI18n();
  const { external } = useAuth();
  const { data, loading, reload } = useApi('/users');
  const act = useAction();
  const [q, setQ] = useState('');
  const rows = useMemo(() => (data || []).filter((u) => !q || `${u.username} ${u.displayName} ${u.email}`.toLowerCase().includes(q.toLowerCase())), [data, q]);
  const nAdmins = (data || []).filter((u) => u.role === 'admin').length;

  const setRole = async (u, role) => {
    await act(() => api.put(`/users/${u._id}/role`, { role }),
      role === 'admin' ? t('{name} is now an administrator', { name: u.username }) : t('{name} is now a regular user', { name: u.username }));
    reload();
  };
  const setPermission = async (u, key, value) => {
    const p = PERMISSIONS.find((x) => x.key === key);
    await act(() => api.put(`/users/${u._id}/permissions`, { [key]: value }),
      value ? t('{name}: {permission} granted', { name: u.username, permission: t(p.label) }) : t('{name}: {permission} revoked', { name: u.username, permission: t(p.label) }));
    reload();
  };
  const remove = async (u) => {
    await act(() => api.del(`/users/${u._id}`), (r) => t('{name} deleted; {n} evaluations transferred to you', { name: u.username, n: r.transferred?.evaluations || 0 }));
    reload();
  };

  return (
    <>
      <PageTitle title={t('Users')} sub={t('Accounts of this dashboard: administrators can do everything; what a regular user may do is set by their permissions')}
        extra={[<Input.Search key="q" placeholder={t('search users')} allowClear onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} />]} />
      <Alert type="info" showIcon style={{ marginBottom: 12 }}
        message={external?.enabled
          ? t('People sign in with a dashboard account or with {name}. An account is created at the first sign-in as a regular user.', { name: external.name })
          : t('People create their own account on the sign-in page. New accounts are regular users.')}
        description={<div>
          {t('Permissions of regular users (new accounts: Run and Analysis). Every signed-in user can see public evaluations; private ones stay their owner\'s.')}
          <ul style={{ margin: '4px 0 0', paddingInlineStart: 20 }}>
            {PERMISSIONS.map((p) => <li key={p.key}><b>{t(p.label)}</b>: {t(p.help)}</li>)}
          </ul>
        </div>} />
      <FitTable rowHeight={60} rowKey="_id" loading={loading} dataSource={rows} size="middle" pagination={{ hideOnSinglePage: true }}
        columns={[
          { title: t('User'), sorter: (a, b) => a.username.localeCompare(b.username), render: (_, u) => (
            <Space direction="vertical" size={0}>
              <Space size={6}><b>{u.displayName || u.username}</b>{u.self && <Tag color="blue">{t('you')}</Tag>}</Space>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>@{u.username}{u.email ? ` · ${u.email}` : ''}</Typography.Text>
            </Space>) },
          { title: t('Sign-in'), render: (_, u) => (u.source === 'external'
            ? <Tooltip title={u.provider}><Tag color="purple">{t('external')}</Tag></Tooltip>
            : <Tag>{t('dashboard account')}</Tag>) },
          { title: t('Role'), dataIndex: 'role', sorter: (a, b) => a.role.localeCompare(b.role), filters: [{ text: t('administrator'), value: 'admin' }, { text: t('user'), value: 'user' }],
            onFilter: (v, u) => u.role === v, render: (r) => (r === 'admin' ? <Tag color="gold" icon={<CrownOutlined />}>{t('administrator')}</Tag> : <Tag icon={<UserOutlined />}>{t('user')}</Tag>) },
          { title: <Space size={4}>{t('Permissions')}<Tooltip title={t('Changes apply at once, also on pages the user has open.')}><QuestionCircleOutlined /></Tooltip></Space>,
            width: 270, render: (_, u) => (u.role === 'admin'
              ? <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('all (administrator)')}</Typography.Text>
              : (
                <Space size={[8, 2]} wrap>
                  {PERMISSIONS.map((p) => (
                    <Tooltip key={p.key} title={t(p.help)}>
                      <Checkbox checked={Boolean(u.permissions?.[p.key])} onChange={(e) => setPermission(u, p.key, e.target.checked)}>
                        <span style={{ fontSize: 12 }}>{t(p.label)}</span></Checkbox>
                    </Tooltip>))}
                </Space>)) },
          { title: t('Evaluations'), dataIndex: 'nEvaluations', align: 'right', sorter: (a, b) => a.nEvaluations - b.nEvaluations },
          { title: t('Created'), dataIndex: 'createdAt', responsive: ['lg'], sorter: (a, b) => String(a.createdAt).localeCompare(String(b.createdAt)), render: fmtDate },
          { title: t('Last sign-in'), dataIndex: 'lastLoginAt', responsive: ['md'], sorter: (a, b) => String(a.lastLoginAt || '').localeCompare(String(b.lastLoginAt || '')),
            render: (d) => (d ? <Tooltip title={fmtDate(d)}>{fromNow(d)}</Tooltip> : '–') },
          { title: '', width: 230, render: (_, u) => {
            const lastAdmin = u.role === 'admin' && nAdmins <= 1;
            const why = u.self ? t('not for your own account') : lastAdmin ? t('the last administrator') : null;
            return (
              <Space size={4}>
                {u.role === 'admin'
                  ? <Popconfirm title={t('Revoke administrator rights of {name}?', { name: u.username })} description={t('They become a regular user with the permissions ticked for them.')}
                    onConfirm={() => setRole(u, 'user')} disabled={Boolean(why)}>
                    <Tooltip title={why}><Button size="small" disabled={Boolean(why)}>{t('Revoke admin')}</Button></Tooltip></Popconfirm>
                  : <Popconfirm title={t('Make {name} an administrator?', { name: u.username })} description={t('Administrators manage models, datasets, suites, users and settings.')}
                    onConfirm={() => setRole(u, 'admin')}>
                    <Button size="small" icon={<CrownOutlined />}>{t('Make admin')}</Button></Popconfirm>}
                <Popconfirm title={t('Delete the account {name}?', { name: u.username })} okButtonProps={{ danger: true }} okText={t('Delete')} disabled={Boolean(why)}
                  description={<div style={{ maxWidth: 320 }}>
                    {t('They are signed out at once. Their {n} evaluations (and any models or suites they own) are transferred to you.', { n: u.nEvaluations })}
                    {u.source === 'external' && <><br />{t('They can sign in again with the external account service; that creates a new regular account.')}</>}
                  </div>} onConfirm={() => remove(u)}>
                  <Tooltip title={why}><Button size="small" danger icon={<DeleteOutlined />} disabled={Boolean(why)} aria-label={t('Delete')} /></Tooltip></Popconfirm>
              </Space>);
          } },
        ]} />
    </>
  );
}
