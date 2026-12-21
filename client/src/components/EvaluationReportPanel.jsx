import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Empty, InputNumber, Select, Space, Switch, Table, Tag, Tooltip, Typography } from 'antd';
import { DownloadOutlined, FileSearchOutlined, PrinterOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { fmtDate, isNum } from '../format.js';
import { tk, useI18n } from '../i18n.jsx';
import { useAction, useApi } from './common.jsx';
import Markdown from './Markdown.jsx';

const CSS = `body{font-family:system-ui,-apple-system,"Segoe UI","Hiragino Sans","Yu Gothic UI",sans-serif;max-width:1000px;margin:32px auto;padding:0 16px;color:#1f1f1f;line-height:1.55}
table{border-collapse:collapse;margin:8px 0 16px;font-size:13px}th,td{border:1px solid #d9d9d9;padding:4px 8px;text-align:left}th{background:#fafafa}
h1{font-size:24px}h2{font-size:19px;margin-top:28px;border-bottom:1px solid #eee;padding-bottom:4px}code{background:#f5f5f5;padding:1px 4px;border-radius:4px}
@media print{body{margin:0}h2{break-after:avoid}table{break-inside:avoid}}`;
const LEVEL = {
  below_minimum: { color: 'error', text: tk('below minimum') }, minimum: { color: 'warning', text: tk('minimum') },
  usable: { color: 'processing', text: tk('usable') }, strong: { color: 'success', text: tk('strong') },
};
const f1 = (v) => (isNum(v) ? v.toFixed(1) : '–');

function LevelTag({ level, uncertain }) {
  const { t } = useI18n();
  if (!level) return <Typography.Text type="secondary">–</Typography.Text>;
  return <Tooltip title={uncertain ? t('the 95% interval reaches the next level: this level may be noise') : undefined}>
    <Tag color={LEVEL[level].color} style={{ marginInlineEnd: 0 }}>{t(LEVEL[level].text)}{uncertain ? ' ?' : ''}</Tag></Tooltip>;
}

/**
 * Analysis report of one evaluation: scores against reference levels per benchmark and domain, weakest subjects,
 * setup problems and what to train next (internal, no LLM); optionally a teacher LLM labels failed samples and
 * writes the narrative. Reports are stored and can be downloaded or printed.
 */
export default function EvaluationReportPanel({ ev }) {
  const { t, lang } = useI18n();
  const { isAdmin } = useAuth();
  const act = useAction();
  const status = useApi('/analysis/llm');
  const history = useApi('/analysis/evaluation-report', { evaluation: ev._id });
  const [teacher, setTeacher] = useState(false);
  const [perTask, setPerTask] = useState(6);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState(null);
  const [last, setLast] = useState(null);
  const htmlRef = useRef(null);
  const docs = history.data || [];
  const shown = docs.find((d) => d._id === pick) || docs[0];
  const ready = status.data?.ready;
  const data = shown?.data;

  const run = async () => {
    setBusy(true); setLast(null);
    try {
      const r = await act(() => api.post('/analysis/evaluation-report', { evaluation: ev._id, language: lang, teacher: teacher && Boolean(ready), perTask }),
        (x) => (x.llm?.used ? t('Analysis report ready') : t('Analysis report ready (internal analysis)')));
      setLast(r.llm);
      await history.reload();
      setPick(r._id);
    } catch { /* message shown */ } finally { setBusy(false); }
  };
  const fileName = (ext) => `analysis-report_${ev.modelName}_${(shown?.createdAt || '').slice(0, 10)}.${ext}`.replace(/[^\w.-]+/g, '_');
  const save = (content, type, name) => {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const html = () => `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${t('Analysis report')}: ${ev.modelName}</title><style>${CSS}</style></head><body>${htmlRef.current?.innerHTML || ''}</body></html>`;
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(html()); w.document.close(); w.focus();
    setTimeout(() => w.print(), 300);
  };

  return (
    <Card size="small" title={<Space><FileSearchOutlined />{t('Analysis report')}</Space>}
      extra={<Space wrap>
        <Tooltip title={ready ? t('the teacher LLM ({model}, Settings → Analysis LLM) reads failed samples of the weakest benchmarks, labels the kind of error and writes the summary', { model: status.data?.model || '' })
          : t('no analysis LLM configured: the report has the internal analysis only')}>
          <Space size={4}><Switch size="small" checked={teacher && Boolean(ready)} disabled={!ready} onChange={setTeacher} />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('Teacher LLM')}</Typography.Text></Space>
        </Tooltip>
        {teacher && ready && <Tooltip title={t('failed samples the teacher reads per weak benchmark (up to 4 benchmarks)')}>
          <InputNumber size="small" min={1} max={20} value={perTask} onChange={(v) => setPerTask(v || 6)} style={{ width: 70 }} addonAfter={t('samples')} /></Tooltip>}
        <Button size="small" type="primary" icon={<FileSearchOutlined />} loading={busy} onClick={run}>{t('Generate report')}</Button>
      </Space>}>
      <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
        {t('Where this model is weak and what to train next. Internal analysis (no LLM): each benchmark against reference levels (minimum / usable / strong, derived from published results), the score above chance, a summary per domain, the weakest subjects inside each benchmark, setup problems that lower a score without being a weakness of the model, and training methods for the weak domains. With the teacher LLM: failed samples are labelled with the kind of error, and a summary with recommendations is written.')}
        {' '}<a href="/docs/user-guide.html#analysis-report" target="_blank" rel="noreferrer">{t('How the levels are derived')}</a>
      </Typography.Paragraph>
      {!status.loading && !ready && (
        <Alert type="info" showIcon style={{ marginBottom: 12 }} message={t('No analysis LLM configured: the report has the internal analysis only.')}
          description={isAdmin ? <span>{t('Set a vLLM URL and model on the')} <Link to="/settings">{t('Settings')}</Link> {t('page.')}</span> : t('Ask an administrator to configure the analysis LLM.')} />)}
      {busy && <Alert type="info" showIcon style={{ marginBottom: 12 }} message={teacher ? t('Analysing (the teacher LLM can take a few minutes)…') : t('Analysing…')} />}
      {last && !last.used && last.error && (
        <Alert type="warning" showIcon closable style={{ marginBottom: 12 }} message={t('The teacher LLM could not be used; the report has the internal analysis only.')} description={last.error} />)}
      {shown ? (
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <Space wrap>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{fmtDate(shown.createdAt)}</Typography.Text>
            {shown.model ? <Tag color="purple">{t('teacher: {model}', { model: shown.model })}</Tag> : <Tag>{t('internal analysis')}</Tag>}
            {docs.length > 1 && <Select size="small" style={{ minWidth: 240 }} value={shown._id} onChange={setPick}
              options={docs.map((d) => ({ value: d._id, label: `${fmtDate(d.createdAt)} · ${d.model || t('internal analysis')}` }))} />}
            <Button size="small" icon={<DownloadOutlined />} onClick={() => save(shown.text, 'text/markdown', fileName('md'))}>Markdown</Button>
            <Button size="small" icon={<DownloadOutlined />} onClick={() => save(html(), 'text/html', fileName('html'))}>HTML</Button>
            <Button size="small" icon={<PrinterOutlined />} onClick={print}>{t('Print / PDF')}</Button>
          </Space>
          {data?.domains?.length > 0 && (
            <Table size="small" rowKey="id" pagination={false} dataSource={data.domains} columns={[
              { title: t('Domain'), dataIndex: 'name', render: (n, d) => <Tooltip title={d.description}>{n}</Tooltip> },
              { title: t('Level'), dataIndex: 'level', width: 130, render: (l) => <LevelTag level={l} /> },
              { title: <Tooltip title={t('random baseline = 0, perfect = 100; mean of the domain\'s benchmarks')}>{t('Above chance')}</Tooltip>, dataIndex: 'meanNormalized', width: 120, align: 'right', render: f1 },
              { title: t('Benchmarks'), render: (_, d) => <Space size={[4, 4]} wrap>{d.benchmarks.map((b) => {
                const x = data.benchmarks.find((y) => y.entry === b);
                return <Tooltip key={b} title={x ? `${f1(x.value)}${x.levels ? ` · ${x.levels.minimum} / ${x.levels.usable} / ${x.levels.strong}` : ''}` : undefined}>
                  <Tag color={x?.level ? LEVEL[x.level].color : 'default'} style={{ marginInlineEnd: 0 }}>{b}</Tag></Tooltip>;
              })}</Space> },
            ]} />
          )}
          <div ref={htmlRef} className="training-report"><Markdown text={shown.text} /></div>
        </Space>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('No analysis report yet. Press "Generate report".')} />}
    </Card>
  );
}
