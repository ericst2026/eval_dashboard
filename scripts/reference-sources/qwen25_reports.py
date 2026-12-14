#!/usr/bin/env python3
"""Published-score tables from the Qwen2.5 and Qwen2.5-Coder technical reports.

Fetches the arXiv HTML of both papers (cached under runtime/references/cards/),
parses the <table> elements and writes
  references/qwen25_report_base.yaml      (Qwen2.5 report, Tables 2-5)
  references/qwen25_report_instruct.yaml  (Qwen2.5 report, Tables 6-10)
  references/qwen25_coder_base.yaml       (Qwen2.5-Coder report, Tables 5-14)
  references/qwen25_coder_instruct.yaml   (Qwen2.5-Coder report, Tables 16-20)
Every score is read from the fetched tables; this file only holds names,
benchmark settings and evalkit mappings.

Usage:
  python scripts/reference-sources/qwen25_reports.py            # write the YAML files
  python scripts/reference-sources/qwen25_reports.py --refresh  # re-download the HTML first
  python scripts/reference-sources/qwen25_reports.py --dump 2412.15115   # print parsed tables
  python scripts/reference-sources/qwen25_reports.py --check    # print raw rows next to parsed values
Standard library + PyYAML only.
"""
import datetime
import os
import re
import sys
import urllib.request
from html.parser import HTMLParser

import yaml

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
CACHE = os.path.join(ROOT, 'runtime', 'references', 'cards')
OUT = os.path.join(ROOT, 'references')
SCRIPT = 'scripts/reference-sources/qwen25_reports.py'

QWEN25 = '2412.15115'
CODER = '2409.12186'


# ----------------------------------------------------------------- fetching
def fetch(arxiv_id, refresh=False):
    path = os.path.join(CACHE, 'arxiv_%s.html' % arxiv_id)
    if refresh or not os.path.exists(path):
        os.makedirs(CACHE, exist_ok=True)
        req = urllib.request.Request('https://arxiv.org/html/' + arxiv_id,
                                     headers={'User-Agent': 'eval-dashboard'})
        with urllib.request.urlopen(req, timeout=120) as r:
            data = r.read()
        with open(path, 'wb') as f:
            f.write(data)
    with open(path, encoding='utf-8') as f:
        return f.read()


# ------------------------------------------------------------------ parsing
class TableParser(HTMLParser):
    """Collects every <figure class="ltx_table"> with its caption and the rows
    of its table(s) as lists of cells (text, colspan, rowspan)."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.figures = []
        self.fig_stack = []    # figure dicts, or None for non-table figures
        self.cap_depth = 0
        self.table_depth = 0
        self.row = None
        self.cell = None
        self.math_depth = 0

    def _fig(self):
        for f in reversed(self.fig_stack):
            if f is not None:
                return f
        return None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'figure':
            if 'ltx_table' in (a.get('class') or '').split():
                f = {'id': a.get('id'), 'caption': '', 'rows': []}
                self.figures.append(f)
                self.fig_stack.append(f)
            else:
                self.fig_stack.append(None)
            return
        fig = self._fig()
        if fig is None:
            return
        if tag == 'figcaption':
            self.cap_depth += 1
        elif tag == 'table':
            self.table_depth += 1
        elif tag == 'tr' and self.table_depth >= 1 and self.cell is None:
            self.row = []
            fig['rows'].append(self.row)
        elif tag in ('td', 'th') and self.row is not None and self.cell is None:
            self.cell = {'text': '', 'colspan': int(a.get('colspan') or 1),
                         'rowspan': int(a.get('rowspan') or 1)}
            self.row.append(self.cell)
        elif tag == 'math':
            # MathML: take the alttext (LaTeX source) once, skip inner tokens
            if self.math_depth == 0:
                self._text(' ' + (a.get('alttext') or '') + ' ')
            self.math_depth += 1
        elif tag == 'br':
            self._text(' ')

    def handle_endtag(self, tag):
        if tag == 'figure':
            if self.fig_stack:
                self.fig_stack.pop()
            return
        if self._fig() is None:
            return
        if tag == 'figcaption':
            self.cap_depth = max(0, self.cap_depth - 1)
        elif tag == 'table':
            self.table_depth = max(0, self.table_depth - 1)
        elif tag in ('td', 'th'):
            self.cell = None
        elif tag == 'tr':
            self.row = None
            self.cell = None
        elif tag == 'math':
            self.math_depth = max(0, self.math_depth - 1)

    def _text(self, d):
        fig = self._fig()
        if fig is None:
            return
        if self.cap_depth:
            fig['caption'] += d
        elif self.cell is not None:
            self.cell['text'] += d

    def handle_data(self, d):
        if not self.math_depth:
            self._text(d)


def clean(s):
    return re.sub(r'\s+', ' ', s.replace('\xa0', ' ')).strip()


def grid(rows):
    """Expand colspan/rowspan into a rectangular grid of strings."""
    out, pending = [], {}
    for r, row in enumerate(rows):
        line, c, cells = [], 0, list(row)
        while cells or (r, c) in pending:
            if (r, c) in pending:
                line.append(pending.pop((r, c)))
                c += 1
                continue
            cell = cells.pop(0)
            t = clean(cell['text'])
            for k in range(cell['colspan']):
                line.append(t)
                for dr in range(1, cell['rowspan']):
                    pending[(r + dr, c + k)] = t
            c += cell['colspan']
        out.append(line)
    return out


def parse_tables(html):
    p = TableParser()
    p.feed(html)
    res = {}
    for f in p.figures:
        cap = clean(f['caption'])
        m = re.match(r'Table (\d+)', cap)
        if not m:
            continue
        res[int(m.group(1))] = {'no': int(m.group(1)), 'label': 'Table %s' % m.group(1),
                                'caption': cap, 'grid': grid(f['rows'])}
    return res


NUM = re.compile(r'^-?\d+(?:\.\d+)?$')


def number(text):
    """Plain number from a cell, or None ('-', '–', 'N/A', '2.0B', text ...).
    Footnote marks and LaTeX wrappers are stripped; the table's rounding is kept."""
    t = re.sub(r'\\(?:textbf|mathbf|underline|text|bf)\s*', '', text)
    t = t.replace('{', '').replace('}', '').replace('$', '')
    t = re.sub(r'[*\u2020\u2021\u00a7\u00b6\u2217]|\^\S*', '', t)
    t = t.replace('%', '').strip()
    if not NUM.match(t):
        return None
    return float(t) if '.' in t else int(t)


