import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Form, Input, Modal, Radio, Typography } from 'antd';
import { api } from '../api.js';
import { useAction, useApi } from './common.jsx';
import { useI18n } from '../i18n.jsx';

const NAME_RE = /^[A-Za-z0-9._-]+$/;

/** `base`, or `base-2`, `base-3`, … whichever is not taken (same rule as the server). */
function freeName(base, taken) {
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}-${i}`)) i += 1;
  return `${base}-${i}`;
}

/**
 * Copy a suite into a new suite of the user's own, then open it in the editor.
 * `suite`: the saved suite ({_id, name, description, source}); null = closed.
 * `edited`: the suite as currently shown in the editor, when it has unsaved changes (offers a choice).
 */
export default function CopySuiteModal({ suite, edited, onClose }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const act = useAction();
  const list = useApi(suite ? '/suites' : null);
  const taken = useMemo(() => new Set((list.data || []).map((s) => s.name)), [list.data]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [useEdited, setUseEdited] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!suite) return;
    setDescription((edited || suite).description || '');
    setUseEdited(true);
  }, [suite, edited]);
  useEffect(() => { if (suite && list.data) setName(freeName(`${suite.name}-copy`, taken)); }, [suite, list.data, taken]);

  const trimmed = name.trim();
  const error = !trimmed ? t('enter a name')
    : !NAME_RE.test(trimmed) ? t('letters, digits, . _ - only')
      : taken.has(trimmed) ? t('a suite with this name exists already') : null;

  const create = async () => {
    setBusy(true);
    try {
      const body = { name: trimmed, description, ...(edited && useEdited ? { content: edited } : {}) };
      const copy = await act(() => api.post(`/suites/${suite._id}/duplicate`, body), t('copied to {name}', { name: trimmed }));
      onClose();
      navigate(`/suites/${copy._id}`);
    } catch { /* message shown */ } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={Boolean(suite)} title={t('Copy suite {name}', { name: suite?.name || '' })} okText={t('Create copy')} onOk={create} onCancel={onClose}
      okButtonProps={{ disabled: Boolean(error) || list.loading, loading: busy }} destroyOnClose>
      <Typography.Paragraph type="secondary">
        {t('The copy gets the same datasets, few-shot counts, limits and decoding settings. It is a new suite of your own that you can change; the original stays as it is.')}
      </Typography.Paragraph>
      {suite?.source === 'project' && <Alert type="info" showIcon style={{ marginBottom: 12 }}
        message={t('The copy is stored in the dashboard only and is not linked to {file}.', { file: suite.projectFile })} />}
      <Form layout="vertical" onFinish={() => !error && create()}>
        <Form.Item label={t('Name')} required validateStatus={error && trimmed ? 'error' : undefined} help={trimmed ? error : undefined}>
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} onPressEnter={() => !error && create()} />
        </Form.Item>
        <Form.Item label={t('Description')}>
          <Input.TextArea autoSize={{ minRows: 1, maxRows: 4 }} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Form.Item>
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
