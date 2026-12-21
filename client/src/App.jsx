import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { App as AntApp, Avatar, Badge, Button, ConfigProvider, Dropdown, Grid, Layout, Menu, Result, Space, Tag, Tooltip, Typography, theme as antTheme } from 'antd';
import {
  AppstoreOutlined, BarChartOutlined, BulbOutlined, CloudServerOutlined, DashboardOutlined, DatabaseOutlined,
  BookOutlined, DiffOutlined, ExperimentOutlined, FundOutlined, LinkOutlined, TableOutlined, ImportOutlined, LineChartOutlined, OrderedListOutlined,
  AimOutlined, ControlOutlined, GlobalOutlined, HourglassOutlined, KeyOutlined, LogoutOutlined, RestOutlined, NodeIndexOutlined, RobotOutlined, SettingOutlined, TeamOutlined, TrophyOutlined,
} from '@ant-design/icons';
import enUS from 'antd/locale/en_US';
import jaJP from 'antd/locale/ja_JP';
import { I18nProvider, LANGUAGES, tk, useI18n } from './i18n.jsx';
import { AuthProvider, PasswordDialog, RequireAuth, useAuth } from './auth.jsx';
import { PALETTE, ThemeContext } from './theme.js';
import { socket, useSocketEvent } from './socket.js';
import Dashboard from './pages/Dashboard.jsx';
import Models from './pages/Models.jsx';
import Datasets from './pages/Datasets.jsx';
import Suites from './pages/Suites.jsx';
import SuiteEditor from './pages/SuiteEditor.jsx';
import Evaluations from './pages/Evaluations.jsx';
import NewEvaluation from './pages/NewEvaluation.jsx';
import EvaluationDetail from './pages/EvaluationDetail.jsx';
import Leaderboard from './pages/Leaderboard.jsx';
import Compare from './pages/Compare.jsx';
import History from './pages/History.jsx';
import ModelProgress from './pages/ModelProgress.jsx';
import BenchmarkView from './pages/BenchmarkView.jsx';
import {
  ReferenceComparePage, ReferenceModelsPage, ReferenceScoresPage, ReferenceSourcesPage,
} from './pages/ReferenceScores.jsx';
import ImportJobs from './pages/ImportJobs.jsx';
import RunQueue from './pages/RunQueue.jsx';
import System from './pages/System.jsx';
import Settings from './pages/Settings.jsx';
import Users from './pages/Users.jsx';
import Trash from './pages/Trash.jsx';

const { Sider, Content, Header } = Layout;

const MENU = [
  { key: '/', icon: <DashboardOutlined />, label: tk('Overview') },
  { type: 'group', label: tk('Configure'), children: [
    { key: '/models', icon: <RobotOutlined />, label: tk('Models') },
    { key: '/datasets', icon: <DatabaseOutlined />, label: tk('Datasets') },
    { key: '/suites', icon: <AppstoreOutlined />, label: tk('Test suites') },
  ] },
  { type: 'group', label: tk('Evaluate'), children: [
    { key: '/evaluations/new', icon: <ExperimentOutlined />, label: tk('New evaluation'), perm: 'run' },
    { key: '/evaluations', icon: <OrderedListOutlined />, label: tk('Evaluations') },
    { key: '/queue', icon: <HourglassOutlined />, label: tk('Run queue') },
    { key: '/import', icon: <ImportOutlined />, label: tk('Import jobs'), admin: true },
  ] },
  { type: 'group', label: tk('Analyze'), children: [
    { key: '/analysis/leaderboard', icon: <TrophyOutlined />, label: tk('Leaderboard'), perm: 'analysis' },
    { key: '/analysis/compare', icon: <DiffOutlined />, label: tk('Compare'), perm: 'analysis' },
    { key: '/analysis/progress', icon: <NodeIndexOutlined />, label: tk('Model progress'), perm: 'analysis' },
    { key: '/analysis/benchmark', icon: <AimOutlined />, label: tk('Benchmark view'), perm: 'analysis' },
    { key: '/analysis/history', icon: <LineChartOutlined />, label: tk('Trends & regressions'), perm: 'analysis' },
  ] },
  { type: 'group', label: tk('Reference'), children: [
    { key: '/reference/models', icon: <BookOutlined />, label: tk('Reference models') },
    { key: '/reference/scores', icon: <TableOutlined />, label: tk('Published scores') },
    { key: '/reference/compare', icon: <FundOutlined />, label: tk('Compare with mine') },
    { key: '/reference/sources', icon: <LinkOutlined />, label: tk('Sources') },
  ] },
  { type: 'group', label: tk('Manage'), children: [
    { key: '/users', icon: <TeamOutlined />, label: tk('Users'), admin: true },
    { key: '/trash', icon: <RestOutlined />, label: tk('Trash') },
    { key: '/settings', icon: <ControlOutlined />, label: tk('Settings'), admin: true },
    { key: '/system', icon: <SettingOutlined />, label: tk('System'), admin: true },
  ] },
];

