import { Card, Collapse, Descriptions, Empty, Space, Tag, Tooltip, Typography } from 'antd';
import { LinkOutlined } from '@ant-design/icons';
import { isNum } from '../format.js';
import { useI18n } from '../i18n.jsx';

const fmtInt = (v) => (isNum(v) ? v.toLocaleString() : v);
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

/** A list of sourced facts: text + quote (tooltip) + link to the source. */
function Facts({ facts }) {
  if (!facts?.length) return null;
  return (
    <ul style={{ paddingLeft: 20, margin: '4px 0 8px' }}>
      {facts.map((f, i) => (
        <li key={i}>
          <span>{f.fact}</span>{' '}
          {f.source && <Tooltip title={f.quote ? `“${f.quote}”` : f.source}>
            <a href={f.source} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}><LinkOutlined /> {host(f.source)}</a></Tooltip>}
        </li>))}
    </ul>
  );
}

const text = (v) => (v && typeof v === 'object' ? (v.summary || v.description || v.value || null) : v);
/** A value that may carry its source: "x" or {value, source, quote}. Dates arrive as ISO strings. */
function Sourced({ v, date }) {
  if (v === null || v === undefined || v === '') return '–';
  const val = typeof v === 'object' ? v.value : v;
  const shown = date ? String(val).slice(0, 10) : String(val);
  if (typeof v !== 'object' || !v.source) return shown;
  return (<span>{shown}{' '}<Tooltip title={v.quote ? `“${v.quote}”` : v.source}>
    <a href={v.source} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}><LinkOutlined /> {host(v.source)}</a></Tooltip></span>);
}
const params = (n) => (isNum(n) ? (n >= 1e9 ? `${(n / 1e9).toFixed(n >= 1e11 ? 0 : 2)}B` : `${(n / 1e6).toFixed(0)}M`) : null);

/**
 * Sourced background of a published model: organization, release, license, paper, architecture
 * (from its config.json + the report), training (pre / post), datasets, evaluation notes.
 * Data: references/dossiers (server/src/services/dossiers.js).
 */
