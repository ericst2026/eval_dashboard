import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Alert, App as AntApp, Button, Card, Divider, Form, Input, Modal, Segmented, Spin, Tabs, Typography } from 'antd';
import { BarChartOutlined, LockOutlined, LoginOutlined, UserAddOutlined, UserOutlined } from '@ant-design/icons';
import { api } from './api.js';
import { connectSocket, disconnectSocket, socket } from './socket.js';
import { LANGUAGES, useI18n } from './i18n.jsx';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

/** Loads the signed-in user (session cookie) and exposes sign in / up / out. */
export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, passwordMin: 8, external: { enabled: false } });

  const refresh = useCallback(async () => {
    try {
      const r = await api.get('/auth/me');
      setState({ loading: false, user: r.user, passwordMin: r.passwordMin || 8, external: r.external || { enabled: false },
        requireApproval: r.requireApproval !== false, pendingApprovals: r.pendingApprovals || 0 });
    } catch {
      setState((s) => ({ ...s, loading: false, user: null }));
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const expired = () => setState((s) => ({ ...s, user: null }));
    window.addEventListener('auth:expired', expired);
    return () => window.removeEventListener('auth:expired', expired);
  }, []);
  useEffect(() => {
    if (state.user) connectSocket(); else disconnectSocket();
  }, [state.user?._id]); // eslint-disable-line react-hooks/exhaustive-deps
  // an administrator changed this account's role or permissions: menus and buttons follow at once
  useEffect(() => {
    const changed = (u) => setState((s) => (s.user && u && String(u._id) === String(s.user._id) ? { ...s, user: { ...s.user, ...u } } : s));
    socket.on('auth:changed', changed);
    // administrators: registration requests waiting (menu badge)
    const pending = (p) => setState((s) => ({ ...s, pendingApprovals: p?.pending ?? s.pendingApprovals }));
    socket.on('users:pending', pending);
    return () => { socket.off('auth:changed', changed); socket.off('users:pending', pending); };
  }, []);

  const value = useMemo(() => ({
    ...state,
    isAdmin: state.user?.role === 'admin',
    /** Permission of the signed-in user (run, operate, analysis, configure); administrators have all. */
    can: (permission) => state.user?.role === 'admin' || state.user?.permissions?.[permission] === true,
    signIn: async (username, password) => {
      const r = await api.post('/auth/login', { username, password });
      await refresh(); // also loads what an administrator needs (pending requests)
      return r;
    },
    /** Returns {pending: true} when the new account waits for an administrator's approval (no session then). */
    signUp: async (username, password, displayName) => {
      const r = await api.post('/auth/signup', { username, password, displayName });
      if (r.pending) return r;
      setState((s) => ({ ...s, user: r.user }));
      return r;
    },
    signOut: async () => {
      let r = null;
      try { r = await api.post('/auth/logout'); } finally { setState((s) => ({ ...s, user: null })); }
      // external accounts: sign out of the account service too, which then returns to /login
      if (r?.logoutUrl) window.location.assign(r.logoutUrl);
    },
    refresh,
  }), [state, refresh]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Shows the sign-in / sign-up page until a user is signed in. */
export function RequireAuth({ children }) {
  const { loading, user } = useAuth();
  if (loading) return <div style={{ display: 'grid', placeItems: 'center', minHeight: '100vh' }}><Spin size="large" /></div>;
  return user ? children : <AuthPage />;
}

/** URL that starts sign-in at the external account service, coming back to the page shown now. */
function externalUrl(base) {
  const here = window.location.pathname === '/login' ? '/' : `${window.location.pathname}${window.location.search}`;
  return base.startsWith('/api/auth/oidc/start') ? `${base}${base.includes('?') ? '&' : '?'}next=${encodeURIComponent(here)}` : base;
}

function AuthPage() {
  const { signIn, signUp, passwordMin, external, requireApproval } = useAuth();
  const { t, lang, setLang } = useI18n();
  const [tab, setTab] = useState('signin');
  const [busy, setBusy] = useState(false);
  // an external sign-in that failed comes back to /login?error=…
  const [error, setError] = useState(() => new URLSearchParams(window.location.search).get('error'));
  // ...and one that waits for approval to /login?notice=…; a new account waiting for approval sets it too
  const [notice, setNotice] = useState(() => new URLSearchParams(window.location.search).get('notice'));
  const run = async (fn) => {
    setBusy(true); setError(null); setNotice(null);
    try { await fn(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const username = [{ required: true, message: t('enter a username') }];
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div style={{ width: '100%', maxWidth: 400 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'center', marginBottom: 20 }}>
          <BarChartOutlined style={{ fontSize: 28, color: 'var(--ant-color-primary, #1677ff)' }} />
          <Typography.Title level={3} style={{ margin: 0 }}>Eval Dashboard</Typography.Title>
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
          <Segmented size="small" value={lang} onChange={setLang} options={LANGUAGES.map((l) => ({ value: l.value, label: l.label }))} />
        </div>
        <Card>
          <Tabs activeKey={tab} onChange={(k) => { setTab(k); setError(null); setNotice(null); }} centered items={[
            { key: 'signin', label: t('Sign in') },
            { key: 'signup', label: t('Create account') },
          ]} />
          {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
          {notice && <Alert type="info" showIcon message={notice} style={{ marginBottom: 16 }} />}
          {external?.enabled && <>
            {tab === 'signin'
              ? <Button block size="large" icon={<LoginOutlined />} href={externalUrl('/api/auth/oidc/start')}>{t('Sign in with {name}', { name: external.name })}</Button>
              : <Button block size="large" icon={<UserAddOutlined />} href={externalUrl(external.signupUrl)}>{t('Create an account with {name}', { name: external.name })}</Button>}
            <Divider plain style={{ fontSize: 12 }}>{tab === 'signin' ? t('or with a dashboard account') : t('or create a dashboard account')}</Divider>
          </>}
          {tab === 'signin' ? (
            <Form layout="vertical" requiredMark={false} onFinish={(v) => run(() => signIn(v.username, v.password))}>
              <Form.Item name="username" label={t('Username')} rules={username}>
                <Input prefix={<UserOutlined />} autoComplete="username" autoFocus />
              </Form.Item>
              <Form.Item name="password" label={t('Password')} rules={[{ required: true, message: t('enter your password') }]}>
                <Input.Password prefix={<LockOutlined />} autoComplete="current-password" />
              </Form.Item>
              <Button type="primary" htmlType="submit" block loading={busy}>{t('Sign in')}</Button>
            </Form>
          ) : (
            <Form layout="vertical" requiredMark={false} onFinish={(v) => run(async () => {
              const r = await signUp(v.username, v.password, v.displayName);
              if (r?.pending) { setTab('signin'); setNotice(t('Account created. An administrator has to approve it; you can sign in once it is approved.')); }
            })}>
              <Form.Item name="username" label={t('Username')} extra={t('3-32 characters: lowercase letters, digits, _ . -')} rules={[...username,
                { pattern: /^[a-z0-9][a-z0-9_.-]{2,31}$/, message: t('3-32 lowercase letters, digits, _ . - (start with a letter or digit)') }]}
                normalize={(v) => (v || '').toLowerCase()}>
                <Input prefix={<UserOutlined />} autoComplete="username" autoFocus />
              </Form.Item>
              <Form.Item name="displayName" label={t('Display name')} extra={t('optional; shown next to your evaluations')}>
                <Input autoComplete="name" maxLength={64} />
              </Form.Item>
              <Form.Item name="password" label={t('Password')} rules={[{ required: true, message: t('choose a password') },
                { min: passwordMin, message: t('at least {n} characters', { n: passwordMin }) }]} hasFeedback>
                <Input.Password prefix={<LockOutlined />} autoComplete="new-password" />
              </Form.Item>
              <Form.Item name="confirm" label={t('Repeat password')} dependencies={['password']} hasFeedback rules={[
                { required: true, message: t('repeat the password') },
                ({ getFieldValue }) => ({ validator: (_, v) => (!v || v === getFieldValue('password') ? Promise.resolve() : Promise.reject(new Error(t('the passwords differ')))) }),
              ]}>
                <Input.Password prefix={<LockOutlined />} autoComplete="new-password" />
              </Form.Item>
              <Button type="primary" htmlType="submit" block loading={busy}>{t('Create account')}</Button>
            </Form>
          )}
        </Card>
        <Typography.Paragraph type="secondary" style={{ textAlign: 'center', marginTop: 16, fontSize: 13 }}>
          {tab === 'signin' ? t('No account yet? Use "Create account".') : t('The first account created becomes the administrator.')}
          {tab === 'signup' && requireApproval && <><br />{t('New accounts are approved by an administrator before they can sign in.')}</>}
          {external?.mock && <><br />{t('{name} is a stand-in for testing; an administrator connects the real account service in .env.', { name: external.name })}</>}
        </Typography.Paragraph>
      </div>
    </div>
  );
}

/** Change the signed-in user's password (opened from the user menu). */
export function PasswordDialog({ open, onClose }) {
  const { passwordMin } = useAuth();
  const { t } = useI18n();
  const { message } = AntApp.useApp();
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const v = await form.validateFields();
    setBusy(true);
    try {
      await api.post('/auth/password', { current: v.current, password: v.password });
      message.success(t('password changed'));
      form.resetFields();
      onClose();
    } catch (err) {
      message.error(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} title={t('Change password')} onCancel={onClose} onOk={submit} okText={t('Change password')} confirmLoading={busy} destroyOnClose>
      <Form form={form} layout="vertical" requiredMark={false}>
        <Form.Item name="current" label={t('Current password')} rules={[{ required: true }]}><Input.Password autoComplete="current-password" /></Form.Item>
        <Form.Item name="password" label={t('New password')} rules={[{ required: true }, { min: passwordMin, message: t('at least {n} characters', { n: passwordMin }) }]}>
          <Input.Password autoComplete="new-password" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
