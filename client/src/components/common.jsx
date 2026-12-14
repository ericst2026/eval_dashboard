import { useCallback, useEffect, useRef, useState } from 'react';
import { App as AntApp, Badge, Button, Input, Progress, Space, Table, Tag, Tooltip, Typography } from 'antd';
import {
  CheckCircleFilled, ClockCircleOutlined, CloseCircleFilled, GlobalOutlined, LeftOutlined, LoadingOutlined, LockOutlined, PauseCircleOutlined,
  RightOutlined,
} from '@ant-design/icons';
import ReactECharts from 'echarts-for-react';
import { api } from '../api.js';
import { baseOption, useThemeMode } from '../theme.js';
import { tk, useI18n } from '../i18n.jsx';

/** Load data from the API; returns {data, loading, error, reload, setData}. */
export function useApi(url, params, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const { lang } = useI18n(); // reload on a language switch: some server texts are localized
  const key = JSON.stringify([url, params, lang]);
  const alive = useRef(true);
  const load = useCallback(async () => {
    if (!url) { setState({ data: null, loading: false, error: null }); return; }
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await api.get(url, params);
      if (alive.current) setState({ data, loading: false, error: null });
    } catch (error) {
      if (alive.current) setState((s) => ({ ...s, loading: false, error }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ...deps]);
  useEffect(() => { alive.current = true; load(); return () => { alive.current = false; }; }, [load]);
  return { ...state, reload: load, setData: (d) => setState((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) };
}

/** Run an API action with a success / error message. */
export function useAction() {
  const { message } = AntApp.useApp();
  return useCallback(async (fn, success) => {
    try {
      const r = await fn();
      if (success) message.success(typeof success === 'function' ? success(r) : success);
      return r;
    } catch (err) {
      message.error(err.message, 6);
      throw err;
    }
  }, [message]);
}

const STATUS = {
  pending: { color: 'default', icon: <ClockCircleOutlined />, label: tk('Pending') },
  queued: { color: 'default', icon: <PauseCircleOutlined />, label: tk('Queued') },
  running: { color: 'processing', icon: <LoadingOutlined />, label: tk('In progress') },
  completed: { color: 'success', icon: <CheckCircleFilled />, label: tk('Completed') },
  error: { color: 'error', icon: <CloseCircleFilled />, label: tk('Error') },
};

export function StatusTag({ status, queued }) {
  const { t } = useI18n();
  const s = STATUS[status === 'pending' && queued ? 'queued' : status] || STATUS.pending;
  return <Tag color={s.color} icon={s.icon} style={{ marginInlineEnd: 0 }}>{t(s.label)}</Tag>;
}

/** Public / private tag with the owner ("you", a name, or "shared"). */
export function Visibility({ value, owner }) {
  const { t } = useI18n();
  const priv = value === 'private';
  return (
    <Space size={4} wrap>
      <Tooltip title={priv ? t('Private: only the owner can evaluate it and see the results') : t('Public: every user can see the results')}>
        <Tag icon={priv ? <LockOutlined /> : <GlobalOutlined />} color={priv ? 'purple' : 'default'} style={{ marginInlineEnd: 0 }}>
          {priv ? t('private') : t('public')}</Tag>
      </Tooltip>
      {owner && <Typography.Text type="secondary" style={{ fontSize: 12 }}>{owner}</Typography.Text>}
    </Space>
  );
}

const TASK_STATUS = {
  pending: { status: 'default', text: tk('pending') },
  running: { status: 'processing', text: tk('running') },
  done: { status: 'success', text: tk('done') },
  awaiting_sandbox: { status: 'warning', text: tk('awaiting sandbox') },
  failed: { status: 'error', text: tk('failed') },
};
export function TaskStatus({ status, skipped }) {
  const { t } = useI18n();
  const s = TASK_STATUS[status] || TASK_STATUS.pending;
  return <Badge status={s.status} text={skipped ? t('{status} (earlier attempt)', { status: t(s.text) }) : t(s.text)} />;
}

export function EvalProgress({ progress, status, size = 'default' }) {
  const { t } = useI18n();
  const p = progress || {};
  const n = p.nTasks || 0;
  const done = p.nDone || 0;
  const pct = n ? Math.round((done / n) * 100) : 0;
  const st = status === 'error' ? 'exception' : status === 'completed' ? 'success' : status === 'running' ? 'active' : 'normal';
  return (
    <Tooltip title={n ? (p.nFailed ? t('{done} of {n} datasets finished, {failed} failed', { done, n, failed: p.nFailed }) : t('{done} of {n} datasets finished', { done, n })) : t('not planned yet')}>
      <Progress percent={pct} status={st} size={size === 'small' ? 'small' : 'default'}
        format={() => (n ? `${done}/${n}` : '–')} style={{ width: size === 'small' ? 190 : '100%', minWidth: 120, marginBottom: 0 }} />
    </Tooltip>
  );
}

const RT_COLORS = { LL: 'blue', GEN: 'purple', PPL: 'cyan', EXEC: 'orange' };
export function RequestTypes({ types }) {
  return <Space size={2} wrap>{(types || []).map((t) => <Tag key={t} color={RT_COLORS[t]} style={{ marginInlineEnd: 0 }}>{t}</Tag>)}</Space>;
}

/** ECharts with the dashboard's chart chrome merged in. */
export function Chart({ option, height = 320, onEvents, style }) {
  const { tokens } = useThemeMode();
  const base = baseOption(tokens);
  const merged = { ...base, ...option, tooltip: { ...base.tooltip, ...(option.tooltip || {}) },
    legend: option.legend === false ? undefined : { ...base.legend, ...(option.legend || {}) } };
  return <ReactECharts option={merged} style={{ height, width: '100%', ...style }} notMerge lazyUpdate onEvents={onEvents} />;
}

/** Edit a JSON value in a text area (mappings such as gen_kwargs). */
export function JsonInput({ value, onChange, placeholder = '{}', rows = 3 }) {
  const [text, setText] = useState(() => (value === undefined || value === null ? '' : JSON.stringify(value, null, 1)));
  const [error, setError] = useState(null);
  const last = useRef(value);
  useEffect(() => {
    if (JSON.stringify(value) !== JSON.stringify(last.current)) {
      setText(value === undefined || value === null ? '' : JSON.stringify(value, null, 1));
      last.current = value;
    }
  }, [value]);
  return (
    <div>
      <Input.TextArea rows={rows} value={text} placeholder={placeholder} spellCheck={false}
        style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12 }}
        status={error ? 'error' : undefined}
        onChange={(e) => {
          setText(e.target.value);
          if (!e.target.value.trim()) { setError(null); last.current = undefined; onChange?.(undefined); return; }
          try {
            const v = JSON.parse(e.target.value);
            setError(null);
            last.current = v;
            onChange?.(v);
          } catch (err) {
            setError(err.message);
          }
        }} />
      {error && <Typography.Text type="danger" style={{ fontSize: 12 }}>{error}</Typography.Text>}
    </div>
  );
}

export function CodeBlock({ children, maxHeight = 420 }) {
  return (
    <pre style={{ margin: 0, padding: 12, maxHeight, overflow: 'auto', fontSize: 12, lineHeight: 1.5, whiteSpace: 'pre-wrap',
      wordBreak: 'break-word', background: 'var(--code-bg)', borderRadius: 8, fontFamily: 'ui-monospace, Consolas, monospace' }}>
      {children}
    </pre>
  );
}

export function PageTitle({ title, sub, extra }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, marginBottom: 16, flexWrap: 'wrap' }}>
      <div>
        <Typography.Title level={3} style={{ margin: 0 }}>{title}</Typography.Title>
        {sub && <Typography.Text type="secondary">{sub}</Typography.Text>}
      </div>
      {extra && <Space wrap>{extra}</Space>}
    </div>
  );
}