# ----------------------------------------------------------- model metadata
CLOSED = 'Closed (API)'
# Qwen2.5 report column header -> (name, size_b, active_b, family, hf_id).
# Names follow the Hugging Face repo name or an existing reference spelling.
QWEN25_BASE_MODELS = {
    'Llama-3-70B':   ('Meta-Llama-3-70B', 70, None, 'Llama', 'meta-llama/Meta-Llama-3-70B'),
    'Mixtral-8x22B': ('Mixtral-8x22B-v0.1', 141, 39, 'Mistral', 'mistralai/Mixtral-8x22B-v0.1'),
    'Llama-3-405B':  ('Llama-3.1-405B', 405, None, 'Llama', 'meta-llama/Llama-3.1-405B'),
    'Qwen2-72B':     ('Qwen2-72B', 72, None, 'Qwen', 'Qwen/Qwen2-72B'),
    'Qwen2.5-72B':   ('Qwen2.5-72B', 72, None, 'Qwen', 'Qwen/Qwen2.5-72B'),
    'Qwen2.5-Plus':  ('Qwen2.5-Plus (base)', None, None, CLOSED, None),
    'Qwen1.5-32B':   ('Qwen1.5-32B', 32, None, 'Qwen', 'Qwen/Qwen1.5-32B'),
    'Gemma2-27B':    ('gemma-2-27b', 27, None, 'Gemma', 'google/gemma-2-27b'),
    'Yi-1.5-34B':    ('Yi-1.5-34B', 34, None, 'Yi', '01-ai/Yi-1.5-34B'),
    'Qwen2.5-Turbo': ('Qwen2.5-Turbo (base)', None, None, CLOSED, None),
    'Qwen2.5-14B':   ('Qwen2.5-14B', 14, None, 'Qwen', 'Qwen/Qwen2.5-14B'),
    'Qwen2.5-32B':   ('Qwen2.5-32B', 32, None, 'Qwen', 'Qwen/Qwen2.5-32B'),
    'Mistral-7B':    ('Mistral-7B-v0.1', 7, None, 'Mistral', 'mistralai/Mistral-7B-v0.1'),
    'Llama3-8B':     ('Meta-Llama-3-8B', 8, None, 'Llama', 'meta-llama/Meta-Llama-3-8B'),
    'Gemma2-9B':     ('gemma-2-9b', 9, None, 'Gemma', 'google/gemma-2-9b'),
    'Qwen2-7B':      ('Qwen2-7B', 7, None, 'Qwen', 'Qwen/Qwen2-7B'),
    'Qwen2.5-7B':    ('Qwen2.5-7B', 7, None, 'Qwen', 'Qwen/Qwen2.5-7B'),
    'Qwen2-0.5B':    ('Qwen2-0.5B', 0.5, None, 'Qwen', 'Qwen/Qwen2-0.5B'),
    'Qwen2.5-0.5B':  ('Qwen2.5-0.5B', 0.5, None, 'Qwen', 'Qwen/Qwen2.5-0.5B'),
    'Qwen2-1.5B':    ('Qwen2-1.5B', 1.5, None, 'Qwen', 'Qwen/Qwen2-1.5B'),
    'Qwen2.5-1.5B':  ('Qwen2.5-1.5B', 1.5, None, 'Qwen', 'Qwen/Qwen2.5-1.5B'),
    'Gemma2-2.6B':   ('gemma-2-2b', 2.6, None, 'Gemma', 'google/gemma-2-2b'),
    'Qwen2.5-3B':    ('Qwen2.5-3B', 3, None, 'Qwen', 'Qwen/Qwen2.5-3B'),
}
QWEN25_INSTRUCT_MODELS = {
    'Llama-3.1-70B':  ('Llama-3.1-70B-Instruct', 70, None, 'Llama', 'meta-llama/Llama-3.1-70B-Instruct'),
    'Llama-3.1-405B': ('Llama-3.1-405B-Instruct', 405, None, 'Llama', 'meta-llama/Llama-3.1-405B-Instruct'),
    'Qwen2-72B':      ('Qwen2-72B-Instruct', 72, None, 'Qwen', 'Qwen/Qwen2-72B-Instruct'),
    'Qwen2.5-72B':    ('Qwen2.5-72B-Instruct', 72, None, 'Qwen', 'Qwen/Qwen2.5-72B-Instruct'),
    'Qwen2.5-Plus':   ('Qwen2.5-Plus', None, None, CLOSED, None),
    'Qwen2-57BA14B':  ('Qwen2-57B-A14B-Instruct', 57, 14, 'Qwen', 'Qwen/Qwen2-57B-A14B-Instruct'),
    'Gemma2-27B':     ('gemma-2-27b-it', 27, None, 'Gemma', 'google/gemma-2-27b-it'),
    'GPT4o-mini':     ('GPT4o-mini', None, None, CLOSED, None),
    'Qwen2.5-Turbo':  ('Qwen2.5-Turbo', None, None, CLOSED, None),
    'Qwen2.5-14B':    ('Qwen2.5-14B-Instruct', 14, None, 'Qwen', 'Qwen/Qwen2.5-14B-Instruct'),
    'Qwen2.5-32B':    ('Qwen2.5-32B-Instruct', 32, None, 'Qwen', 'Qwen/Qwen2.5-32B-Instruct'),
    'Gemma2-9B':      ('gemma-2-9b-it', 9, None, 'Gemma', 'google/gemma-2-9b-it'),
    'Llama3.1-8B':    ('Llama-3.1-8B-Instruct', 8, None, 'Llama', 'meta-llama/Llama-3.1-8B-Instruct'),
    'Qwen2-7B':       ('Qwen2-7B-Instruct', 7, None, 'Qwen', 'Qwen/Qwen2-7B-Instruct'),
    'Qwen2.5-7B':     ('Qwen2.5-7B-Instruct', 7, None, 'Qwen', 'Qwen/Qwen2.5-7B-Instruct'),
    'Gemma2-2B':      ('gemma-2-2b-it', 2.6, None, 'Gemma', 'google/gemma-2-2b-it'),
    'Phi3.5-Mini':    ('Phi-3.5-mini-instruct', 3.8, None, 'Phi', 'microsoft/Phi-3.5-mini-instruct'),
    'MiniCPM3-4B':    ('MiniCPM3-4B', 4, None, 'MiniCPM', 'openbmb/MiniCPM3-4B'),
    'Qwen2.5-3B':     ('Qwen2.5-3B-Instruct', 3, None, 'Qwen', 'Qwen/Qwen2.5-3B-Instruct'),
    'Qwen2-0.5B':     ('Qwen2-0.5B-Instruct', 0.5, None, 'Qwen', 'Qwen/Qwen2-0.5B-Instruct'),
    'Qwen2.5-0.5B':   ('Qwen2.5-0.5B-Instruct', 0.5, None, 'Qwen', 'Qwen/Qwen2.5-0.5B-Instruct'),
    'Qwen2-1.5B':     ('Qwen2-1.5B-Instruct', 1.5, None, 'Qwen', 'Qwen/Qwen2-1.5B-Instruct'),
    'Qwen2.5-1.5B':   ('Qwen2.5-1.5B-Instruct', 1.5, None, 'Qwen', 'Qwen/Qwen2.5-1.5B-Instruct'),
}
# Coder report row name -> (name, family, hf_id); sizes come from the Size column.
CODER_MODELS = {
    'Qwen2.5-Coder-0.5B': ('Qwen2.5-Coder-0.5B', 'Qwen', 'Qwen/Qwen2.5-Coder-0.5B'),
    'Qwen2.5-Coder-1.5B': ('Qwen2.5-Coder-1.5B', 'Qwen', 'Qwen/Qwen2.5-Coder-1.5B'),
    'Qwen2.5-Coder-3B':   ('Qwen2.5-Coder-3B', 'Qwen', 'Qwen/Qwen2.5-Coder-3B'),
    'Qwen2.5-Coder-7B':   ('Qwen2.5-Coder-7B', 'Qwen', 'Qwen/Qwen2.5-Coder-7B'),
    'Qwen2.5-Coder-14B':  ('Qwen2.5-Coder-14B', 'Qwen', 'Qwen/Qwen2.5-Coder-14B'),
    'Qwen2.5-Coder-32B':  ('Qwen2.5-Coder-32B', 'Qwen', 'Qwen/Qwen2.5-Coder-32B'),
    'CodeQwen1.5-7B':     ('CodeQwen1.5-7B', 'Qwen', 'Qwen/CodeQwen1.5-7B'),
    'StarCoder2-3B':      ('starcoder2-3b', 'StarCoder', 'bigcode/starcoder2-3b'),
    'StarCoder2-7B':      ('starcoder2-7b', 'StarCoder', 'bigcode/starcoder2-7b'),
    'StarCoder2-15B':     ('starcoder2-15b', 'StarCoder', 'bigcode/starcoder2-15b'),
    'DS-Coder-1.3B':      ('deepseek-coder-1.3b-base', 'DeepSeek', 'deepseek-ai/deepseek-coder-1.3b-base'),
    'DS-Coder-1.3B-Base': ('deepseek-coder-1.3b-base', 'DeepSeek', 'deepseek-ai/deepseek-coder-1.3b-base'),
    'DS-Coder-6.7B-Base': ('deepseek-coder-6.7b-base', 'DeepSeek', 'deepseek-ai/deepseek-coder-6.7b-base'),
    'DS-Coder-33B-Base':  ('deepseek-coder-33b-base', 'DeepSeek', 'deepseek-ai/deepseek-coder-33b-base'),
    'DS-Coder-V2-Lite-Base': ('DeepSeek-Coder-V2-Lite-Base', 'DeepSeek', 'deepseek-ai/DeepSeek-Coder-V2-Lite-Base'),
    'DS-Coder-V2-Base':   ('DeepSeek-Coder-V2-Base', 'DeepSeek', 'deepseek-ai/DeepSeek-Coder-V2-Base'),
    'CodeStral-22B':      ('Codestral-22B-v0.1', 'Mistral', 'mistralai/Codestral-22B-v0.1'),
    'Codestral-22B-v0.1': ('Codestral-22B-v0.1', 'Mistral', 'mistralai/Codestral-22B-v0.1'),
    'CodeStral-22B-v0.1': ('Codestral-22B-v0.1', 'Mistral', 'mistralai/Codestral-22B-v0.1'),
    'Qwen2.5-Coder-0.5B-Instruct': ('Qwen2.5-Coder-0.5B-Instruct', 'Qwen', 'Qwen/Qwen2.5-Coder-0.5B-Instruct'),
    'Qwen2.5-Coder-1.5B-Instruct': ('Qwen2.5-Coder-1.5B-Instruct', 'Qwen', 'Qwen/Qwen2.5-Coder-1.5B-Instruct'),
    'Qwen2.5-Coder-3B-Instruct':   ('Qwen2.5-Coder-3B-Instruct', 'Qwen', 'Qwen/Qwen2.5-Coder-3B-Instruct'),
    'Qwen2.5-Coder-7B-Instruct':   ('Qwen2.5-Coder-7B-Instruct', 'Qwen', 'Qwen/Qwen2.5-Coder-7B-Instruct'),
    'Qwen2.5-Coder-14B-Instruct':  ('Qwen2.5-Coder-14B-Instruct', 'Qwen', 'Qwen/Qwen2.5-Coder-14B-Instruct'),
    'Qwen2.5-Coder-32B-Instruct':  ('Qwen2.5-Coder-32B-Instruct', 'Qwen', 'Qwen/Qwen2.5-Coder-32B-Instruct'),
    'CodeQwen1.5-7B-Chat':      ('CodeQwen1.5-7B-Chat', 'Qwen', 'Qwen/CodeQwen1.5-7B-Chat'),
    'CodeLlama-7B-Instruct':    ('CodeLlama-7b-Instruct-hf', 'CodeLlama', 'meta-llama/CodeLlama-7b-Instruct-hf'),
    'CodeLlama-13B-Instruct':   ('CodeLlama-13b-Instruct-hf', 'CodeLlama', 'meta-llama/CodeLlama-13b-Instruct-hf'),
    'CodeLlama-34B-Instruct':   ('CodeLlama-34b-Instruct-hf', 'CodeLlama', 'meta-llama/CodeLlama-34b-Instruct-hf'),
    'CodeLlama-70B-Instruct':   ('CodeLlama-70b-Instruct-hf', 'CodeLlama', 'meta-llama/CodeLlama-70b-Instruct-hf'),
    'DS-Coder-1.3B-Instruct':   ('deepseek-coder-1.3b-instruct', 'DeepSeek', 'deepseek-ai/deepseek-coder-1.3b-instruct'),
    'DS-Coder-6.7B-Instruct':   ('deepseek-coder-6.7b-instruct', 'DeepSeek', 'deepseek-ai/deepseek-coder-6.7b-instruct'),
    'DS-Coder-33B-Instruct':    ('deepseek-coder-33b-instruct', 'DeepSeek', 'deepseek-ai/deepseek-coder-33b-instruct'),
    'DS-Coder-V2-Lite-Instruct': ('DeepSeek-Coder-V2-Lite-Instruct', 'DeepSeek', 'deepseek-ai/DeepSeek-Coder-V2-Lite-Instruct'),
    'DS-Coder-V2-Instruct':     ('DeepSeek-Coder-V2-Instruct', 'DeepSeek', 'deepseek-ai/DeepSeek-Coder-V2-Instruct'),
    'Starcoder2-15B-Instruct-v0.1': ('starcoder2-15b-instruct-v0.1', 'StarCoder', 'bigcode/starcoder2-15b-instruct-v0.1'),
    'Yi-Coder-1.5B-Chat':       ('Yi-Coder-1.5B-Chat', 'Yi', '01-ai/Yi-Coder-1.5B-Chat'),
    'Yi-Coder-9B-Chat':         ('Yi-Coder-9B-Chat', 'Yi', '01-ai/Yi-Coder-9B-Chat'),
}
CODER_CLOSED = ('Claude-3.5-Sonnet-20240620', 'Claude-3.5-Sonnet-20241022',
                'GPT-4o-mini-2024-07-18', 'GPT-4o-2024-08-06', 'o1-mini', 'o1-preview')


