import { Button, Card, Descriptions, Drawer, Space, Table, Tooltip, Typography } from 'antd';
import { LinkOutlined } from '@ant-design/icons';
import { useApi } from './common.jsx';
import { isNum } from '../format.js';
import { tk, useI18n } from '../i18n.jsx';
import ModelDossier from './ModelDossier.jsx';
import { BenchmarkField, SimilarModels } from './ReferenceExtras.jsx';

const fmt = (v, d = 1) => (isNum(v) ? v.toFixed(d) : '–');
const sizeLabel = (m) => (isNum(m?.sizeB) ? `${m.sizeB >= 10 ? Math.round(m.sizeB) : m.sizeB}B${isNum(m.activeB) ? `-A${m.activeB}B` : ''}` : '?');
const KIND_TEXT = { any: tk('any'), base: tk('base'), instruct: tk('instruct') };
const tKind = (t, k) => (KIND_TEXT[k] ? t(KIND_TEXT[k]) : k);

/**
 * One published model: facts, dossier, similar models and its published scores per source.
 * compareLabel / onCompare: the main button (Reference models: open Compare with mine; on Compare with mine
 * itself: highlight the model in the ranking without leaving the page or the evaluation picked there).
 */
export default function ReferenceModelDrawer({ name, onClose, srcTitle, onCompare, onOpen, compareLabel }) {
  const { t } = useI18n();
  const { data, loading } = useApi(name ? `/references/models/${encodeURIComponent(name)}` : null);
  const bySource = new Map();
  for (const s of data?.scores || []) (bySource.get(s.source) || bySource.set(s.source, []).get(s.source)).push(s);
  const spec = new Map((data?.sources || []).map((s) => [s.key, s]));
  const m = data?.model;
  return (
    <Drawer open={Boolean(name)} onClose={onClose} width={Math.min(760, window.innerWidth)} title={name} loading={loading}
      extra={<Button type="primary" onClick={() => onCompare(name)}>{compareLabel || t('Compare with my evaluation')}</Button>}>
      {m && (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Descriptions size="small" bordered column={2} items={[
            { label: t('Family'), children: m.family || '–' }, { label: t('Version'), children: m.version || '–' },
            { label: t('Size'), children: sizeLabel(m) }, { label: t('Kind'), children: tKind(t, m.kind) },
            { label: 'Hugging Face', span: 2, children: m.hfId ? <a href={`https://huggingface.co/${m.hfId}`} target="_blank" rel="noreferrer">{m.hfId}</a> : '–' },
          ]} />
          <ModelDossier dossier={data?.dossier} />
          <SimilarModels name={name} onOpen={onOpen} />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('Expand a benchmark for its full published ranking and your evaluations on it.')}</Typography.Text>
          {[...bySource.entries()].map(([src, rows]) => {
            const benches = spec.get(src)?.benchmarks || {};
            rows.sort((a, b) => (benches[a.benchmark]?.order ?? 0) - (benches[b.benchmark]?.order ?? 0));
            return (
              <Card key={src} size="small" title={srcTitle?.get(src) || src}
                extra={spec.get(src)?.url && <a href={spec.get(src).url} target="_blank" rel="noreferrer"><LinkOutlined /> {t('source')}</a>}>
                <Table size="small" rowKey="benchmark" pagination={false} dataSource={rows}
                  expandable={{ expandedRowRender: (r) => <BenchmarkField source={src} benchmark={r.benchmark} model={name} /> }} columns={[
                  { title: t('Benchmark'), render: (_, r) => benches[r.benchmark]?.label || r.benchmark },
                  { title: t('Setting'), render: (_, r) => <Typography.Text type="secondary">{benches[r.benchmark]?.setting || '–'}</Typography.Text> },
                  { title: t('Score'), align: 'right', render: (_, r) => <Typography.Text strong>{fmt(r.value)}</Typography.Text> },
                  { title: <Tooltip title={t('rank among all models this source publishes the benchmark for')}>{t('Rank')}</Tooltip>, align: 'right', width: 90,
                    render: (_, r) => (r.rank ? <span><b>{r.rank}</b><Typography.Text type="secondary"> / {r.of}</Typography.Text></span> : '–') },
                ]} />
              </Card>);
          })}
        </Space>
      )}
    </Drawer>
  );
}
