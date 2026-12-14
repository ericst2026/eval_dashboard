import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, Space, Switch, Typography } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { api } from '../../api.js';
import { useSocketEvent } from '../../socket.js';
import { useI18n } from '../../i18n.jsx';

const MAX_LINES = 5000;

function cls(line) {
  if (line.startsWith('[dashboard]')) return 'dash';
  if (line.includes('EVALKIT_PROGRESS')) return 'progress';
  if (/^(ERROR|error:|Traceback|\s+File ")|Error\b/.test(line)) return 'error';
  if (/^WARNING/.test(line)) return 'warn';
  return '';
}

export default function LogTab({ id, running }) {
  const { t } = useI18n();
  const [lines, setLines] = useState([]);
  const [follow, setFollow] = useState(true);
  const [q, setQ] = useState('');
  const [hideProgress, setHideProgress] = useState(false);
  const box = useRef(null);

  const load = () => api.get(`/evaluations/${id}/log`, { tail: 3000 }).then((r) => setLines(r.lines)).catch(() => {});
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useSocketEvent('evaluation:log', (m) => {
    if (String(m.id) !== String(id)) return;
    setLines((l) => {
      const next = l.concat(m.lines);
      return next.length > MAX_LINES ? next.slice(-MAX_LINES) : next;
    });
  });
  useEffect(() => {
    if (follow && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines, follow]);

  const shown = useMemo(() => lines.filter((l) => (!q || l.toLowerCase().includes(q.toLowerCase())) && (!hideProgress || !l.includes('EVALKIT_PROGRESS'))), [lines, q, hideProgress]);
  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      <Space wrap>
        <Input.Search placeholder={t('filter lines')} allowClear onChange={(e) => setQ(e.target.value)} style={{ width: 260 }} />
        <Space><Switch size="small" checked={follow} onChange={setFollow} /><Typography.Text>{t('follow')}</Typography.Text></Space>
        <Space><Switch size="small" checked={hideProgress} onChange={setHideProgress} /><Typography.Text>{t('hide progress events')}</Typography.Text></Space>
        <Button size="small" icon={<ReloadOutlined />} onClick={load}>{t('Reload')}</Button>
        <Typography.Text type="secondary">{t('{n} lines', { n: shown.length })}{running ? ` · ${t('live')}` : ''}</Typography.Text>
      </Space>
      <div ref={box} className="log-view" style={{ height: 'calc(100vh - 330px)', minHeight: 320 }}>
        {shown.length ? shown.map((l, i) => <div key={i} className={cls(l)}>{l}</div>) : <span style={{ opacity: 0.6 }}>{t('no output yet')}</span>}
      </div>
    </Space>
  );
}