# ------------------------------------------------------------ evalkit blocks
def ek(entry, metric, flt):
    return [{'entry': entry, 'metric': metric, 'filter': flt}]


HE_ALT = [[{'entry': 'humaneval_instruct', 'metric': 'pass@1', 'filter': 'create_test'}]]
MBPP_ALT = [[{'entry': 'mbpp_instruct', 'metric': 'pass@1', 'filter': 'extract_code'}]]

# Qwen2.5 base: mappings as in eval_project/configs/references/qwen25_base.yaml
QWEN25_BASE_BENCH = {
    'MMLU':       {'setting': '5-shot', 'evalkit': ek('mmlu', 'acc', 'none')},
    'MMLU-pro':   {'setting': '5-shot', 'evalkit': ek('mmlu_pro', 'exact_match', 'custom-extract'),
                   'note': "lm-eval's mmlu_pro is chain-of-thought; the report does not say"},
    'MMLU-redux': {'setting': '5-shot', 'evalkit': ek('evalkit_mmlu_redux_v1', 'acc', 'none')},
    'BBH':        {'setting': '3-shot', 'evalkit': ek('bbh_cot_fewshot', 'exact_match', 'get-answer'),
                   'note': 'CoT not stated in the report; evalkit uses the CoT variant (as the Qwen3 report states)'},
    'ARC-C':      {'setting': '25-shot', 'evalkit': ek('arc_challenge', 'acc_norm', 'none')},
    'TruthfulQA': {'setting': '0-shot', 'evalkit': ek('truthfulqa_mc2', 'acc', 'none'),
                   'note': 'MC2 variant assumed (Open LLM Leaderboard convention)'},
    'Winogrande': {'setting': '5-shot', 'evalkit': ek('winogrande', 'acc', 'none')},
    'HellaSwag':  {'setting': '10-shot', 'evalkit': ek('hellaswag', 'acc_norm', 'none')},
    'GPQA':       {'setting': '5-shot', 'note': 'not mapped: gated data (Idavidrein/gpqa) not downloaded'},
    'TheoremQA':  {'setting': '5-shot', 'note': 'not mapped: not in lm-eval v0.4.13'},
    'MATH':       {'setting': '4-shot', 'evalkit': ek('evalkit_minerva_math', 'math_equiv', 'none')},
    'MMLU-stem':  {'setting': '5-shot (STEM subset of MMLU)'},
    'GSM8K':      {'setting': '4-shot', 'evalkit': ek('evalkit_gsm8k', 'exact_match', 'flexible-extract')},
    'HumanEval':  {'setting': '0-shot', 'evalkit': ek('humaneval', 'pass@1', 'create_test')},
    'HumanEval+': {'setting': '0-shot', 'evalkit': ek('humaneval_plus', 'pass@1', 'create_test')},
    'MBPP':       {'setting': '0-shot', 'evalkit': ek('evalkit_mbpp_plus_base', 'pass@1', 'none'),
                   'note': 'EvalPlus MBPP (assumed: the report lists it with HumanEval(+), MBPP+)'},
    'MBPP+':      {'setting': '0-shot', 'evalkit': ek('evalkit_mbpp_plus', 'pass@1', 'none')},
    'MultiPL-E':  {'setting': '0-shot (Python, C++, Java, PHP, TypeScript, C#, Bash, JavaScript)',
                   'note': 'not mapped: not in lm-eval v0.4.13'},
    'Multi-Exam': {'setting': 'M3Exam 5-shot, IndoMMLU 3-shot, ruMMLU 5-shot, translated MMLU 5-shot (group score)'},
    'Multi-Understanding': {'setting': 'BELEBELE, XCOPA, XWinograd, PAWS-X 5-shot; XStoryCloze 0-shot (group score)'},
    'Multi-Mathematics': {'setting': 'MGSM 8-shot CoT'},
    'Multi-Translation': {'setting': 'Flores-101 5-shot'},
}
QWEN25_BASE_ALIAS = {'MMLU-Pro': 'MMLU-pro', 'WindoGrande': 'Winogrande', 'Hellaswag': 'HellaSwag',
                     'Theoremqa': 'TheoremQA', 'MMLU-STEM': 'MMLU-stem'}

