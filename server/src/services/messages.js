/**
 * Server-generated texts in the UI language (currently the rule-based findings of the analysis
 * pages). A message is built once in English with its template and variables:
 *
 *   { kind, severity, ...msg('{n} models; latest scores span {spread} points.', { n, spread }) }
 *   -> { text: '3 models; …', key: '{n} models; …', vars: { n: 3, spread: 4.2 } }
 *
 * and localized at the edge of the API (route handlers) with localizeMessages(list, req.lang).
 * English stays in `text` for everything else (the AI analysis report, logs, tests).
 * The browser sends its UI language in the X-UI-Lang header (client/src/api.js).
 */

const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] !== undefined ? String(vars[k]) : m));

export function msg(key, vars = {}) {
  return { text: fill(key, vars), key, vars };
}

const JA = {
  'Only one completed evaluation of this model so far. Evaluate more checkpoints (same suite) to see progress.':
    'このモデルの完了した評価はまだ1件だけです。進捗を見るには、別のチェックポイントを同じスイートで評価してください。',
  'Over the {n} benchmark(s) the first and the latest evaluation share: {from} ({fromLabel}) → {to} ({toLabel}), {diff} points over {evals} evaluations.':
    '最初と最新の評価に共通する {n} 個のベンチマークの平均: {from}（{fromLabel}）→ {to}（{toLabel}）、{evals} 回の評価で {diff} ポイント。',
  '{n} evaluation(s) cover less than half of the usual benchmarks ({names}): partial runs; the mean line uses only the benchmarks they have.':
    '{n} 件の評価は通常のベンチマークの半分未満しか含みません（{names}）。部分的な実行のため、平均線はそれらが持つベンチマークだけで計算しています。',
  'Improved significantly since {label}: {list}.': '{label} から有意に改善: {list}。',
  'Regressed significantly since {label}: {list}. Check the Samples tab of both evaluations for what changed (answer format, truncated outputs, forgetting).':
    '{label} から有意に悪化: {list}。両方の評価の「サンプル」タブで変化を確認してください（回答形式、出力の途切れ、忘却など）。',
  'An earlier checkpoint is significantly better on (benchmark: best @ checkpoint → now): {list}. Consider keeping that checkpoint for these skills or mixing its data back in.':
    '以前のチェックポイントの方が有意に良いベンチマーク（ベンチマーク: 最高値 @ チェックポイント → 現在）: {list}。これらの能力にはそのチェックポイントを残すか、そのデータを再度混ぜることを検討してください。',
  'The mean score has stayed within 1 point over the last 3 evaluations ({list}): training may have plateaued. Consider a learning-rate change, new data, or stopping.':
    '直近3回の評価で平均スコアの変動が1ポイント未満です（{list}）。学習が頭打ちになっている可能性があります。学習率の変更、新しいデータの追加、または学習の終了を検討してください。',
  '{n} benchmark(s) measured earlier are missing in the latest evaluation ({list}). Use the same suite for every checkpoint to compare like with like.':
    '以前に測定した {n} 個のベンチマークが最新の評価にありません（{list}）。同条件で比較するため、すべてのチェックポイントで同じスイートを使ってください。',
  'Lowest scores in the latest evaluation: {low} (strongest: {high}).': '最新の評価で最も低いスコア: {low}（最も高い: {high}）。',
  'Behind published models of similar size ({models}…) on (ours / median): {list}. Targeted data for these skills may help (note: published settings can differ).':
    '同程度のサイズの公開モデル（{models}…）より低いベンチマーク（自分 / 中央値）: {list}。これらの能力を狙ったデータが有効かもしれません（注: 公開スコアの評価設定は異なる場合があります）。',
  'Ahead of similar-size published models on (ours / median): {list}.': '同程度のサイズの公開モデルより高いベンチマーク（自分 / 中央値）: {list}。',
  'No completed evaluation has {entry}.': '{entry} を含む完了済みの評価はありません。',
  '{model} leads with {value} (latest evaluation).': '{model} が {value} でトップです（最新の評価）。',
  '{model} leads with {value} (latest of {n} evaluations).': '{model} が {value} でトップです（{n} 件の評価の最新）。',
  '{n} models; latest scores span {spread} points ({low} lowest at {lowValue}).':
    '{n} モデル。最新スコアの幅は {spread} ポイントです（最低は {low} の {lowValue}）。',
  'Improving over their evaluations: {list}.': '評価を重ねて改善しているモデル: {list}。',
  'Declining over their evaluations: {list}.': '評価を重ねて低下しているモデル: {list}。',
  'Typical 95% interval: ±{ci} points. Differences smaller than that are likely noise; use more documents for finer comparisons.':
    '典型的な95%区間: ±{ci} ポイント。これより小さい差はノイズの可能性が高いため、細かく比較するにはドキュメント数を増やしてください。',
  'Scores above 90: {entry} may be close to saturation for these models; a harder variant may separate them better.':
    'スコアが90を超えています。{entry} はこれらのモデルにとって飽和に近い可能性があり、より難しい版の方が差をつけやすいでしょう。',
};

const DICTS = { ja: JA };
export const LANGS = ['en', 'ja'];

/** UI language of a request: X-UI-Lang header, ?lang= query, default English. */
export function requestLang(req) {
  const l = String(req.get?.('x-ui-lang') || req.query?.lang || '').toLowerCase();
  return LANGS.includes(l) ? l : 'en';
}

export function translateMessage(m, lang) {
  const dict = DICTS[lang];
  if (!dict || !m?.key || !dict[m.key]) return m;
  return { ...m, text: fill(dict[m.key], m.vars) };
}

export const localizeMessages = (list, lang) => (Array.isArray(list) ? list.map((m) => translateMessage(m, lang)) : list);

/** Placeholders must match between every English key and its translation (checked by the tests). */
export function dictionaryProblems() {
  const vars = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort().join(',');
  return Object.entries(DICTS).flatMap(([lang, d]) => Object.entries(d).filter(([k, v]) => vars(k) !== vars(v)).map(([k]) => `${lang}: ${k}`));
}
