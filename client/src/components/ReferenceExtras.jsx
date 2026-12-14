import { Link } from 'react-router-dom';
import { Alert, Card, Empty, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { useApi } from './common.jsx';
import { cpLabel, fmtDate, isNum } from '../format.js';
import { useI18n } from '../i18n.jsx';

const fmt = (v, d = 1) => (isNum(v) ? v.toFixed(d) : '–');
const sizeLabel = (m) => (isNum(m?.sizeB) ? `${m.sizeB >= 10 ? Math.round(m.sizeB) : m.sizeB}B${isNum(m.activeB) ? `-A${m.activeB}B` : ''}` : '?');

/**
 * Reference models similar to one model (size, family, kind), with a head-to-head on the published
 * benchmarks both have. Click a model to open it. Data: GET /api/references/models/:name/similar.
 */
export function SimilarModels({ name, onOpen }) {
  const { t } = useI18n();
  const { data, loading } = useApi(name ? `/references/models/${encodeURIComponent(name)}/similar` : null);
  const rows = data?.models || [];
  return (
    <Card size="small" title={t('Similar models')}
      extra={<Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('closest in size, same family and kind first')}</Typography.Text>}>
      <Table size="small" rowKey="name" loading={loading} dataSource={rows} pagination={false}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('No similar models')} /> }}
        onRow={(m) => ({ onClick: () => onOpen?.(m.name), style: { cursor: 'pointer' } })}
        columns={[
          { title: t('Model'), render: (_, m) => <Space direction="vertical" size={0}><a>{m.name}</a>
            <Typography.Text type="secondary" style={{ fontSize: 11 }}>{m.family}</Typography.Text></Space> },
          { title: t('Size'), width: 80, align: 'right', render: (_, m) => sizeLabel(m) },
          { title: t('Kind'), width: 80, responsive: ['md'], dataIndex: 'kind' },
          { title: <Tooltip title={t('published benchmarks both models have (same source)')}>{t('Shared')}</Tooltip>, dataIndex: 'shared', width: 70, align: 'right' },
          { title: <Tooltip title={t('mean of (their score − this model\'s score) over the shared benchmarks')}>{t('Δ vs this')}</Tooltip>, width: 90, align: 'right',
            render: (_, m) => (isNum(m.meanDiff)
              ? <Typography.Text type={m.meanDiff > 0 ? 'danger' : m.meanDiff < 0 ? 'success' : 'secondary'}>{m.meanDiff >= 0 ? '+' : ''}{fmt(m.meanDiff)}</Typography.Text> : '–') },
          { title: <Tooltip title={t('on how many shared benchmarks the other model scores higher')}>{t('Higher on')}</Tooltip>, width: 90, align: 'right',
            render: (_, m) => (m.shared ? `${m.higher} / ${m.shared}` : '–') },
        ]} />
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('Δ: red = the other model scores higher on average, green = lower.')}</Typography.Text>
    </Card>
  );
}

/**
 * One published benchmark (expanded row in the model drawer): the source's full ranking with this
 * model highlighted, and your evaluations scored on it with the rank they would take.
 * Data: GET /api/references/field?source=&benchmark=.
 */
export function BenchmarkField({ source, benchmark, model }) {
  const { t } = useI18n();
  const { data, loading } = useApi('/references/field', { source, benchmark });
  if (loading && !data) return <Card size="small" loading />;
  if (!data) return null;
  const idx = data.ranking.findIndex((r) => r.model === model);
  const page = idx >= 0 ? Math.floor(idx / 10) + 1 : 1;
  return (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      <div>
        <Typography.Text strong>{t('Your evaluations on {benchmark}', { benchmark: data.label })}</Typography.Text>
        {!data.mapped ? (
          <Alert type="info" showIcon style={{ marginTop: 6 }} message={t('Not comparable with your results: no evalkit task is mapped to this published benchmark.')} />
        ) : data.evaluations.length ? (
          <Table size="small" rowKey="_id" pagination={data.evaluations.length > 8 ? { pageSize: 8, size: 'small' } : false} dataSource={data.evaluations} style={{ marginTop: 6 }}
            columns={[
              { title: t('Evaluation'), render: (_, e) => <Space direction="vertical" size={0}>
                <Link to={`/evaluations/${e._id}?tab=results`}>{e.name}</Link>
                <Typography.Text type="secondary" style={{ fontSize: 11 }}>{e.modelName} · {e.suiteName}{cpLabel(e) ? ` · ${cpLabel(e)}` : ''} · {fmtDate(e.finishedAt)}</Typography.Text></Space> },
              { title: t('Score'), width: 110, align: 'right', render: (_, e) => <Tooltip title={isNum(e.ci95_low) ? `95%: ${fmt(e.ci95_low)} – ${fmt(e.ci95_high)}` : null}>
                <b className="tabular">{fmt(e.value)}</b></Tooltip> },
              { title: <Tooltip title={t('the rank this evaluation would take among the published models')}>{t('Would rank')}</Tooltip>, width: 110, align: 'right',
                render: (_, e) => <span><b>{e.rank}</b><Typography.Text type="secondary"> / {e.of}</Typography.Text></span> },
            ]} />
        ) : (
          <Typography.Paragraph type="secondary" style={{ marginTop: 6, marginBottom: 0 }}>
            {t('None of your completed evaluations has it. Your evaluation needs: {needs}', { needs: data.needs.join(' or ') })}
          </Typography.Paragraph>
        )}
      </div>
      <div>
        <Typography.Text strong>{t('Published ranking ({n} models)', { n: data.ranking.length })}</Typography.Text>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}> · {data.source.title}{data.setting ? ` · ${data.setting}` : ''}</Typography.Text>
        <Table size="small" rowKey="model" dataSource={data.ranking} style={{ marginTop: 6 }}
          pagination={{ defaultCurrent: page, pageSize: 10, size: 'small', showSizeChanger: false, hideOnSinglePage: true }}
          rowClassName={(r) => (r.model === model ? 'ant-table-row-selected' : '')}
          columns={[
            { title: '#', dataIndex: 'rank', width: 56 },
            { title: t('Model'), render: (_, r) => (r.model === model ? <b>{r.model}</b> : r.model) },
            { title: t('Family'), dataIndex: 'family', responsive: ['md'] },
            { title: t('Size'), width: 80, align: 'right', render: (_, r) => sizeLabel(r) },
            { title: t('Kind'), dataIndex: 'kind', width: 80, responsive: ['lg'], render: (k) => (k ? <Tag style={{ marginInlineEnd: 0 }}>{k}</Tag> : '') },
            { title: t('Score'), dataIndex: 'value', width: 80, align: 'right', render: (v) => <b className="tabular">{fmt(v)}</b> },
          ]} />
      </div>
    </Space>
  );
}
