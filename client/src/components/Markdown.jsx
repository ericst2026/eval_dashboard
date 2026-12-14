import { Fragment } from 'react';
import { Typography } from 'antd';

/**
 * Minimal Markdown renderer for LLM output (headings, paragraphs, bullet / numbered lists, tables,
 * **bold**, *italic* / _italic_, `code`, ``` blocks, --- rules). Builds React elements only - never injects HTML.
 */
function inline(text, key = 0) {
  const parts = [];
  // _italic_ only at word boundaries, so snake_case names stay as they are
  const re = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`|(?<![\w])_[^_]+_(?![\w]))/g;
  let last = 0; let m; let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('**')) parts.push(<strong key={`${key}-${i}`}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith('`')) parts.push(<code key={`${key}-${i}`}>{t.slice(1, -1)}</code>);
    else parts.push(<em key={`${key}-${i}`}>{t.slice(1, -1)}</em>);
    last = m.index + t.length; i += 1;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export default function Markdown({ text }) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line)) {
      const body = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i])) { body.push(lines[i]); i += 1; }
      i += 1;
      out.push(<pre key={out.length} className="md-pre">{body.join('\n')}</pre>);
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { out.push(<hr key={out.length} className="md-hr" />); i += 1; continue; }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      out.push(<Typography.Title key={out.length} level={Math.min(5, h[1].length + 2)} style={{ marginTop: 14, marginBottom: 6 }}>{inline(h[2])}</Typography.Title>);
      i += 1; continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
        i += 1;
      }
      out.push(
        <table key={out.length} className="md-table"><tbody>
          {rows.map((r, ri) => <tr key={ri}>{r.map((c, ci) => (ri === 0 ? <th key={ci}>{inline(c)}</th> : <td key={ci}>{inline(c)}</td>))}</tr>)}
        </tbody></table>);
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        let item = lines[i].replace(/^\s*([-*]|\d+\.)\s+/, '');
        i += 1;
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*]|\d+\.)\s+/.test(lines[i])) { item += ` ${lines[i].trim()}`; i += 1; }
        items.push(item);
      }
      const List = ordered ? 'ol' : 'ul';
      out.push(<List key={out.length} style={{ paddingLeft: 22, margin: '4px 0 10px' }}>{items.map((t, k) => <li key={k}>{inline(t, k)}</li>)}</List>);
      continue;
    }
    if (!line.trim()) { i += 1; continue; }
    const para = [line];
    i += 1;
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|\s*([-*]|\d+\.)\s+|\s*\|)/.test(lines[i])) { para.push(lines[i]); i += 1; }
    out.push(<p key={out.length} style={{ margin: '0 0 10px' }}>{para.map((p, k) => <Fragment key={k}>{k > 0 && ' '}{inline(p, k)}</Fragment>)}</p>);
  }
  return <div className="markdown">{out}</div>;
}
