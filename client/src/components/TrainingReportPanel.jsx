import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Empty, Select, Space, Switch, Tag, Tooltip, Typography } from 'antd';
import { DownloadOutlined, FileTextOutlined, PrinterOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { fmtDate } from '../format.js';
import { useI18n } from '../i18n.jsx';
import { useAction, useApi } from './common.jsx';
import Markdown from './Markdown.jsx';

const CSS = `body{font-family:system-ui,-apple-system,"Segoe UI","Hiragino Sans","Yu Gothic UI",sans-serif;max-width:1000px;margin:32px auto;padding:0 16px;color:#1f1f1f;line-height:1.55}
table{border-collapse:collapse;margin:8px 0 16px;font-size:13px}th,td{border:1px solid #d9d9d9;padding:4px 8px;text-align:left}th{background:#fafafa}
h1{font-size:24px}h2{font-size:19px;margin-top:28px;border-bottom:1px solid #eee;padding-bottom:4px}code{background:#f5f5f5;padding:1px 4px;border-radius:4px}
@media print{body{margin:0}h2{break-after:avoid}table{break-inside:avoid}}`;

/**
 * Training report for the model shown on Model progress: the factual report computed from the
 * scores of every training stage, plus a narrative drafted by the analysis LLM (vLLM by default,
 * Settings page). Stored reports can be re-opened, downloaded (Markdown / HTML) or printed (PDF).
 */
export default function TrainingReportPanel({ model, suite }) {
  const { t, lang } = useI18n();
  const { isAdmin } = useAuth();
  const act = useAction();
  const status = useApi('/analysis/llm');
  const history = useApi(model ? '/analysis/training-report' : null, { model, suite: suite || undefined });
  const [useLlm, setUseLlm] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState(null);
  const [last, setLast] = useState(null);
  const htmlRef = useRef(null);
  const docs = history.data || [];
  const shown = docs.find((d) => d._id === pick) || docs[0];
  const ready = status.data?.ready;

  const run = async () => {
    setBusy(true); setLast(null);
    try {
      const r = await act(() => api.post('/analysis/training-report', { model, suite, language: lang, useLlm: useLlm && ready }),
        (x) => (x.llm?.used ? t('Training report ready') : t('Training report ready (without narrative)')));
      setLast(r.llm);
      await history.reload();
      setPick(r._id);
    } catch { /* message shown */ } finally { setBusy(false); }
  };
  const fileName = (ext) => `training-report_${model}${suite ? `_${suite}` : ''}_${(shown?.createdAt || '').slice(0, 10)}.${ext}`.replace(/[^\w.-]+/g, '_');
  const save = (content, type, name) => {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const html = () => `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${t('Training report')}: ${model}</title><style>${CSS}</style></head><body>${htmlRef.current?.innerHTML || ''}</body></html>`;
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(html()); w.document.close(); w.focus();
    setTimeout(() => w.print(), 300);
  };

  return (
    <Card size="small" title={<Space><FileTextOutlined />{t('Training report')}</Space>}
      extra={<Space wrap>
        <Tooltip title={ready ? t('the analysis LLM ({model}) drafts the narrative from the measured data', { model: status.data?.model || '' }) : t('no analysis LLM configured: the report contains the measured data only')}>
          <Space size={4}><Switch size="small" checked={useLlm && Boolean(ready)} disabled={!ready} onChange={setUseLlm} /><Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('LLM narrative')}</Typography.Text></Space>
        </Tooltip>
        <Button size="small" type="primary" icon={<FileTextOutlined />} loading={busy} disabled={!model} onClick={run}>{t('Generate report')}</Button>
      </Space>}>
      <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
        {t('A document about the training process and the performance at each stage: timeline of the evaluated checkpoints, scores per stage with 95% intervals, significant changes between stages, findings, comparison with published models, and a narrative with recommendations drafted by the analysis LLM.')}
      </Typography.Paragraph>
      {!status.loading && !ready && (
        <Alert type="info" showIcon style={{ marginBottom: 12 }} message={t('No analysis LLM configured: reports contain the measured data only.')}
          description={isAdmin ? <span>{t('Set a vLLM URL and model on the')} <Link to="/settings">{t('Settings')}</Link> {t('page.')}</span> : t('Ask an administrator to configure the analysis LLM.')} />)}
      {busy && <Alert type="info" showIcon style={{ marginBottom: 12 }} message={t('Writing the report (the LLM can take a few minutes)…')} />}
      {last && !last.used && last.error && (
        <Alert type="warning" showIcon closable style={{ marginBottom: 12 }} message={t('The LLM narrative could not be generated; the report has the measured data only.')} description={last.error} />)}
      {shown ? (
        <Space direction="vertical" style={{ width: '100%' }} size={8}>
          <Space wrap>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{fmtDate(shown.createdAt)}</Typography.Text>
            {shown.model ? <Tag color="purple">{shown.model}</Tag> : <Tag>{t('data only')}</Tag>}
            {docs.length > 1 && <Select size="small" style={{ minWidth: 240 }} value={shown._id} onChange={setPick}
              options={docs.map((d) => ({ value: d._id, label: `${fmtDate(d.createdAt)} · ${d.model || t('data only')}` }))} />}
            <Button size="small" icon={<DownloadOutlined />} onClick={() => save(shown.text, 'text/markdown', fileName('md'))}>Markdown</Button>
            <Button size="small" icon={<DownloadOutlined />} onClick={() => save(html(), 'text/html', fileName('html'))}>HTML</Button>
            <Button size="small" icon={<PrinterOutlined />} onClick={print}>{t('Print / PDF')}</Button>
          </Space>
          <div ref={htmlRef} className="training-report"><Markdown text={shown.text} /></div>
        </Space>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('No training report yet. Press "Generate report".')} />}
    </Card>
  );
}
