/* eval_dashboard docs: theme, search, sidebar scroll-spy, copy buttons, tabs, lightbox, light syntax colouring. */
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  };

  /* ---------- theme: system -> light -> dark ---------- */
  const ICONS = {
    system: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
    light: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    dark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  };
  function applyTheme(mode) {
    if (mode === 'light' || mode === 'dark') document.documentElement.setAttribute('data-theme', mode);
    else document.documentElement.removeAttribute('data-theme');
    const btn = $('#theme-btn');
    if (btn) { btn.innerHTML = ICONS[mode] || ICONS.system; btn.title = `Theme: ${mode} (click to change)`; }
  }
  let theme = store.get('docs-theme') || 'system';
  applyTheme(theme);
  $('#theme-btn')?.addEventListener('click', () => {
    theme = { system: 'light', light: 'dark', dark: 'system' }[theme] || 'system';
    store.set('docs-theme', theme);
    applyTheme(theme);
  });

  /* ---------- mobile menu ---------- */
  $('#menu-btn')?.addEventListener('click', () => document.body.classList.toggle('nav-open'));
  $$('.sidebar a').forEach((a) => a.addEventListener('click', () => document.body.classList.remove('nav-open')));

  /* ---------- heading anchors ---------- */
  $$('.content h2[id], .content h3[id]').forEach((h) => {
    const a = document.createElement('a');
    a.className = 'anchor'; a.href = `#${h.id}`; a.textContent = '#'; a.setAttribute('aria-label', 'link to this section');
    h.appendChild(a);
  });

  /* ---------- sidebar scroll-spy ---------- */
  const links = $$('.sidebar a[href^="#"]');
  const targets = links.map((a) => document.getElementById(a.getAttribute('href').slice(1))).filter(Boolean);
  function spy() {
    let current = targets[0];
    const y = window.scrollY + 120;
    for (const t of targets) if (t.offsetTop <= y) current = t;
    if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 4) current = targets[targets.length - 1];
    links.forEach((a) => a.classList.toggle('active', current && a.getAttribute('href') === `#${current.id}`));
    $('.back-top')?.classList.toggle('show', window.scrollY > 900);
  }
  if (targets.length) { window.addEventListener('scroll', spy, { passive: true }); spy(); }
  $('.back-top')?.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

  /* ---------- light syntax colouring ---------- */
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const RULES = {
    sh: /(#[^\n]*)|("(?:[^"\\]|\\.)*"|'[^']*')|(\$[A-Za-z_][\w:]*)|\b(npm|node|python|curl|cd|git)\b/g,
    js: /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(\d+(?:\.\d+)?)\b|\b(import|export|from|const|let|async|await|function|return|if|else|new|for|of|throw|try|catch)\b/g,
    json: /()("(?:[^"\\]|\\.)*")(\s*:)?|\b(-?\d+(?:\.\d+)?|true|false|null)\b/g,
    yaml: /(#[^\n]*)|("(?:[^"\\]|\\.)*"|'[^']*')|^(\s*-?\s*[\w.-]+)(?=:)/gm,
    text: /(#[^\n]*)/g,
  };
  $$('pre code[class*="lang-"]').forEach((el) => {
    const lang = (el.className.match(/lang-(\w+)/) || [])[1];
    const src = el.textContent;
    if (lang === 'json') {
      el.innerHTML = esc(src).replace(/(&quot;|")((?:[^"\\]|\\.)*?)"(\s*:)?|\b(-?\d+(?:\.\d+)?|true|false|null)\b/g, (m, q, body, colon, lit) => {
        if (lit) return `<span class="tok-n">${lit}</span>`;
        return colon ? `<span class="tok-p">"${body}"</span>${colon}` : `<span class="tok-s">"${body}"</span>`;
      });
      return;
    }
    const re = RULES[lang === 'ps' || lang === 'bash' ? 'sh' : lang] || RULES.text;
    let out = ''; let last = 0;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(src))) {
      if (!m[0]) { re.lastIndex += 1; continue; }
      out += esc(src.slice(last, m.index));
      const [whole, c, s, a, k] = m;
      if (c) out += `<span class="tok-c">${esc(whole)}</span>`;
      else if (s) out += `<span class="tok-s">${esc(whole)}</span>`;
      else if (a) out += `<span class="${lang === 'yaml' ? 'tok-p' : lang === 'js' ? 'tok-n' : 'tok-p'}">${esc(whole)}</span>`;
      else if (k) out += `<span class="tok-k">${esc(whole)}</span>`;
      else out += esc(whole);
      last = m.index + whole.length;
    }
    out += esc(src.slice(last));
    el.innerHTML = out;
  });

  /* ---------- copy buttons ---------- */
  $$('pre').forEach((pre) => {
    if (pre.closest('.no-copy')) return;
    const holder = pre.parentElement.classList.contains('code') ? pre.parentElement : null;
    const btn = document.createElement('button');
    btn.className = 'copy-btn'; btn.type = 'button'; btn.textContent = 'Copy';
    btn.addEventListener('click', async () => {
      const text = pre.innerText.replace(/\n$/, '');
      try { await navigator.clipboard.writeText(text); } catch {
        const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); } catch { /* ignore */ } ta.remove();
      }
      btn.textContent = 'Copied'; btn.classList.add('done');
      setTimeout(() => { btn.textContent = 'Copy'; btn.classList.remove('done'); }, 1400);
    });
    const label = holder && $('.label', holder);
    if (label) label.appendChild(btn);
    else { const wrap = document.createElement('div'); wrap.className = 'code'; pre.replaceWith(wrap); wrap.append(pre, btn); }
  });

  /* ---------- tabs ---------- */
  $$('.tabs').forEach((tabs, ti) => {
    const buttons = $$('.tab-list button', tabs);
    const panels = $$('.tab-panel', tabs);
    const select = (i) => {
      buttons.forEach((b, j) => { b.setAttribute('aria-selected', String(i === j)); b.tabIndex = i === j ? 0 : -1; });
      panels.forEach((p, j) => { p.hidden = i !== j; });
    };
    buttons.forEach((b, i) => {
      b.setAttribute('role', 'tab'); b.id = b.id || `tab-${ti}-${i}`;
      if (panels[i]) { panels[i].setAttribute('role', 'tabpanel'); panels[i].setAttribute('aria-labelledby', b.id); }
      b.addEventListener('click', () => select(i));
      b.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') { select((i + 1) % buttons.length); buttons[(i + 1) % buttons.length].focus(); }
        if (e.key === 'ArrowLeft') { const n = (i - 1 + buttons.length) % buttons.length; select(n); buttons[n].focus(); }
      });
    });
    $('.tab-list', tabs)?.setAttribute('role', 'tablist');
    select(0);
  });

  /* ---------- lightbox ---------- */
  const lb = document.createElement('div');
  lb.className = 'lightbox'; lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-label', 'Screenshot');
  lb.innerHTML = '<div><img alt=""><div class="cap"></div></div>';
  document.body.appendChild(lb);
  const closeLb = () => lb.classList.remove('open');
  lb.addEventListener('click', closeLb);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeLb(); closeSearch(); document.body.classList.remove('nav-open'); } });
  $$('figure.shot img, .shot-frame img').forEach((img) => {
    img.addEventListener('click', () => {
      $('img', lb).src = img.src; $('img', lb).alt = img.alt;
      $('.cap', lb).textContent = img.closest('figure')?.querySelector('figcaption')?.textContent || img.alt || '';
      lb.classList.add('open');
    });
  });

  /* ---------- search (index in assets/search-index.js; works from file://) ---------- */
  const input = $('#search');
  const box = $('#search-results');
  const index = window.SEARCH_INDEX || [];
  let active = -1;
  function closeSearch() { box?.classList.remove('open'); active = -1; }
  function hl(text, terms) {
    let s = esc(text);
    for (const t of terms) if (t.length > 1) s = s.replace(new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig'), '<mark>$1</mark>');
    return s;
  }
  function snippet(text, terms) {
    const lower = text.toLowerCase();
    const at = Math.max(0, Math.min(...terms.map((t) => { const i = lower.indexOf(t); return i < 0 ? Infinity : i; })) - 40);
    return (at > 0 ? '…' : '') + text.slice(Number.isFinite(at) ? at : 0, (Number.isFinite(at) ? at : 0) + 170);
  }
  function search(q) {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) { closeSearch(); return; }
    const hits = [];
    for (const e of index) {
      const title = e.title.toLowerCase(); const text = e.text.toLowerCase();
      let score = 0; let ok = true;
      for (const t of terms) {
        if (title.includes(t)) score += title.startsWith(t) ? 12 : 8;
        else if (text.includes(t)) score += 2;
        else { ok = false; break; }
      }
      if (ok) hits.push({ e, score: score + (e.level === 2 ? 1 : 0) });
    }
    hits.sort((a, b) => b.score - a.score);
    const here = location.pathname.split('/').pop() || 'index.html';
    box.innerHTML = hits.length ? hits.slice(0, 12).map(({ e }) => {
      const href = (e.page === here ? '' : e.page) + '#' + e.id;
      return `<a href="${href}"><div class="r-page">${esc(e.pageTitle)}${e.parent ? ' › ' + esc(e.parent) : ''}</div>`
        + `<div class="r-title">${hl(e.title, terms)}</div><div class="r-text">${hl(snippet(e.text, terms), terms)}</div></a>`;
    }).join('') : '<div class="empty">No results. Try another word.</div>';
    box.classList.add('open'); active = -1;
  }
  if (input && box) {
    input.addEventListener('input', () => search(input.value));
    input.addEventListener('focus', () => { if (input.value) search(input.value); });
    input.addEventListener('keydown', (e) => {
      const items = $$('a', box);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        active = e.key === 'ArrowDown' ? Math.min(items.length - 1, active + 1) : Math.max(0, active - 1);
        items.forEach((a, i) => a.classList.toggle('active', i === active));
        items[active]?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        const a = items[active] || items[0];
        if (a) { closeSearch(); location.href = a.getAttribute('href'); input.blur(); }
      }
    });
    box.addEventListener('click', (e) => { if (e.target.closest('a')) { closeSearch(); input.blur(); } });
    document.addEventListener('click', (e) => { if (!e.target.closest('.search')) closeSearch(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && !/input|textarea/i.test(document.activeElement?.tagName || '')) { e.preventDefault(); input.focus(); input.select(); }
    });
  }
})();
