import { useEffect, useMemo, useState } from 'react';
import { Card, Col, Empty, Radio, Row, Select, Space, Table, Typography } from 'antd';
import { Chart, FitTable, useApi } from '../../components/common.jsx';
import { chartHeight, ciBars } from '../../components/charts.js';
import { categoryAxis, useTokens, valueAxis } from '../../theme.js';
import { fmtInt } from '../../format.js';
import { useI18n } from '../../i18n.jsx';

function Distribution({ ev, task }) {
  const { t } = useI18n();
  const tokens = useTokens();
  const [field, setField] = useState('outputTokens');
  const { data } = useApi('/analysis/distribution', { evaluation: ev._id, task, field });
  const bins = data?.bins || [];
  const label = (b) => (field === 'latencyS' ? `${b.from.toFixed(1)}–${b.to.toFixed(1)} s` : `${Math.round(b.from)}–${Math.round(b.to)}`);
  const option = {
    grid: { left: 40, right: 12, top: 32, bottom: 48 },
    legend: { data: [t('correct'), t('wrong'), t('not scored')] },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    xAxis: categoryAxis(tokens, bins.map(label), { axisLabel: { color: tokens.textSecondary, fontSize: 10, rotate: 30 } }),
    yAxis: valueAxis(tokens, { name: t('documents'), minInterval: 1 }),
    series: [
      { name: t('correct'), type: 'bar', stack: 's', data: bins.map((b) => b.correct), itemStyle: { color: tokens.status.good, borderColor: tokens.surface, borderWidth: 1 } },
      { name: t('wrong'), type: 'bar', stack: 's', data: bins.map((b) => b.wrong), itemStyle: { color: tokens.status.critical, borderColor: tokens.surface, borderWidth: 1 } },
      { name: t('not scored'), type: 'bar', stack: 's', data: bins.map((b) => b.unscored), itemStyle: { color: tokens.muted, borderColor: tokens.surface, borderWidth: 1, borderRadius: [4, 4, 0, 0] } },
    ],
  };
  return (
    <Card size="small" title={t('Distribution by outcome')} extra={<Radio.Group size="small" optionType="button" value={field} onChange={(e) => setField(e.target.value)}
      options={[{ value: 'outputTokens', label: t('output tokens') }, { value: 'promptTokens', label: t('prompt tokens') }, { value: 'latencyS', label: t('latency') }]} />}>
      {bins.length ? <Chart option={option} height={300} /> : <Empty description={t('no values for this field (token counts need a local tokenizer)')} image={Empty.PRESENTED_IMAGE_SIMPLE} />}
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('Long answers that are wrong often mean rambling or unfinished reasoning; check them in Samples.')}</Typography.Text>
    </Card>
  );
}

export default function BreakdownTab({ ev, tasks }) {
  const { t } = useI18n();
  const tokens = useTokens();
  const [task, setTask] = useState(tasks[0]?.task);
  const [field, setField] = useState(null);
  useEffect(() => { if (!task && tasks[0]) setTask(tasks[0].task); }, [tasks, task]);
  const fields = useApi(task ? '/analysis/breakdown/fields' : null, { evaluation: ev._id, task });
  useEffect(() => {
    const list = fields.data || [];
    if (!list.length) { setField(null); return; }
    if (!list.some((f) => f.field === field)) setField((list.find((f) => /categor|subject|type|level|src|source/i.test(f.field)) || list[0]).field);
  }, [fields.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useApi(task && field ? '/analysis/breakdown' : null, { evaluation: ev._id, task, field });
  const items = useMemo(() => (groups.data || []).map((g) => ({ label: g.value, value: g.mean, low: g.ci95_low, high: g.ci95_high, n: g.n })), [groups.data]);

  if (!tasks.length) return <Empty description={t('No per-sample records stored (yet)')} />;
  return (
    <Space direction="vertical" style={{ width: '100%' }} size={16}>
      <Space wrap>
        <Select showSearch style={{ width: 320 }} value={task} onChange={(v) => { setTask(v); setField(null); }} options={tasks.map((t) => ({ value: t.task }))} />
        <Select style={{ width: 220 }} value={field} onChange={setField} placeholder={t('no category fields')} disabled={!fields.data?.length}
          options={(fields.data || []).map((f) => ({ value: f.field, label: `${f.field} (${t('{n} values', { n: f.distinct })})` }))} />
      </Space>
      <Row gutter={16}>
        <Col xs={24} xl={14}>
          <Card size="small" title={field ? t('Score by {field} (lowest first, Wilson 95% interval)', { field }) : t('Score by category')}>
            {items.length ? <Chart height={chartHeight(items.length, 22)} option={ciBars({ items, tokens, name: t('score (%)') })} />
              : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t("This task's documents are not tagged by category (such as subject, difficulty or domain), so there is no score by category. The distribution below still applies.")} />}
          </Card>
        </Col>
        <Col xs={24} xl={10}>
          <Card size="small" title={t('Table')}>
            <FitTable rowHeight={40} size="small" rowKey="value" dataSource={groups.data || []} pagination={{ hideOnSinglePage: true }} columns={[
              { title: field || t('value'), dataIndex: 'value' },
              { title: 'n', dataIndex: 'n', align: 'right', render: fmtInt },
              { title: t('Score'), dataIndex: 'mean', align: 'right', render: (v) => <b className="tabular">{(v * 100).toFixed(1)}</b>, sorter: (a, b) => a.mean - b.mean },
              { title: t('Avg latency'), dataIndex: 'latency', align: 'right', render: (v) => (v != null ? `${v.toFixed(2)} s` : '–') },
              { title: t('Avg output tok.'), dataIndex: 'outputTokens', align: 'right', render: (v) => (v != null ? Math.round(v) : '–') },
            ]} />
          </Card>
        </Col>
      </Row>
      {task && <Distribution ev={ev} task={task} />}
    </Space>
  );
}