/** Pages that need a permission (Users page); without it a short note is shown (the API refuses anyway). */
function NeedsPermission({ permission, children }) {
  const { can } = useAuth();
  const { t } = useI18n();
  const what = { run: t('running evaluations'), analysis: t('the analysis pages') }[permission] || permission;
  return can(permission) ? children
    : <Result status="403" title={t('No permission')} subTitle={t('Your account has no permission for {what}. An administrator can grant it on the Users page.', { what })} />;
}

/** Pages for administrators: others see a short note instead (the API refuses them anyway). */
function AdminOnly({ children }) {
  const { isAdmin } = useAuth();
  const { t } = useI18n();
  return isAdmin ? children : <Result status="403" title={t('Administrators only')} subTitle={t('This page is for administrators. Ask an administrator if you need a change here.')} />;
}

/** Old links (/analysis/reference?evaluation=…) → Reference → Compare with mine. */
function LegacyReferenceRedirect() {
  const location = useLocation();
  return <Navigate to={`/reference/compare${location.search}`} replace />;
}

function selectedKey(pathname) {
  if (pathname === '/') return '/';
  if (pathname.startsWith('/evaluations/new')) return '/evaluations/new';
  const keys = ['/models', '/datasets', '/suites', '/evaluations', '/queue', '/import', '/analysis/leaderboard', '/analysis/compare',
    '/analysis/progress', '/analysis/benchmark', '/analysis/history', '/reference/models', '/reference/scores', '/reference/compare', '/reference/sources', '/users', '/trash', '/settings', '/system'];
  return keys.find((k) => pathname.startsWith(k)) || '/';
}

