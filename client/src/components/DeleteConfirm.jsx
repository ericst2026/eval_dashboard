import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Popconfirm, Spin, Typography } from 'antd';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { useAction } from './common.jsx';

const LINK = { evaluation: (id) => `/evaluations/${id}`, suite: (id) => `/suites/${id}`, model: () => '/models' };

/**
 * Delete with a dependency check (server: services/trash.js). Opening the confirmation asks
 * /trash/dependencies/<kind>/<id>: what blocks the delete is listed in red and disables OK; what the
 * delete affects is listed below. The item goes to the Trash (restorable there), it is not removed.
 *   kind: evaluation | model | suite | dataset | user | reference;  id: _id (dataset / reference: name)
 *   url: the DELETE route;  ignore: blocking reasons the caller handles (e.g. 'running' with force)
 */
export default function DeleteConfirm({ kind, id, title, url, onDone, ignore = [], description, okText, success, disabled, children }) {
  const { t } = useI18n();
  const act = useAction();
  const [deps, setDeps] = useState(null);
  const [error, setError] = useState(null);
  const load = async (open) => {
    if (!open) return;
    setDeps(null); setError(null);
    try { setDeps(await api.get(`/trash/dependencies/${kind}/${encodeURIComponent(id)}`)); } catch (e) { setError(e.message); }
  };
  const blocking = (deps?.blocking || []).filter((b) => !ignore.includes(b.reason));
  const body = (
    <div style={{ maxWidth: 380 }}>
      {description && <div style={{ marginBottom: 6 }}>{description}</div>}
      {!deps && !error && <Spin size="small" />}
      {error && <Alert type="error" showIcon message={error} />}
      {blocking.length > 0 && (
        <Alert type="error" showIcon style={{ marginBottom: 6 }} message={t('Cannot be deleted yet')}
          description={<ul style={{ margin: 0, paddingLeft: 18 }}>{blocking.map((b) => (
            <li key={`${b.kind}:${b.id}`}>{LINK[b.kind] ? <Link to={LINK[b.kind](b.id)}>{b.name}</Link> : b.name} <Typography.Text type="secondary">({t(b.reason)})</Typography.Text></li>))}</ul>} />
      )}
      {(deps?.affected || []).filter((x) => x.count).map((x) => (
        <div key={x.kind} style={{ fontSize: 12 }}>
          <b>{x.count}</b> {t(x.kind)}: {t(x.note)}
          {x.items?.length > 0 && <div style={{ maxHeight: 90, overflow: 'auto' }}>{x.items.map((i) => (
            <div key={i.id}>· {LINK[i.kind] ? <Link to={LINK[i.kind](i.id)}>{i.name}</Link> : i.name}</div>))}{x.count > x.items.length ? '…' : ''}</div>}
        </div>
      ))}
      {deps && !blocking.length && <Typography.Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 6 }}>
        {t('It moves to the Trash: hidden everywhere, and it can be restored there.')}</Typography.Text>}
    </div>
  );
  return (
    <Popconfirm title={title} description={body} okText={okText || t('Delete')} disabled={disabled} onOpenChange={load}
      okButtonProps={{ danger: true, disabled: !deps || blocking.length > 0 }}
      onConfirm={async () => { const r = await act(() => api.del(url), success || t('moved to the Trash')); onDone?.(r); }}>
      {children}
    </Popconfirm>
  );
}
