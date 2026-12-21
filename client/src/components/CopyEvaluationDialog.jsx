import { useEffect, useState } from 'react';
import { Col, Form, Input, InputNumber, Modal, Row, Select, Switch, Typography } from 'antd';
import { LockOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { useAction, useApi } from './common.jsx';
import { useI18n } from '../i18n.jsx';

/**
 * Copy an evaluation: a new one with the same suite and options, owned by the user. The model can be
 * changed (e.g. another checkpoint). `ev`: the evaluation, null = closed; `onCopied(copy)` after creation.
 */
export default function CopyEvaluationDialog({ ev, onClose, onCopied }) {
  const { t } = useI18n();
  const act = useAction();
  const models = useApi(ev ? '/models' : null);
  const [name, setName] = useState('');
  const [model, setModel] = useState(null);
  const [cpLabel, setCpLabel] = useState('');
  const [cpStep, setCpStep] = useState(null);
  const [notes, setNotes] = useState('');
  const [start, setStart] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!ev) return;
    setName(`${ev.name} (copy)`);
    setModel(ev.model || null);
    setCpLabel(ev.checkpoint?.label || '');
    setCpStep(ev.checkpoint?.step ?? null);
    setNotes(ev.notes || '');
    setStart(true);
  }, [ev]);

  const known = (models.data || []).some((m) => m._id === model);
  // another model: the original's training stage does not apply to it
  const changeModel = (id) => {
    setModel(id);
    if (id !== ev.model) { setCpLabel(''); setCpStep(null); } else { setCpLabel(ev.checkpoint?.label || ''); setCpStep(ev.checkpoint?.step ?? null); }
  };

  const create = async () => {
    if (busy || !name.trim() || !known) return;
    setBusy(true);
    try {
      const copy = await act(() => api.post(`/evaluations/${ev._id}/duplicate`, {
        name: name.trim(), model, notes, start, checkpoint: { label: cpLabel, step: cpStep },
      }), start ? t('copied and started') : t('copied'));
      onClose();
      onCopied?.(copy);
    } catch { /* message shown */ } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={Boolean(ev)} title={t('Copy evaluation {name}', { name: ev?.name || '' })} okText={start ? t('Copy and start') : t('Create copy')}
      onOk={create} onCancel={onClose} okButtonProps={{ disabled: !name.trim() || !known, loading: busy }} destroyOnClose width={560}>
      <Typography.Paragraph type="secondary">
        {t('The copy is a new evaluation with the same test suite ({suite}) and options ({subset}). The model and suite are used as they are now. The original and its results stay as they are.',
          { suite: ev?.suiteName || '', subset: ev?.subset || t('all samples') })}
      </Typography.Paragraph>
      <Form layout="vertical">
        <Form.Item label={t('Name')} required>
          <Input autoFocus value={name} maxLength={200} onChange={(e) => setName(e.target.value)} onPressEnter={create} />
        </Form.Item>
        <Form.Item label={t('Model')} required validateStatus={models.data && !known ? 'error' : undefined}
          help={models.data && !known ? t('the original model is not available (deleted, or private); choose one') : undefined}>
          <Select showSearch loading={models.loading} value={known ? model : null} onChange={changeModel} placeholder={t('model profile')}
            optionFilterProp="search" options={(models.data || []).map((m) => ({ value: m._id, search: m.name,
              label: <span>{m.visibility === 'private' && <LockOutlined style={{ marginRight: 6, opacity: 0.7 }} />}{m.name}
                {m._id === ev?.model && <span style={{ opacity: 0.55, marginLeft: 6, fontSize: 12 }}>· {t('as the original')}</span>}</span> }))} />
        </Form.Item>
        <Row gutter={12}>
          <Col span={14}><Form.Item label={t('Checkpoint / training stage')}>
            <Input value={cpLabel} maxLength={80} placeholder={t('e.g. sft-v2, step-12000, epoch 3')} onChange={(e) => setCpLabel(e.target.value)} /></Form.Item></Col>
          <Col span={10}><Form.Item label={t('Step')}>
            <InputNumber style={{ width: '100%' }} value={cpStep} min={0} onChange={setCpStep} /></Form.Item></Col>
        </Row>
        <Form.Item label={t('Notes')}>
          <Input.TextArea autoSize={{ minRows: 1, maxRows: 4 }} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Form.Item>
        <Form.Item style={{ marginBottom: 0 }}>
          <Switch checked={start} onChange={setStart} /> <Typography.Text style={{ marginLeft: 8 }}>{t('start it now (it waits in the queue if every run slot is busy)')}</Typography.Text>
        </Form.Item>
      </Form>
    </Modal>
  );
}
