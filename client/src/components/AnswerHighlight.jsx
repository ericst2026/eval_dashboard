import { Space, Typography } from 'antd';
import { CodeBlock } from './common.jsx';
import { useI18n } from '../i18n.jsx';

/**
 * Where the answer is: marks in the model output the answer the scorer extracted and every place the
 * reference answer appears, and in the expected text the final answer (after "####", inside \boxed{...},
 * or the whole text when it is short). So one sees at a glance whether the model wrote the right answer,
 * whether the extraction picked it, and what it picked instead.
 */
export const MARK = {
  gold: { bg: 'rgba(56, 158, 13, 0.28)', label: 'reference answer' },
  extracted: { bg: 'rgba(22, 119, 255, 0.25)', label: 'extracted answer' },
  both: { bg: 'rgba(56, 158, 13, 0.45)', label: 'extracted = reference' },
};

const asText = (v) => (v === null || v === undefined ? '' : typeof v === 'string' ? v : Array.isArray(v) && v.every((x) => typeof x === 'string')
  ? (v.length === 1 ? v[0] : v.join('\n\n―――\n\n')) : JSON.stringify(v, null, 1));

/** The final answer inside a reference text (gsm8k "#### 18", MATH "\boxed{3}", short answers as they are). */
export function goldAnswers(gold) {
  const list = Array.isArray(gold) ? gold : [gold];
  const out = [];
  for (const g of list) {
    if (g === null || g === undefined) continue;
    const s = String(g);
    const hash = s.match(/####\s*([^\n]+)\s*$/);
    if (hash) { out.push(hash[1].trim()); continue; }
    const boxed = [...s.matchAll(/\\boxed\{((?:[^{}]|\{[^{}]*\})*)\}/g)].map((m) => m[1]);
    if (boxed.length) { out.push(...boxed); continue; }
    if (s.trim().length && s.trim().length <= 80) out.push(s.trim());
  }
  return [...new Set(out.filter(Boolean))];
}

const extractedAnswers = (x) => [...new Set((Array.isArray(x) ? x.flat() : [x]).filter((v) => v !== null && v !== undefined && String(v).trim() && String(v) !== '[invalid]').map((v) => String(v).trim()))];
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A pattern for a needle: numbers also match with thousands separators / a trailing .0 */
function pattern(needle) {
  const num = needle.replace(/[,$\s]/g, '');
  if (/^-?\d+(\.\d+)?$/.test(num)) {
    const [int, frac] = num.split('.');
    const grouped = int.replace(/^(-?)(\d+)$/, (_, sg, d) => `${escape(sg)}${d.replace(/\B(?=(\d{3})+(?!\d))/g, ',?')}`);
    return new RegExp(`(?<![\\d.])${grouped}${frac ? `\\.${frac}` : '(?:\\.0+)?'}(?![\\d])`, 'g');
  }
  return new RegExp(escape(needle), 'g');
}

function ranges(text, needles, kind) {
  const out = [];
  for (const n of needles) {
    if (!n || n.length > 400) continue;
    const re = pattern(n);
    let m;
    while ((m = re.exec(text))) {
      out.push({ start: m.index, end: m.index + m[0].length, kind });
      if (m[0].length === 0) re.lastIndex += 1;
    }
  }
  return out;
}

/** Text with marked ranges (later kinds do not overwrite earlier ones; overlapping gold + extracted = both). */
export function Marked({ text, marks }) {
  const { t } = useI18n();
  if (!marks.length) return text;
  const sorted = [...marks].sort((a, b) => a.start - b.start || b.end - a.end);
  const merged = [];
  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (last && r.start < last.end) {
      if (r.kind !== last.kind) last.kind = 'both';
      last.end = Math.max(last.end, r.end);
    } else merged.push({ ...r });
  }
  const parts = [];
  let pos = 0;
  merged.forEach((r, i) => {
    if (r.start > pos) parts.push(text.slice(pos, r.start));
    parts.push(<mark key={i} title={t(MARK[r.kind].label)} style={{ background: MARK[r.kind].bg, color: 'inherit', padding: '0 1px', borderRadius: 3 }}>{text.slice(r.start, r.end)}</mark>);
    pos = r.end;
  });
  if (pos < text.length) parts.push(text.slice(pos));
  return parts;
}

/** The model output with the extracted answer and the reference answer marked. */
export function MarkedOutput({ outputs, gold, extracted, maxHeight = 160 }) {
  const text = asText(outputs);
  const ext = extractedAnswers(extracted);
  // the extraction takes ONE place: mark its last occurrence (where answers usually are), the reference everywhere
  const lastExt = ext.map((e) => ranges(text, [e], 'extracted').pop()).filter(Boolean);
  const marks = [...ranges(text, goldAnswers(gold), 'gold'), ...lastExt];
  return <CodeBlock maxHeight={maxHeight}><Marked text={text} marks={marks} /></CodeBlock>;
}

/** The reference with its final answer marked. */
export function MarkedGold({ gold, maxHeight = 90 }) {
  const text = asText(gold);
  const answers = goldAnswers(gold).filter((a) => a !== text.trim());
  return <CodeBlock maxHeight={maxHeight}><Marked text={text} marks={ranges(text, answers, 'gold')} /></CodeBlock>;
}

/** The colours. */
export function MarkLegend() {
  const { t } = useI18n();
  return (
    <Space size={12} wrap>
      {Object.entries(MARK).map(([k, m]) => <Space key={k} size={4}><span style={{ display: 'inline-block', width: 12, height: 12, borderRadius: 3, background: m.bg }} />
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t(m.label)}</Typography.Text></Space>)}
    </Space>
  );
}
