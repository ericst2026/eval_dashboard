import { useEffect, useState } from 'react';
import { Button, Card, Col, Empty, Input, List, Modal, Row, Select, Space, Switch, Tag, Typography } from 'antd';
import { CheckCircleFilled, CloseCircleFilled, FileSearchOutlined, MinusCircleOutlined } from '@ant-design/icons';
import { api } from '../../api.js';
import { CodeBlock, useApi } from '../../components/common.jsx';
import { MarkLegend, MarkedGold, MarkedOutput, MARK } from '../../components/AnswerHighlight.jsx';
import { isNum } from '../../format.js';
import { useTokens } from '../../theme.js';
import { useI18n } from '../../i18n.jsx';

const show = (v) => (v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v, null, 1));

function Outcome({ score }) {
  const { t } = useI18n();
  const tokens = useTokens();
  if (!isNum(score)) return <Tag icon={<MinusCircleOutlined />}>{t('not scored')}</Tag>;
  if (score >= 1) return <Tag icon={<CheckCircleFilled style={{ color: tokens.status.good }} />}>{t('correct')}</Tag>;
  if (score <= 0) return <Tag icon={<CloseCircleFilled style={{ color: tokens.status.critical }} />}>{t('wrong')}</Tag>;
  return <Tag>{t('score {n}', { n: score.toFixed(2) })}</Tag>;
}

/** Multiple choice: the reference option and the one the model picked (highest log-likelihood) marked. */
function OptionList({ options, gold }) {
  const { t } = useI18n();
  const best = options.reduce((bi, o, i) => (isNum(o.loglikelihood) && (bi < 0 || o.loglikelihood > options[bi].loglikelihood) ? i : bi), -1);
  const goldIdx = new Set((Array.isArray(gold) ? gold : [gold]).filter((g) => Number.isInteger(g)));
  const goldText = new Set((Array.isArray(gold) ? gold : [gold]).filter((g) => typeof g === 'string').map((g) => g.trim()));
  return (
    <CodeBlock maxHeight={160}>{options.map((o, i) => {
      const isGold = goldIdx.has(i) || goldText.has(String(o.text || '').trim());
      const kind = isGold && i === best ? 'both' : isGold ? 'gold' : i === best ? 'extracted' : null;
      const line = `${i}. ${o.loglikelihood?.toFixed?.(3)}${o.is_greedy ? ' (greedy)' : ''}  ${o.text}`;
      return <div key={i}>{kind ? <mark title={t(kind === 'extracted' ? 'the model\'s choice' : MARK[kind].label)}
        style={{ background: MARK[kind].bg, color: 'inherit', borderRadius: 3 }}>{line}</mark> : line}</div>;
    })}</CodeBlock>
  );
}