# Qwen2.5 instruct: mappings as in eval_project/configs/references/qwen25_instruct.yaml
QWEN25_INSTRUCT_BENCH = {
    'MMLU-Pro':   {'setting': 'not stated', 'evalkit': ek('mmlu_pro', 'exact_match', 'custom-extract'),
                   'note': 'assumed: lm-eval mmlu_pro (5-shot CoT)'},
    'MMLU-redux': {'setting': 'not stated', 'evalkit': ek('mmlu_redux_generative', 'exact_match', 'default'),
                   'note': 'assumed: lm-eval mmlu_redux_generative (0-shot, generated answer letter)'},
    'LiveBench':  {'setting': 'not stated (LiveBench 0831)', 'note': 'not mapped: not in lm-eval v0.4.13'},
    'GPQA':       {'setting': 'not stated', 'note': 'not mapped: gated data (Idavidrein/gpqa) not downloaded'},
    'MATH':       {'setting': 'not stated', 'evalkit': ek('minerva_math', 'math_verify', 'none'),
                   'note': 'assumed: lm-eval minerva_math, 0-shot with chat template'},
    'GSM8K':      {'setting': 'not stated', 'evalkit': ek('gsm8k_cot_zeroshot', 'exact_match', 'flexible-extract'),
                   'note': 'assumed: zero-shot chain-of-thought'},
    'HumanEval':  {'setting': 'not stated', 'evalkit': ek('humaneval_instruct', 'pass@1', 'create_test')},
    'MBPP':       {'setting': 'not stated', 'evalkit': ek('mbpp_instruct', 'pass@1', 'extract_code')},
    'MultiPL-E':  {'setting': 'not stated', 'note': 'not mapped: not in lm-eval v0.4.13'},
    'LiveCodeBench': {'setting': 'not stated (problems 2305-2409)', 'note': 'not mapped: not implemented in evalkit'},
    'IFEval':     {'setting': 'strict-prompt', 'evalkit': ek('ifeval', 'prompt_level_strict_acc', 'none')},
    'Arena-Hard': {'setting': 'not stated'},
    'MT-Bench':   {'setting': 'not stated (score on a 0-10 scale)'},
}
QWEN25_INSTRUCT_ALIAS = {'LiveBench 0831': 'LiveBench', 'MTbench': 'MT-Bench'}

