import { Alert, Button, Card, Checkbox, Col, InputNumber, Row, Space, Switch, Table, Tag, Tooltip, Typography } from 'antd';
import { SyncOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useAction, useApi } from './common.jsx';
import { fmtDate, fromNow } from '../format.js';
import { useSocketEvent } from '../socket.js';
import { tk, useI18n } from '../i18n.jsx';

const SOURCE_LABEL = {
  cards: tk('Model-card tables (references/*.yaml)'),
  project: tk('eval_project tables (configs/references)'),
  evalplus: tk('EvalPlus leaderboard (online)'),
  leaderboard_v2: tk('Open LLM Leaderboard v2 (online)'),
  leaderboard_v1: tk('Open LLM Leaderboard v1 (online, slow)'),
};

/**
 * Reference -> Sources: automatic updates of published scores (server: services/referenceUpdates.js).
 * Schedule, folder watch, a manual "Update now" and the change log (new models, changed scores).
 */
export default function ReferenceUpdates({ onUpdated }) {
  const { t } = useI18n();
  const { isAdmin } = useAuth();
  const act = useAction();
  const { data, reload } = useApi('/references/updates');
  useSocketEvent('references:import', (s) => { if (!s.running) { reload(); onUpdated?.(); } });
  const s = data?.settings;
  const save = async (patch) => { await act(() => api.put('/references/updates', patch), t('saved')); reload(); };
  const runNow = async () => {
    const r = await act(() => api.post('/references/updates/run', {}),
      (x) => (x.newModels?.length ? t('{n} new model(s): {list}', { n: x.newModels.length, list: x.newModels.slice(0, 5).join(', ') }) : t('updated; no new models')));
    reload(); onUpdated?.();
    return r;
  };
  if (!s) return null;
  const log = data.log || [];
  return (
    <Card size="small" title={<Space><SyncOutlined />{t('Automatic updates')}</Space>}
      extra={isAdmin && <Button size="small" type="primary" icon={<SyncOutlined />} loading={data.state?.running} onClick={runNow}>{t('Update now')}</Button>}>
      <Row gutter={[16, 12]}>
        <Col xs={24} xl={10}>
          <Space direction="vertical" style={{ width: '100%' }}>
            <Space wrap>
              <Switch checked={s.enabled} disabled={!isAdmin} onChange={(v) => save({ enabled: v })} />
              <Typography.Text>{t('Import again every')}</Typography.Text>
              <InputNumber size="small" min={1} max={720} value={s.everyHours} disabled={!isAdmin} style={{ width: 80 }}
                onChange={(v) => v && v !== s.everyHours && save({ everyHours: v })} />
              <Typography.Text>{t('hours')}</Typography.Text>
            </Space>
            <Checkbox.Group value={s.sources} disabled={!isAdmin} onChange={(v) => save({ sources: v })}
              options={(data.sources || []).map((k) => ({ value: k, label: t(SOURCE_LABEL[k] || k) }))} style={{ display: 'grid', gap: 4 }} />
            <Space><Switch size="small" checked={s.watchFolder} disabled={!isAdmin} onChange={(v) => save({ watchFolder: v })} />
              <Tooltip title={t('A table added to or changed in eval_dashboard/references/ is imported within seconds.')}>
                <Typography.Text>{t('Watch the references/ folder')}</Typography.Text></Tooltip></Space>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {s.enabled && data.state?.nextRunAt ? t('Next update {when}.', { when: fromNow(data.state.nextRunAt) }) : t('Scheduled updates are off.')}{' '}
              {data.newestCard?.mtime && t('Newest model-card table: {file}, {when}.', { file: data.newestCard.file, when: fmtDate(data.newestCard.mtime) })}{' '}
              <a href="/docs/user-guide.html#reference-updates">{t('How to add a new model')}</a>
            </Typography.Text>
            <Alert type="info" showIcon style={{ fontSize: 12 }} message={t('Online sources need network access. Without it an update keeps the copy downloaded before and logs an error; model-card tables in references/ always work offline.')} />
          </Space>
        </Col>
        <Col xs={24} xl={14}>
          <Table size="small" rowKey={(r) => r.at} dataSource={log} pagination={{ pageSize: 6, hideOnSinglePage: true, size: 'small' }}
            locale={{ emptyText: t('No updates yet') }}
            expandable={{ rowExpandable: (r) => r.sources?.length > 0, expandedRowRender: (r) => (
              <Table size="small" rowKey="source" pagination={false} dataSource={r.sources} columns={[
                { title: t('Source'), dataIndex: 'source', render: (x) => <span className="mono" style={{ fontSize: 12 }}>{x}</span> },
                { title: t('Scores added'), dataIndex: 'added', align: 'right' },
                { title: t('changed'), dataIndex: 'changed', align: 'right' },
                { title: t('removed'), dataIndex: 'removed', align: 'right' },
                { title: t('New models in this source'), render: (_, x) => (x.newModels || []).slice(0, 12).join(', ') + ((x.newModels || []).length > 12 ? ' …' : '') },
              ]} />) }}
            columns={[
              { title: t('When'), dataIndex: 'at', width: 120, render: (d) => <Tooltip title={fmtDate(d)}>{fromNow(d)}</Tooltip> },
              { title: t('Trigger'), dataIndex: 'trigger', width: 90, render: (x, r) => <Tooltip title={r.by}><Tag>{t(x)}</Tag></Tooltip> },
              { title: t('Sources'), render: (_, r) => <Space size={[4, 4]} wrap>{(r.results || []).map((x) => (
                <Tooltip key={x.source} title={x.ok ? `${(x.ms / 1000).toFixed(1)} s` : x.error}><Tag color={x.ok ? 'green' : 'red'}>{x.source}</Tag></Tooltip>))}</Space> },
              { title: t('New models'), render: (_, r) => (r.newModels?.length
                ? <Tooltip title={r.newModels.join(', ')}><b>{r.newModels.length}</b> <Typography.Text type="secondary" style={{ fontSize: 12 }}>{r.newModels.slice(0, 3).join(', ')}{r.newModels.length > 3 ? ' …' : ''}</Typography.Text></Tooltip>
                : <Typography.Text type="secondary">0</Typography.Text>) },
              { title: t('Score changes'), align: 'right', render: (_, r) => (r.sources || []).reduce((n, x) => n + x.added + x.changed + x.removed, 0) },
            ]} />
        </Col>
      </Row>
    </Card>
  );
}