export default function ModelDossier({ dossier }) {
  const { t } = useI18n();
  const a = dossier?.architecture;
  const f = dossier?.family;
  if (!a && !f) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('No dossier for this model yet (organization, architecture and training details are compiled for the major families).')} />;
  }
  const moe = a && (a.num_experts || a.n_routed_experts || a.num_local_experts);
  const attn = a?.attention_type ? `${a.attention_type}${a.kv_groups && a.attention_type === 'GQA' ? ` (${a.kv_groups} query heads per KV head)` : ''}`
    : a && isNum(a.num_attention_heads) && isNum(a.num_key_value_heads)
      ? (a.num_key_value_heads === a.num_attention_heads ? 'MHA' : a.num_key_value_heads === 1 ? 'MQA' : `GQA (${a.num_attention_heads}/${a.num_key_value_heads})`) : null;
  const archItems = a ? [
    ['Parameters', params(a.params_total)],
    ['Type', [a.model_type, (a.architectures || []).join(', ')].filter(Boolean).join(' · ')],
    ['Layers', a.num_hidden_layers], ['Hidden size', fmtInt(a.hidden_size)], ['FFN size', fmtInt(a.intermediate_size)],
    ['Attention heads', a.num_attention_heads], ['KV heads', a.num_key_value_heads], ['Attention', attn], ['Head dim', a.head_dim],
    ['Vocabulary', fmtInt(a.vocab_size)], ['Context (positions)', fmtInt(a.max_position_embeddings)],
    ['RoPE θ', fmtInt(a.rope_theta)], ['RoPE scaling', a.rope_scaling ? JSON.stringify(a.rope_scaling) : null],
    ['Sliding window', a.sliding_window], ['Activation', a.hidden_act], ['Tied embeddings', a.tie_word_embeddings === undefined ? null : String(a.tie_word_embeddings)],
    ['Experts', moe ? `${moe}${a.num_experts_per_tok ? ` (${a.num_experts_per_tok} active per token)` : ''}${a.n_shared_experts ? ` + ${a.n_shared_experts} shared` : ''}` : null],
    ['Expert FFN size', fmtInt(a.moe_intermediate_size)], ['MLA (kv / q LoRA rank)', a.kv_lora_rank ? `${a.kv_lora_rank} / ${a.q_lora_rank ?? '–'}` : null],
    ['dtype', a.torch_dtype], ['License (repo)', a.license], ['Note', a.note || a.error || null],
  ].filter(([, v]) => v !== null && v !== undefined && v !== '') : [];
  const train = f?.training || {};
  const sections = [
    a && { key: 'arch', label: t('Architecture (config.json)'), children: (
      <>
        <Descriptions size="small" bordered column={{ xs: 1, sm: 2, md: 2, lg: 2, xl: 2, xxl: 2 }} labelStyle={{ width: 140 }}
          items={archItems.map(([k, v]) => ({ label: k, children: <span style={{ whiteSpace: String(v).length < 24 ? 'nowrap' : 'normal', wordBreak: 'break-word' }}>{String(v)}</span> }))} />
        {a.config_url && <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('Source')}: <a href={a.config_url} target="_blank" rel="noreferrer">{a.source_repo || a.config_url}</a></Typography.Text>}
      </>) },
    f?.architecture && { key: 'farch', label: t('Architecture (report)'), children: (
      <>{text(f.architecture) && <Typography.Paragraph>{text(f.architecture)}</Typography.Paragraph>}<Facts facts={f.architecture.facts} /></>) },
    (train.pretraining || train.post_training) && { key: 'train', label: t('Training'), children: (
      <>
        {train.pretraining && <><Typography.Text strong>{t('Pre-training')}</Typography.Text>
          {train.pretraining.tokens && <div><Tag color="blue">{t('{n} tokens', { n: train.pretraining.tokens })}</Tag></div>}
          {['data', 'stages'].map((k) => train.pretraining[k] && <Typography.Paragraph key={k} style={{ margin: '4px 0' }}>{text(train.pretraining[k])}</Typography.Paragraph>)}
          <Facts facts={train.pretraining.facts} /></>}
        {train.post_training && <><Typography.Text strong>{t('Post-training')}</Typography.Text>
          {['sft', 'rl', 'summary'].map((k) => train.post_training[k] && <Typography.Paragraph key={k} style={{ margin: '4px 0' }}><b>{k.toUpperCase()}</b>: {text(train.post_training[k])}</Typography.Paragraph>)}
          <Facts facts={train.post_training.facts} /></>}
        {(train.compute || train['compute / hardware']) && <Typography.Paragraph type="secondary">{text(train.compute || train['compute / hardware'])}</Typography.Paragraph>}
      </>) },
    f?.datasets?.length > 0 && { key: 'data', label: t('Datasets'), children: (
      <ul style={{ paddingLeft: 20, margin: 0 }}>{f.datasets.map((d, i) => (
        <li key={i}>{d.name || d.description}{d.source && <> {' '}<Tooltip title={d.quote ? `“${d.quote}”` : d.source}>
          <a href={d.source} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}><LinkOutlined /> {host(d.source)}</a></Tooltip></>}</li>))}</ul>) },
    f?.evaluation_notes && { key: 'eval', label: t('How the report evaluates'), children: (
      <>{text(f.evaluation_notes) && <Typography.Paragraph>{text(f.evaluation_notes)}</Typography.Paragraph>}<Facts facts={f.evaluation_notes.facts} /></>) },
  ].filter(Boolean);

  return (
    <Card size="small" title={t('Model overview')}>
      {f && (
        <Descriptions size="small" column={{ xs: 1, md: 2 }} style={{ marginBottom: 8 }} items={[
          { label: t('Family'), children: f.family },
          { label: t('Organization'), children: f.organization || '–' },
          { label: t('Release'), children: <Sourced v={f.release_date} date /> },
          { label: t('License'), children: <Sourced v={f.license} /> },
          ...(f.paper?.url ? [{ label: t('Paper'), span: 2, children: <a href={f.paper.url} target="_blank" rel="noreferrer">{f.paper.title || f.paper.url}</a> }] : []),
        ]} />)}
      <Collapse size="small" defaultActiveKey={sections.slice(0, 2).map((s) => s.key)} items={sections} />
      {f?.sources?.length > 0 && (
        <Space size={[4, 4]} wrap style={{ marginTop: 8 }}>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('Sources')}:</Typography.Text>
          {f.sources.slice(0, 8).map((u) => <a key={u} href={u} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>{host(u)}</a>)}
        </Space>)}
    </Card>
  );
}