EVALPLUS_NOTE = 'shots/decoding not stated; EvalPlus default is 0-shot greedy'
CODER_BASE_BENCH = {
    'HumanEval':     {'setting': '0-shot (EvalPlus)', 'evalkit': ek('humaneval', 'pass@1', 'create_test'),
                      'note': EVALPLUS_NOTE},
    'HumanEval+':    {'setting': '0-shot (EvalPlus)', 'evalkit': ek('humaneval_plus', 'pass@1', 'create_test'),
                      'note': EVALPLUS_NOTE},
    'MBPP':          {'setting': '0-shot (EvalPlus)', 'evalkit': ek('evalkit_mbpp_plus_base', 'pass@1', 'none'),
                      'note': 'EvalPlus MBPP: the report evaluates HumanEval(+)/MBPP(+) with EvalPlus and reports '
                              'MBPP 3-shot as a separate column'},
    'MBPP+':         {'setting': '0-shot (EvalPlus)', 'evalkit': ek('evalkit_mbpp_plus', 'pass@1', 'none')},
    'MBPP (3-shot)': {'setting': '3-shot', 'evalkit': ek('mbpp', 'pass@1', 'none'), 'evalkit_alt': MBPP_ALT},
    'MATH':          {'setting': '4-shot', 'evalkit': ek('evalkit_minerva_math', 'math_equiv', 'none')},
    'GSM8K':         {'setting': '4-shot', 'evalkit': ek('evalkit_gsm8k', 'exact_match', 'flexible-extract')},
    'MMLU-stem':     {'setting': '5-shot'},
    'TheoremQA':     {'setting': '5-shot'},
}
CODER_INSTRUCT_BENCH = {
    'HumanEval':     {'setting': 'EvalPlus', 'evalkit': ek('humaneval', 'pass@1', 'create_test'),
                      'evalkit_alt': HE_ALT, 'note': EVALPLUS_NOTE},
    'HumanEval+':    {'setting': 'EvalPlus', 'evalkit': ek('humaneval_plus', 'pass@1', 'create_test'),
                      'note': EVALPLUS_NOTE},
    'MBPP':          {'setting': 'EvalPlus', 'evalkit': ek('evalkit_mbpp_plus_base', 'pass@1', 'none'),
                      'note': 'the report states the instruct models are evaluated with the EvalPlus dataset'},
    'MBPP+':         {'setting': 'EvalPlus', 'evalkit': ek('evalkit_mbpp_plus', 'pass@1', 'none')},
    'LiveCodeBench': {'setting': 'pass@1, problems 2407-2409'},
}


