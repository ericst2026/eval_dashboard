import { Link, useNavigate } from 'react-router-dom';
import { Button, Card, Col, Empty, List, Row, Space, Statistic, Typography } from 'antd';
import { ExperimentOutlined, ImportOutlined } from '@ant-design/icons';
import { Chart, EvalProgress, PageTitle, StatusTag, useApi } from '../components/common.jsx';
import ProgressOverview from '../components/ProgressOverview.jsx';
import { categoryAxis, useTokens, valueAxis } from '../theme.js';
import { fmtInt, fmtMetric, fromNow } from '../format.js';
import { useSocketEvent } from '../socket.js';
import { tk, useI18n } from '../i18n.jsx';
import { useAuth } from '../auth.jsx';

export default function Dashboard() {
  const { t } = useI18n();
  const { data, reload } = useApi('/analysis/overview');
  const tokens = useTokens();
  const navigate = useNavigate();
  useSocketEvent('evaluation:update', (e) => { if (e.status !== 'running' || !e.progress) reload(); });

  const c = data?.counts || {};
  const s = data?.byStatus || {};
  const days = data?.perDay || [];
  const dayOption = {
    grid: { left: 36, right: 12, top: 32, bottom: 28 },
    legend: { data: [t('Completed'), t('Error'), t('Other')] },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    xAxis: categoryAxis(tokens, days.map((d) => d._id.slice(5))),
    yAxis: valueAxis(tokens, { minInterval: 1 }),
    series: [
      { name: t('Completed'), type: 'bar', stack: 'n', data: days.map((d) => d.completed), itemStyle: { color: tokens.status.good, borderColor: tokens.surface, borderWidth: 1 }, barMaxWidth: 18 },
      { name: t('Error'), type: 'bar', stack: 'n', data: days.map((d) => d.error), itemStyle: { color: tokens.status.critical, borderColor: tokens.surface, borderWidth: 1 }, barMaxWidth: 18 },
      { name: t('Other'), type: 'bar', stack: 'n', data: days.map((d) => d.n - d.completed - d.error), itemStyle: { color: tokens.muted, borderRadius: [4, 4, 0, 0], borderColor: tokens.surface, borderWidth: 1 }, barMaxWidth: 18 },
    ],
  };

  return (
    <>
      <PageTitle title={t('Overview')} sub={t('Models, datasets and evaluations of eval_project')}
        extra={[
          <Button key="i" icon={<ImportOutlined />} onClick={() => navigate('/import')}>{t('Import jobs')}</Button>,
          <Button key="n" type="primary" icon={<ExperimentOutlined />} onClick={() => navigate('/evaluations/new')}>{t('New evaluation')}</Button>,
        ]} />
      <Row gutter={[16, 16]}>
        {[
          [tk('Models'), c.models, '/models'], [tk('Datasets in use'), c.datasets, '/datasets'], [tk('Dataset candidates'), c.benchmarks, '/datasets'],
          [tk('Test suites'), c.suites, '/suites'], [tk('Task results'), c.taskResults, '/evaluations'], [tk('Stored samples'), c.samples, '/evaluations'],
        ].map(([label, value, to]) => (
          <Col key={label} xs={12} md={8} xl={4}>
            <Card size="small" hoverable onClick={() => navigate(to)}><Statistic title={t(label)} value={value ?? '–'} formatter={(v) => fmtInt(Number(v))} /></Card>
          </Col>
        ))}
      </Row>
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={14}>
          <Card title={t('Running and queued')} size="small" extra={<Link to="/evaluations">{t('all evaluations')}</Link>}>
            {data?.running?.length ? (
              <List dataSource={data.running} renderItem={(e) => (
                <List.Item key={e._id} actions={[<StatusTag key="s" status={e.status} queued={e.queued} />]}>
                  <List.Item.Meta title={<Link to={`/evaluations/${e._id}`}>{e.name}</Link>}
                    description={<Space direction="vertical" size={2} style={{ width: '100%' }}>
                      <Typography.Text type="secondary">
                        {e.progress?.current ? <>{t('now:')} <b>{e.progress.current.task}</b> ({e.progress.current.index}/{e.progress.nTasks})</> : (e.progress?.phase || t('waiting'))}
                      </Typography.Text>
                      <EvalProgress progress={e.progress} status={e.status} size="small" />
                    </Space>} />
                </List.Item>
              )} />
            ) : <Empty description={t('Nothing running')} image={Empty.PRESENTED_IMAGE_SIMPLE} />}
          </Card>
          <Card title={t('Recent evaluations')} size="small" style={{ marginTop: 16 }}>
            <List dataSource={data?.recent || []} renderItem={(e) => (
              <List.Item key={e._id} actions={[<Typography.Text key="t" type="secondary">{fromNow(e.createdAt)}</Typography.Text>]}>
                <List.Item.Meta avatar={<StatusTag status={e.status} queued={e.queued} />}
                  title={<Link to={`/evaluations/${e._id}`}>{e.name}</Link>}
                  description={<Typography.Text type="secondary">{e.modelName} · {e.suiteName}
                    {e.summary?.meanScore != null && <> · {t('mean score')} <b className="tabular">{fmtMetric(e.summary.meanScore, 'acc', 1)}</b></>}</Typography.Text>} />
              </List.Item>
            )} />
          </Card>
          <div style={{ marginTop: 16 }}><ProgressOverview limit={8} compact /></div>
        </Col>
        <Col xs={24} lg={10}>
          <Card title={t('Evaluations by status')} size="small">
            <Row gutter={8}>
              {['pending', 'running', 'completed', 'error'].map((k) => (
                <Col span={6} key={k}><Statistic title={<StatusTag status={k} />} value={s[k] || 0} /></Col>
              ))}
            </Row>
          </Card>
          <Card title={t('Evaluations created, last 30 days')} size="small" style={{ marginTop: 16 }}>
            {days.length ? <Chart option={dayOption} height={240} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} />}
          </Card>
          <Card title={t('Where to start')} size="small" style={{ marginTop: 16 }}>
            <List size="small" dataSource={[
              [t('Leaderboard'), t('models × benchmarks, latest completed result per cell'), '/analysis/leaderboard'],
              [t('Compare'), t('two or more evaluations with significance tests'), '/analysis/compare'],
              [t('Trends & regressions'), t('one model over time, alerts on drops'), '/analysis/history'],
              [t('Reference models'), t('published scores of ~720 models to compare with'), '/reference/models'],
            ]} renderItem={([title, d, to]) => <List.Item><Link to={to}>{title}</Link><Typography.Text type="secondary">{d}</Typography.Text></List.Item>} />
          </Card>
        </Col>
      </Row>
    </>
  );
}