function Shell({ mode, setMode }) {
  const location = useLocation();
  const screens = Grid.useBreakpoint();
  const [collapsed, setCollapsed] = useState(false);
  const [connected, setConnected] = useState(socket.connected);
  const [running, setRunning] = useState(0);
  useEffect(() => {
    const on = () => setConnected(true);
    const off = () => setConnected(false);
    socket.on('connect', on);
    socket.on('disconnect', off);
    fetch('/api/system').then((r) => r.json()).then((s) => setRunning(s.running || 0)).catch(() => {});
    return () => { socket.off('connect', on); socket.off('disconnect', off); };
  }, []);
  useSocketEvent('evaluation:update', () => {
    fetch('/api/system').then((r) => r.json()).then((s) => setRunning(s.running || 0)).catch(() => {});
  });
  const { user, isAdmin, can, signOut, pendingApprovals } = useAuth();
  const { t, lang, setLang } = useI18n();
  const { notification } = AntApp.useApp();
  const navigate = useNavigate();
  // a finished evaluation that changed significantly since the model's previous checkpoint
  useSocketEvent('evaluation:alert', (a) => {
    const list = (xs) => xs.slice(0, 4).map((c) => `${c.entry} ${c.from}→${c.to}`).join(', ') + (xs.length > 4 ? ', …' : '');
    const bad = a.regressed?.length > 0;
    notification[bad ? 'warning' : 'success']({
      key: `alert-${a._id}`, duration: bad ? 0 : 8, placement: 'bottomRight',
      message: bad ? t('{model}: regression at {label}', { model: a.model, label: a.label }) : t('{model}: improved at {label}', { model: a.model, label: a.label }),
      description: (
        <div>
          <div>{t('Compared with {previous} ({suite}).', { previous: a.previous.label, suite: a.suite })}</div>
          {bad && <div>{t('Worse: {list}', { list: list(a.regressed) })}</div>}
          {a.improved?.length > 0 && <div>{t('Better: {list}', { list: list(a.improved) })}</div>}
          <Button size="small" type="link" style={{ paddingInline: 0 }} onClick={() => { notification.destroy(`alert-${a._id}`);
            navigate(`/analysis/progress?model=${encodeURIComponent(a.model)}&suite=${encodeURIComponent(a.suite)}`); }}>{t('Open model progress')}</Button>
        </div>),
    });
  });
  const [passwordOpen, setPasswordOpen] = useState(false);
  const items = useMemo(() => {
    const visible = (i) => (!i.admin || isAdmin) && (!i.perm || can(i.perm));
    const link = (i) => (i.children ? { ...i, label: t(i.label), children: i.children.filter(visible).map(link) }
      : i.type ? { ...i, label: t(i.label) } : { key: i.key, icon: i.icon, label: <Link to={i.key}>{t(i.label)}
        {/* administrators: registration requests waiting for approval */}
        {i.key === '/users' && pendingApprovals > 0 && <Badge count={pendingApprovals} size="small" style={{ marginInlineStart: 8 }} />}</Link> });
    return MENU.filter(visible).map(link).filter((g) => !g.children || g.children.length); // no empty groups (Manage for users)
  }, [isAdmin, can, t, pendingApprovals]);
  const initials = (user.displayName || user.username).slice(0, 1).toUpperCase();
  const tokens = PALETTE[mode];

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider breakpoint="lg" collapsedWidth={screens.xs ? 0 : 64} collapsible collapsed={collapsed} onCollapse={setCollapsed}
        width={228} theme={mode === 'dark' ? 'dark' : 'light'} style={{ borderRight: `1px solid ${tokens.grid}` }}>
        <div style={{ padding: collapsed ? '18px 0' : '18px 20px', display: 'flex', alignItems: 'center', gap: 10, justifyContent: collapsed ? 'center' : 'flex-start' }}>
          <BarChartOutlined style={{ fontSize: 22, color: tokens.series[0] }} />
          {!collapsed && <Typography.Text strong style={{ fontSize: 16 }}>Eval Dashboard</Typography.Text>}
        </div>
        <Menu mode="inline" selectedKeys={[selectedKey(location.pathname)]} items={items} style={{ borderInlineEnd: 0, flex: 1 }} />
      </Sider>
      <Layout>
        <Header style={{ background: 'transparent', height: 52, lineHeight: '52px', padding: '0 24px', display: 'flex',
          justifyContent: 'flex-end', alignItems: 'center', gap: 12 }}>
          <Space size={16}>
            <Link to="/evaluations?status=running"><Badge count={running} size="small" offset={[6, 0]}>
              <Typography.Text type="secondary"><CloudServerOutlined /> {t('running')}</Typography.Text></Badge></Link>
            <Tooltip title={connected ? t('live updates connected') : t('live updates disconnected; reconnecting')}>
              <Badge status={connected ? 'success' : 'error'} text={<Typography.Text type="secondary">{connected ? t('live') : t('offline')}</Typography.Text>} />
            </Tooltip>
            <Dropdown trigger={['click']} menu={{ selectedKeys: [lang], items: LANGUAGES.map((l) => ({ key: l.value, label: l.label, onClick: () => setLang(l.value) })) }}>
              <Button type="text" icon={<GlobalOutlined />} aria-label={t('language')}>{screens.xs ? null : LANGUAGES.find((l) => l.value === lang)?.label}</Button>
            </Dropdown>
            <Tooltip title={mode === 'dark' ? t('switch to light mode') : t('switch to dark mode')}>
              <Button type="text" icon={<BulbOutlined />} onClick={() => setMode(mode === 'dark' ? 'light' : 'dark')} aria-label={t('toggle theme')} />
            </Tooltip>
            <Dropdown trigger={['click']} menu={{ items: [
              { key: 'who', disabled: true, label: <Space direction="vertical" size={0}>
                <Typography.Text strong>{user.displayName || user.username}</Typography.Text>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>@{user.username}{isAdmin ? ` · ${t('administrator')}` : ''}{user.source === 'external' ? ` · ${t('external account')}` : ''}</Typography.Text>
              </Space> },
              { type: 'divider' },
              user.source !== 'external' && { key: 'password', icon: <KeyOutlined />, label: t('Change password'), onClick: () => setPasswordOpen(true) },
              { key: 'logout', icon: <LogoutOutlined />, label: t('Sign out'), onClick: signOut },
            ].filter(Boolean) }}>
              <Button type="text" style={{ paddingInline: 6 }} aria-label={t('account menu')}>
                <Space size={8}>
                  <Avatar size={26} style={{ background: tokens.series[0], fontSize: 13 }}>{initials}</Avatar>
                  {!screens.xs && <Typography.Text>{user.displayName || user.username}</Typography.Text>}
                  {isAdmin && !screens.xs && <Tag color="gold" style={{ marginInlineEnd: 0 }}>{t('admin')}</Tag>}
                </Space>
              </Button>
            </Dropdown>
          </Space>
          <PasswordDialog open={passwordOpen} onClose={() => setPasswordOpen(false)} />
        </Header>
        <Content style={{ padding: screens.xs ? '0 16px 24px' : '0 24px 32px', maxWidth: 1600, width: '100%', margin: '0 auto' }}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/models" element={<Models />} />
            <Route path="/datasets" element={<Datasets />} />
            <Route path="/suites" element={<Suites />} />
            <Route path="/suites/new" element={<SuiteEditor />} />
            <Route path="/suites/:id" element={<SuiteEditor />} />
            <Route path="/evaluations" element={<Evaluations />} />
            <Route path="/evaluations/new" element={<NeedsPermission permission="run"><NewEvaluation /></NeedsPermission>} />
            <Route path="/evaluations/:id" element={<EvaluationDetail />} />
            <Route path="/queue" element={<RunQueue />} />
            <Route path="/trash" element={<Trash />} />
            <Route path="/import" element={<AdminOnly><ImportJobs /></AdminOnly>} />
            <Route path="/analysis/leaderboard" element={<NeedsPermission permission="analysis"><Leaderboard /></NeedsPermission>} />
            <Route path="/analysis/compare" element={<NeedsPermission permission="analysis"><Compare /></NeedsPermission>} />
            <Route path="/analysis/history" element={<NeedsPermission permission="analysis"><History /></NeedsPermission>} />
            <Route path="/analysis/progress" element={<NeedsPermission permission="analysis"><ModelProgress /></NeedsPermission>} />
            <Route path="/analysis/benchmark" element={<NeedsPermission permission="analysis"><BenchmarkView /></NeedsPermission>} />
            <Route path="/reference/models" element={<ReferenceModelsPage />} />
            <Route path="/reference/scores" element={<ReferenceScoresPage />} />
            <Route path="/reference/compare" element={<ReferenceComparePage />} />
            <Route path="/reference/sources" element={<ReferenceSourcesPage />} />
            <Route path="/reference" element={<Navigate to="/reference/models" replace />} />
            <Route path="/analysis/reference" element={<LegacyReferenceRedirect />} />
            <Route path="/users" element={<AdminOnly><Users /></AdminOnly>} />
            <Route path="/system" element={<AdminOnly><System /></AdminOnly>} />
            <Route path="/settings" element={<AdminOnly><Settings /></AdminOnly>} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </Content>
      </Layout>
    </Layout>
  );
}