def coder_spec(table_spec, name):
    if name in table_spec:
        return table_spec[name]
    if name.startswith('BigCodeBench-Complete'):
        return {'setting': 'completion mode (BigCodeBench-Complete)'}
    if name.startswith('BigCodeBench-Instruct'):
        return {'setting': 'BigCodeBench-Instruct'}
    if name.startswith('CRUXEval'):
        return {'setting': 'chain-of-thought'}
    if name.startswith('Aider'):
        return {'setting': 'whole edit format'}
    if name.startswith('HumanEval-FIM'):
        return {'setting': 'fill-in-the-middle, exact match'}
    if name.startswith(('CrossCodeEval', 'CrossCodeLongEval', 'RepoEval')):
        return {'setting': 'repository-level code completion; EM = exact match, ES = edit similarity'}
    return {'setting': 'not stated'}


# Coder report: (table, top header, sub header) -> benchmark name.
def coder_column(no, top, sub):
    if no in (5, 16):
        return {('HumanEval', 'HE'): 'HumanEval', ('HumanEval', 'HE+'): 'HumanEval+',
                ('MBPP', 'MBPP'): 'MBPP', ('MBPP', 'MBPP+'): 'MBPP+', ('MBPP', '3-shot'): 'MBPP (3-shot)',
                ('BigCodeBench', 'Full'): 'BigCodeBench-%s (Full)' % ('Complete' if no == 5 else 'Instruct'),
                ('BigCodeBench', 'Hard'): 'BigCodeBench-%s (Hard)' % ('Complete' if no == 5 else 'Instruct'),
                ('LiveCodeBench', 'Pass@1'): 'LiveCodeBench'}[(top, sub)]
    if no in (6, 17):
        return 'MultiPL-E' if sub == 'Average' else 'MultiPL-E %s' % sub
    if no == 7:
        return 'HumanEval-FIM' if sub.startswith('Average') else 'HumanEval-FIM %s' % sub
    if no in (8, 9, 10):
        bench = {8: 'CrossCodeEval', 9: 'CrossCodeLongEval', 10: 'RepoEval'}[no]
        return ('%s (%s)' % (bench, sub)) if top == 'Average' else ('%s %s (%s)' % (bench, top, sub))
    if no in (11, 18):
        return {'Input-CoT': 'CRUXEval-I (CoT)', 'Output-CoT': 'CRUXEval-O (CoT)'}[sub]
    if no == 12:
        return {'MATH': 'MATH', 'GSM8K': 'GSM8K', 'MMLU STEM': 'MMLU-stem', 'TheoremQA': 'TheoremQA'}[top]
    if no == 13:
        return {'Base': 'MMLU', 'Pro': 'MMLU-pro', 'Redux': 'MMLU-redux'}[sub]
    if no == 14:
        return {'ARC-Challenge': 'ARC-C', 'TruthfulQA': 'TruthfulQA', 'WinoGrande': 'Winogrande',
                'HellaSwag': 'HellaSwag'}[top]
    if no == 19:
        return 'Aider (%s)' % sub
    if no == 20:
        return top
    raise KeyError((no, top, sub))