export default function SamplesTab({ ev, tasks, initialTask }) {
  const { t } = useI18n();
  const [task, setTask] = useState(initialTask || tasks[0]?.task);
  const [outcome, setOutcome] = useState('');
  const [q, setQ] = useState('');
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [meta, setMeta] = useState(null);
  const [page, setPage] = useState(1);
  const [full, setFull] = useState(null);
  useEffect(() => { if (!task && tasks[0]) setTask(tasks[0].task); }, [tasks, task]);
  useEffect(() => setPage(1), [task, outcome, q, errorsOnly, meta]);
  const fields = useApi(task ? '/analysis/breakdown/fields' : null, { evaluation: ev._id, task });
  const { data, loading } = useApi(task ? `/evaluations/${ev._id}/samples` : null, {
    task, outcome, q, errors: errorsOnly ? 'true' : undefined, page, pageSize: 10,
    meta: meta?.field, metaValue: meta?.value,
  });
  const metaValues = useApi(meta?.field ? '/analysis/breakdown' : null, { evaluation: ev._id, task, field: meta?.field });

  if (!tasks.length) return <Empty description={t('No per-sample records stored (yet)')} />;
  const openFull = async (s) => {
    try { setFull(await api.get(`/evaluations/${ev._id}/samples/${encodeURIComponent(s.task)}/${s.docId}/full`)); } catch (err) { setFull({ error: err.message }); }
  };
  return (
    <Space direction="vertical" style={{ width: '100%' }} size={12}>
      <Space wrap>
        <Select showSearch style={{ width: 320 }} value={task} onChange={setTask}
          options={tasks.map((t) => ({ value: t.task, label: `${t.task}${t.stats?.n_samples ? ` (${t.stats.n_samples})` : ''}` }))} />
        <Select style={{ width: 150 }} value={outcome} onChange={setOutcome} options={[
          { value: '', label: t('all outcomes') }, { value: 'wrong', label: t('wrong') }, { value: 'correct', label: t('correct') },
          { value: 'partial', label: t('partial credit') }, { value: 'unscored', label: t('not scored') }]} />
        <Input.Search placeholder={t('search prompt, answer, output')} allowClear onSearch={setQ} style={{ width: 260 }} />
        {fields.data?.length > 0 && <Select allowClear placeholder={t('category field')} style={{ width: 170 }} value={meta?.field}
          onChange={(f) => setMeta(f ? { field: f, value: undefined } : null)} options={fields.data.map((f) => ({ value: f.field, label: `${f.field} (${f.distinct})` }))} />}
        {meta?.field && <Select allowClear showSearch placeholder={t('value')} style={{ width: 200 }} value={meta.value}
          onChange={(v) => setMeta({ ...meta, value: v })} options={(metaValues.data || []).map((m) => ({ value: m.value, label: `${m.value} (${m.n})` }))} />}
        <Space><Switch size="small" checked={errorsOnly} onChange={setErrorsOnly} /><Typography.Text>{t('request errors only')}</Typography.Text></Space>
      </Space>
      <MarkLegend />
      <List loading={loading} dataSource={data?.items || []} pagination={{ current: page, pageSize: 10, total: data?.total, onChange: setPage, showTotal: (total) => t('{n} documents', { n: total }), showSizeChanger: false }}
        renderItem={(s) => (
          <Card size="small" style={{ marginBottom: 12 }} title={<Space wrap><span>{t('doc {id}', { id: s.docId })}</span><Outcome score={s.score} />
            {s.latencyS != null && <Tag>{s.latencyS.toFixed(2)} s</Tag>}{s.outputTokens != null && <Tag>{t('{n} output tokens', { n: s.outputTokens })}</Tag>}
            {s.thinkingFinished === false && <Tag color="warning">{t('thinking not finished')}</Tag>}{s.requestErrors?.length > 0 && <Tag color="error">{t('{n} request error(s)', { n: s.requestErrors.length })}</Tag>}</Space>}
            extra={<Button size="small" type="link" icon={<FileSearchOutlined />} onClick={() => openFull(s)}>{t('full record')}</Button>}>
            <Row gutter={12}>
              <Col xs={24} lg={12}><Typography.Text type="secondary">{s.truncated ? t('Prompt (cut)') : t('Prompt')}</Typography.Text><CodeBlock maxHeight={220}>{s.prompt}</CodeBlock></Col>
              <Col xs={24} lg={12}>
                <Typography.Text type="secondary">{t('Expected')}</Typography.Text><MarkedGold gold={s.gold} />
                {s.options ? (<>
                  <Typography.Text type="secondary">{t('Options (log-likelihood): the model picks the most likely one')}</Typography.Text>
                  <OptionList options={s.options} gold={s.gold} />
                </>) : (<>
                  <Typography.Text type="secondary">{t('Model output')}</Typography.Text>
                  <MarkedOutput outputs={s.outputs} gold={s.gold} extracted={s.extracted} />
                </>)}
                {s.extracted != null && <><Typography.Text type="secondary">{t('Extracted answer')}</Typography.Text><CodeBlock maxHeight={60}>{show(s.extracted)}</CodeBlock></>}
                <Space size={[4, 4]} wrap style={{ marginTop: 6 }}>
                  {Object.entries(s.metrics || {}).flatMap(([f, ms]) => Object.entries(ms).map(([m, v]) => <Tag key={`${f}${m}`}>{f}/{m}: {typeof v === 'number' ? +v.toFixed(3) : String(v)}</Tag>))}
                  {Object.entries(s.docMeta || {}).slice(0, 8).map(([k, v]) => <Tag key={k} color="default">{k}: {String(v).slice(0, 40)}</Tag>)}
                </Space>
              </Col>
            </Row>
          </Card>
        )} />
      <Modal open={Boolean(full)} onCancel={() => setFull(null)} footer={null} width={1000} title={t('Full record (samples.jsonl)')}>
        <CodeBlock maxHeight={640}>{full ? JSON.stringify(full, null, 2) : ''}</CodeBlock>
      </Modal>
    </Space>
  );
}