function initialMode() {
  try {
    const saved = localStorage.getItem('eval-dashboard-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* storage blocked */ }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function ThemedApp({ mode, setMode, tokens }) {
  const { lang } = useI18n();
  return (
    <ConfigProvider locale={lang === 'ja' ? jaJP : enUS} theme={{
      algorithm: mode === 'dark' ? antTheme.darkAlgorithm : antTheme.defaultAlgorithm,
      token: { colorPrimary: tokens.series[0], borderRadius: 8,
        fontFamily: lang === 'ja' ? 'system-ui, -apple-system, "Segoe UI", "Hiragino Sans", "Yu Gothic UI", Meiryo, sans-serif' : 'system-ui, -apple-system, "Segoe UI", sans-serif' },
    }}>
      <AntApp>
        <AuthProvider>
          <RequireAuth>
            <Shell mode={mode} setMode={setMode} />
          </RequireAuth>
        </AuthProvider>
      </AntApp>
    </ConfigProvider>
  );
}

export default function Root() {
  const [mode, setModeState] = useState(initialMode);
  const setMode = (m) => {
    setModeState(m);
    try { localStorage.setItem('eval-dashboard-theme', m); } catch { /* ignore */ }
  };
  useEffect(() => { document.documentElement.dataset.theme = mode; }, [mode]);
  const tokens = PALETTE[mode];
  return (
    <ThemeContext.Provider value={{ mode, tokens, setMode }}>
      <I18nProvider>
        <ThemedApp mode={mode} setMode={setMode} tokens={tokens} />
      </I18nProvider>
    </ThemeContext.Provider>
  );
}