# ------------------------------------------------------------- extraction
class Doc:
    def __init__(self, id_, title, url, source, kind, notes):
        self.id, self.kind = id_, kind
        self.title = title
        self.d = {'id': id_, 'title': title, 'url': url, 'source': source, 'model_kind': kind,
                  'verified': None, 'notes': notes, 'benchmarks': {}, 'models': {}, 'model_info': {}}
        self.trace = []    # (table, raw row, model, bench, value)

    def add(self, model, bench, value, table, raw):
        m = self.d['models'].setdefault(model, {})
        if bench in m and m[bench] != value:
            raise ValueError('conflict %s/%s: %r vs %r (%s)' % (model, bench, m[bench], value, table))
        m[bench] = value
        self.d['benchmarks'].setdefault(bench, None)
        self.trace.append((table, raw, model, bench, value))

    def info(self, model, size_b=None, active_b=None, family=None, hf_id=None):
        if model in self.d['model_info']:
            return
        i = {}
        if size_b is not None:
            i['size_b'] = size_b
        if active_b is not None:
            i['active_b'] = active_b
        i['kind'] = self.kind
        if family:
            i['family'] = family
        if hf_id:
            i['hf_id'] = hf_id
        self.d['model_info'][model] = i


def extract_report_table(doc, tab, names, alias):
    """Qwen2.5 report layout: first row = models, first column = benchmark;
    section rows (one cell spanning all columns) and rows without numbers
    (e.g. 'Non-Emb Params') are skipped."""
    g = tab['grid']
    header = g[0]
    assert header[0] in ('Datasets', 'Models'), tab['label']
    for row in g[1:]:
        if len(set(row)) == 1:
            continue
        vals = [(header[c], number(row[c])) for c in range(1, len(row))]
        if all(v is None for _, v in vals):
            continue
        bench = alias.get(row[0], row[0])
        for col, v in vals:
            if v is None:
                continue
            name, size, active, fam, hf = names[col]
            doc.add(name, bench, v, tab['label'], ' | '.join(row))
            doc.info(name, size, active, fam, hf)


def parse_size(s):
    m = re.match(r'^([\d.]+)/([\d.]+)B$', s.strip())
    if m:       # 'active/total'
        return number(m.group(2)), number(m.group(1))
    m = re.match(r'^([\d.]+)B$', s.strip())
    if m:
        return number(m.group(1)), None
    return None, None


def extract_coder_table(doc, tab):
    """Coder report layout: 'Model | Size | columns'. One or two header rows
    start with 'Model'; Table 20 repeats a header block mid-table."""
    g, no = tab['grid'], tab['no']
    block, header, first = [], None, 2
    for row in g:
        if row[0] == 'Model':
            block.append(row)
            continue
        if block:
            top, sub = block[0], block[-1]
            first = 2 if top[1] == 'Size' else 1      # Tables 8-10 have no Size column
            header = [None] * first + [coder_column(no, top[c], sub[c]) for c in range(first, len(sub))]
            block = []
        if len(set(row)) == 1:
            continue        # size-class / 'Closed-APIs' separator rows
        raw = row[0]
        if raw in CODER_MODELS:
            name, fam, hf = CODER_MODELS[raw]
        elif raw in CODER_CLOSED:
            name, fam, hf = raw, CLOSED, None
        else:
            raise KeyError('unknown model %r in %s' % (raw, tab['label']))
        for c in range(first, len(row)):
            v = number(row[c])
            if v is not None:
                doc.add(name, header[c], v, tab['label'], ' | '.join(row))
        size, active = parse_size(row[1]) if first == 2 else (None, None)
        doc.info(name, size, active, fam, hf)


def finish(doc, spec):
    out = {}
    for b in doc.d['benchmarks']:
        s = spec(b)
        if s is None:
            raise KeyError('no benchmark spec for %r in %s' % (b, doc.id))
        out[b] = dict(s)
    doc.d['benchmarks'] = out
    # every model needs model_info
    for m in doc.d['models']:
        assert m in doc.d['model_info'], m


def write(doc, html_url, today):
    doc.d['verified'] = '%s: extracted automatically from %s' % (today, html_url)
    head = ('# Published scores: %s\n# Source: %s\n# Generated by %s on %s; do not edit by hand '
            '(re-run the script).\n') % (doc.title, html_url, SCRIPT, today)
    path = os.path.join(OUT, doc.id + '.yaml')
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(head + yaml.safe_dump(doc.d, sort_keys=False, allow_unicode=True, width=140))
    return path