/**
 * Show only as many of a table's variable columns (benchmarks, models, evaluations) as fit the
 * container's width, with paging - instead of a horizontal scrollbar.
 * reserve: width of the always-shown columns; colWidth: width of one paged column.
 */
export function useColumnPager(total, { reserve = 400, colWidth = 110 } = {}) {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const perPage = Math.max(1, Math.floor(((width || 1100) - reserve) / colWidth));
  const pages = Math.max(1, Math.ceil(total / perPage));
  const p = Math.min(page, pages - 1);
  return { ref, start: p * perPage, end: Math.min(total, (p + 1) * perPage), page: p, pages, setPage, perPage, total };
}

/** "Benchmarks 1-8 of 23  < >" controls for useColumnPager. */
export function ColumnPager({ pager, noun }) {
  const { t } = useI18n();
  if (!pager || pager.pages <= 1) return null;
  const what = noun || t('Columns');
  return (
    <Space size={4}>
      <Typography.Text type="secondary" style={{ fontSize: 13 }}>{t('{what} {from}–{to} of {total}', { what, from: pager.start + 1, to: pager.end, total: pager.total })}</Typography.Text>
      <Button size="small" icon={<LeftOutlined />} disabled={pager.page === 0} onClick={() => pager.setPage(pager.page - 1)} aria-label={t('previous')} />
      <Button size="small" icon={<RightOutlined />} disabled={pager.page >= pager.pages - 1} onClick={() => pager.setPage(pager.page + 1)} aria-label={t('next')} />
    </Space>
  );
}

