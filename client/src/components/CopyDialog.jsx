import { useEffect, useMemo, useState } from 'react';
import { Alert, Form, Input, Modal, Radio, Typography } from 'antd';
import { api } from '../api.js';
import { useAction, useApi } from './common.jsx';
import { tk, useI18n } from '../i18n.jsx';

const NAME_RE = /^[A-Za-z0-9._-]+$/;

/** `base`, or `base-2`, `base-3`, … whichever is not taken (same rule as the server). */
function freeName(base, taken) {
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}-${i}`)) i += 1;
  return `${base}-${i}`;
}

const KINDS = {
  suite: { list: '/suites', url: (id) => `/suites/${id}/duplicate`, title: tk('Copy suite {name}'),
    what: tk('The copy gets the same datasets, few-shot counts, limits and decoding settings. It is a new suite you can change; the original stays as it is.') },
  model: { list: '/models', url: (id) => `/models/${id}/duplicate`, title: tk('Copy model {name}'),
    what: tk('The copy gets the same backend, server, decoding and chat settings. It is a new profile you can change; the original stays as it is.') },
};

/**
 * Copy a suite or a model profile (administrators). `item`: the saved one ({_id, name, description, source, projectFile});
 * null = closed. `edited` (suites): the contents shown in the editor when they have unsaved changes (offers a choice).
 * `onCopied(copy)` runs after the copy is created.
 */
export default function CopyDialog({ kind, item, edited, onClose, onCopied }) {
  const { t } = useI18n();
  const act = useAction();
  const k = KINDS[kind];
  const list = useApi(item ? k.list : null);
  const taken = useMemo(() => new Set((list.data || []).map((s) => s.name)), [list.data]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [useEdited, setUseEdited] = useState(true);
  const [visibility, setVisibility] = useState('public');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!item) return;
    setDescription((edited || item).description || item.config?.description || '');
    setUseEdited(true);
    setVisibility('public');
  }, [item, edited]);
  useEffect(() => { if (item && list.data) setName(freeName(`${item.name}-copy`, taken)); }, [item, list.data, taken]);

  const trimmed = name.trim();
  const error = !trimmed ? t('enter a name')
    : !NAME_RE.test(trimmed) ? t('letters, digits, . _ - only')
      : taken.has(trimmed) ? (kind === 'suite' ? t('a suite with this name exists already') : t('a model with this name exists already')) : null;

  const create = async () => {
    if (error || busy) return;
    setBusy(true);
    try {
      const body = { name: trimmed, description, ...(edited && useEdited ? { content: edited } : {}), ...(kind === 'model' ? { visibility } : {}) };
      const copy = await act(() => api.post(k.url(item._id), body), t('copied to {name}', { name: trimmed }));
      onClose();
      onCopied?.(copy);
    } catch { /* message shown */ } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={Boolean(item)} title={t(k.title, { name: item?.name || '' })} okText={t('Create copy')} onOk={create} onCancel={onClose}
      okButtonProps={{ disabled: Boolean(error) || list.loading, loading: busy }} destroyOnClose>
      <Typography.Paragraph type="secondary">{t(k.what)}</Typography.Paragraph>
      {item?.source === 'project' && <Alert type="info" showIcon style={{ marginBottom: 12 }}
        message={t('The copy is stored in the dashboard only and is not linked to {file}.', { file: item.projectFile })} />}
      <Form layout="vertical">
        <Form.Item label={t('Name')} required validateStatus={error && trimmed ? 'error' : undefined} help={trimmed ? error : undefined}>
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} onPressEnter={create} />
        </Form.Item>
        <Form.Item label={t('Description')}>
          <Input.TextArea autoSize={{ minRows: 1, maxRows: 4 }} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Form.Item>
        {kind === 'model' && <Form.Item label={t('Who can use the copy')} style={{ marginBottom: 0 }}>
          <Radio.Group value={visibility} onChange={(e) => setVisibility(e.target.value)}>
            <Radio value="public">{t('public')}</Radio>
            <Radio value="private">{t('private')}</Radio>
          </Radio.Group>
        </Form.Item>}
        {edited && <Form.Item label={t('Contents')} style={{ marginBottom: 0 }}>
          <Radio.Group value={useEdited} onChange={(e) => setUseEdited(e.target.value)}>
            <Radio value>{t('as shown, with my unsaved changes')}</Radio>
            <Radio value={false}>{t('the saved suite')}</Radio>
          </Radio.Group>
        </Form.Item>}
      </Form>
    </Modal>
  );
}