def build(refresh=False):
    t1 = parse_tables(fetch(QWEN25, refresh))
    t2 = parse_tables(fetch(CODER, refresh))
    url1, html1 = 'https://arxiv.org/abs/%s' % QWEN25, 'https://arxiv.org/html/%s' % QWEN25
    url2, html2 = 'https://arxiv.org/abs/%s' % CODER, 'https://arxiv.org/html/%s' % CODER

    def need(tabs, no, words):
        t = tabs[no]
        if not all(w.lower() in t['caption'].lower() for w in words):
            raise ValueError('%s caption changed: %s' % (t['label'], t['caption']))
        return t

    docs = []
    d = Doc('qwen25_report_base', 'Qwen2.5 Technical Report - base models (all sizes)', url1,
            'Qwen2.5 Technical Report (%s), Section 5.1, Tables 2-5' % url1, 'base',
            ['Pre-trained (base) models of every size class with the comparison models of each table '
             '(Table 2: 70B+, Table 3: 14B-30B+, Table 4: 7B+, Table 5: 0.5B-3B).',
             'Shot counts are stated in Section 5.1; chain-of-thought is stated only for MGSM. Prompts, answer '
             'extraction and decoding are not published.',
             'Qwen2.5-Plus and Qwen2.5-Turbo are API-only MoE models; their base checkpoints are stored as '
             '"Qwen2.5-Plus (base)" / "Qwen2.5-Turbo (base)" so they do not collide with the instruct versions.',
             'The column "Llama-3-405B" of Table 2 is stored as Llama-3.1-405B (the only 405B Llama base model).',
             'The Multi-* rows are group scores over several multilingual benchmarks (see each setting).'])
    for no, words in ((2, ['70B+ base']), (3, ['14B-30B+ base']), (4, ['7B+ base']), (5, ['smaller base'])):
        extract_report_table(d, need(t1, no, words), QWEN25_BASE_MODELS, QWEN25_BASE_ALIAS)
    finish(d, lambda b: QWEN25_BASE_BENCH.get(b))
    docs.append((d, html1))

    d = Doc('qwen25_report_instruct', 'Qwen2.5 Technical Report - instruct models (all sizes)', url1,
            'Qwen2.5 Technical Report (%s), Section 5.2, Tables 6-10' % url1, 'instruct',
            ['Instruction-tuned models of every size class with the comparison models of each table '
             '(Table 6: 70B+, Table 7: 14B-30B+, Table 8: 7B+, Table 9: 2B-4B, Table 10: 0.5B-1.5B). '
             'Comparison columns are the instruct/chat versions (e.g. Llama-3.1-70B -> Llama-3.1-70B-Instruct, '
             'Gemma2-27B -> gemma-2-27b-it).',
             'The report states no evaluation settings for instruct models (shots, CoT, decoding) except IFEval '
             '(strict-prompt); evalkit mappings below are assumptions, so differences say little on their own.',
             'MT-Bench is on a 0-10 scale; all other scores are percentages.',
             'Table 9 lists the same HumanEval (68.9) and MBPP (74.9) for Gemma2-2B as Table 8 does for Gemma2-9B; '
             'stored as printed.'])
    for no, words in ((6, ['70B+ instruct']), (7, ['14B-30B+ instruction-tuned']), (8, ['7B+ instruction-tuned']),
                      (9, ['2B-4B instruction-tuned']), (10, ['0.5B-1.5B instruction-tuned'])):
        extract_report_table(d, need(t1, no, words), QWEN25_INSTRUCT_MODELS, QWEN25_INSTRUCT_ALIAS)
    finish(d, lambda b: QWEN25_INSTRUCT_BENCH.get(b))
    docs.append((d, html1))

    d = Doc('qwen25_coder_base', 'Qwen2.5-Coder Technical Report - base models', url2,
            'Qwen2.5-Coder Technical Report (%s), Section 6, Tables 5-14' % url2, 'base',
            ['Qwen2.5-Coder base models (0.5B-32B) and code-model baselines (StarCoder2, DeepSeek-Coder, '
             'DeepSeek-Coder-V2, CodeQwen1.5, Codestral).',
             'Table 5: HumanEval(+), MBPP(+) (EvalPlus), MBPP 3-shot, BigCodeBench-Complete; Table 6: MultiPL-E; '
             'Table 7: HumanEval-FIM; Tables 8-10: CrossCodeEval, CrossCodeLongEval, RepoEval (EM/ES); '
             'Table 11: CRUXEval; Table 12: math (MATH/GSM8K 4-shot, MMLU STEM/TheoremQA 5-shot); '
             'Table 13: MMLU / MMLU-Pro / MMLU-Redux; Table 14: ARC-C, TruthfulQA, WinoGrande, HellaSwag.',
             'Shots for MMLU (Table 13) and the general benchmarks (Table 14) are not stated in the report, so '
             'those are not mapped to evalkit.',
             'MoE sizes "2.4/16B" and "21/236B" are stored as size_b (total) and active_b.'])
    for no in range(5, 15):
        extract_coder_table(d, t2[no])
    finish(d, lambda b: coder_spec(CODER_BASE_BENCH, b))
    docs.append((d, html2))

    d = Doc('qwen25_coder_instruct', 'Qwen2.5-Coder Technical Report - instruct models', url2,
            'Qwen2.5-Coder Technical Report (%s), Section 7, Tables 16-20' % url2, 'instruct',
            ['Qwen2.5-Coder instruct models with open code-model baselines and closed APIs.',
             'Table 16: HumanEval(+)/MBPP(+) (EvalPlus), BigCodeBench-Instruct, LiveCodeBench (2407-2409); '
             'Table 17: MultiPL-E (instruct format); Table 18: CRUXEval; Table 19: Aider; '
             'Table 20: math and general benchmarks (settings not stated).',
             'Codestral-22B-v0.1 also appears in the base-model file (the report uses it in both sections).'])
    for no in range(16, 21):
        extract_coder_table(d, t2[no])
    finish(d, lambda b: coder_spec(CODER_INSTRUCT_BENCH, b))
    docs.append((d, html2))
    return docs


def main():
    refresh = '--refresh' in sys.argv
    if '--dump' in sys.argv:
        tabs = parse_tables(fetch(sys.argv[sys.argv.index('--dump') + 1], refresh))
        for t in tabs.values():
            print('=====', t['label'], '|', t['caption'][:160])
            for row in t['grid']:
                print('   ' + ' | '.join(row))
        return
    docs = build(refresh)
    if '--check' in sys.argv:
        for d, _ in docs:
            print('#####', d.id)
            for table, raw, model, bench, value in d.trace:
                print('%s | %s | %s = %r | row: %s' % (table, model, bench, value, raw))
        return
    today = datetime.date.today().isoformat()
    for d, html in docs:
        path = write(d, html, today)
        n = sum(len(v) for v in d.d['models'].values())
        print('%s: %d models, %d scores, %d benchmarks' % (path, len(d.d['models']), n, len(d.d['benchmarks'])))


if __name__ == '__main__':
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    main()
