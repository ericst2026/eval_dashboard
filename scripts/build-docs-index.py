# Rebuild docs/site/assets/search-index.js from the h2/h3 sections of the docs pages.
# Usage: python scripts/build-docs-index.py   (run after editing docs/site/*.html)
import html, json, re, sys
from html.parser import HTMLParser
import os
site = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "docs", "site")
PAGES = [('index.html', 'Home'), ('user-guide.html', 'User guide'), ('developer-guide.html', 'Developer guide')]

class P(HTMLParser):
    def __init__(self):
        super().__init__(); self.entries = []; self.cur = None; self.in_h = None; self.skip = 0; self.h2 = None
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ('script', 'style', 'svg', 'nav', 'header'): self.skip += 1
        if tag in ('h2', 'h3') and a.get('id') and not self.skip:
            self.cur = {'id': a['id'], 'level': int(tag[1]), 'title': '', 'text': ''}
            self.entries.append(self.cur); self.in_h = tag
    def handle_endtag(self, tag):
        if tag in ('script', 'style', 'svg', 'nav', 'header') and self.skip: self.skip -= 1
        if tag == self.in_h:
            self.in_h = None; self.cur['title'] = self.cur['title'].strip()
            if self.cur['level'] == 2: self.h2 = self.cur['title']
            else: self.cur['parent'] = self.h2
    def handle_data(self, d):
        if self.skip or not self.cur: return
        if self.in_h: self.cur['title'] += d
        else: self.cur['text'] += d

out = []
for page, title in PAGES:
    p = P(); p.feed(open(f'{site}/{page}', encoding='utf-8').read())
    for e in p.entries:
        e['text'] = re.sub(r'\s+', ' ', e['text']).strip()[:1200]
        e.update(page=page, pageTitle=title)
        out.append(e)
open(f'{site}/assets/search-index.js', 'w', encoding='utf-8').write(
    '/* generated from the pages\' h2/h3 sections; rebuild after editing the pages */\nwindow.SEARCH_INDEX = '
    + json.dumps(out, ensure_ascii=False) + ';\n')
print(len(out), 'sections')