/**
 * Rows per page that make a table fit the window without vertical scrolling: measures the rendered
 * rows (average height) and the table's position, and recomputes on resize. Picking a page size in
 * the table's size changer switches to that fixed size.
 *
 *   const fit = useFitPageSize();          // {ref, pageSize, setPageSize, pageSizeOptions}
 *   <div ref={fit.ref}><Table pagination={{ pageSize: fit.pageSize, ... }} /></div>
 *
 * rowHeight: guess used before the first render; reserve: space kept below the table (pager, margins).
 */
export function useFitPageSize({ rowHeight = 48, reserve = 96, min = 5, max = 200 } = {}) {
  const ref = useRef(null);
  const [auto, setAuto] = useState(() => Math.max(min, Math.min(max, Math.floor((window.innerHeight - 320) / rowHeight))));
  const [manual, setManual] = useState(null);
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const rows = [...el.querySelectorAll('.ant-table-tbody > tr.ant-table-row, .ant-list-items > .ant-list-item')];
    const h = rows.length ? rows.reduce((s, r) => s + r.getBoundingClientRect().height, 0) / rows.length : rowHeight;
    const body = el.querySelector('.ant-table-tbody, .ant-list-items') || el;
    const top = body.getBoundingClientRect().top + window.scrollY; // where the first row starts on the page
    const n = Math.max(min, Math.min(max, Math.floor((window.innerHeight - Math.min(top, window.innerHeight * 0.6) - reserve) / Math.max(24, h))));
    setAuto((cur) => (Math.abs(cur - n) > 1 ? n : cur)); // ignore ±1 jitter from rows of different heights
  }, [rowHeight, reserve, min, max]);
  useEffect(() => {
    const t = setTimeout(measure, 300);
    window.addEventListener('resize', measure);
    return () => { clearTimeout(t); window.removeEventListener('resize', measure); };
  });
  const pageSize = manual || auto;
  const pageSizeOptions = [...new Set([auto, 10, 20, 50, 100].filter((x) => x >= min))].sort((a, b) => a - b);
  return { ref, pageSize, setPageSize: setManual, pageSizeOptions, auto };
}

/** antd `pagination` props for a client-side paged table that uses useFitPageSize. */
export function fitPagination(fit, extra = {}) {
  return {
    pageSize: fit.pageSize, pageSizeOptions: fit.pageSizeOptions, showSizeChanger: true, size: 'small',
    onShowSizeChange: (_c, s) => fit.setPageSize(s), ...extra,
  };
}

/** antd Table whose page size fits the window (useFitPageSize). Same props as Table. */
export function FitTable({ rowHeight, reserve, pagination, ...props }) {
  const fit = useFitPageSize({ rowHeight, reserve });
  if (pagination === false) return <Table {...props} pagination={false} />;
  return (
    <div ref={fit.ref}>
      <Table {...props} pagination={fitPagination(fit, { ...(pagination || {}), pageSize: fit.pageSize })} />
    </div>
  );
}
