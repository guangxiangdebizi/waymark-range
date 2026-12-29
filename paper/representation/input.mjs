import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';

export const tokenizers = ['cl100k_base', 'o200k_base'];
export const views = ['html_initial', 'l0_text_field', 'l0_snapshot', 'l0_plus_reads'];
export const measuredTruth = ['l0_snapshot', 'l0_plus_reads'];
const primary = ['html_initial', 'dom_rendered', 'ax_full_cleaned', ...measuredTruth, 'py_cleaned_tree_historical'];
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hash = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
export const key = (...fields) => fields.join('/');
export function requireValid(condition, reason) {
  if (!condition) throw new Error('E1: ' + reason);
}
function integer(v, min = 0) {
  requireValid(typeof v === 'string' && /^(0|[1-9][0-9]*)$/.test(v) && Number.isSafeInteger(+v) && +v >= min,
    'invalid numeric cell');
  return +v;
}

// Upstream quotes embedded commas, double quotes and newlines, including in error details.
export function csv(source) {
  const records = [];
  let fields = [], field = '', quoted = false, closed = false;
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i] ?? '\n';
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (ch === ',' || ch === '\n') {
      fields.push(field); field = ''; closed = false;
      if (ch === '\n') {
        if (fields.length > 1 || fields[0] !== '') records.push(fields);
        fields = [];
      }
    } else if (ch === '"' && !field && !closed) quoted = true;
    else { requireValid(!closed && ch !== '"', 'invalid CSV quoting'); field += ch; }
  }
  const names = records.shift();
  requireValid(!quoted && names?.every(Boolean) && new Set(names).size === names.length, 'invalid CSV header or quote');
  return records.map(row => {
    requireValid(row.length === names.length, 'ragged CSV');
    return Object.fromEntries(names.map((name, i) => [name, row[i]]));
  });
}

function validateManifest(m, run) {
  requireValid(typeof m.version === 'string' && /^\d+\.\d+\.\d+([+-][a-zA-Z0-9.-]+)?$/.test(m.version)
    && /^[0-9a-f]{40}$/.test(m.commit) && run.provenance?.commit === m.commit && run.provenance.waymarkVersion === m.version
    && m.analysedWith?.commit === m.commit && m.analysedWith.dirtyFiles === 0 && m.dirty === false && run.provenance.dirty === false,
  'clean matching capture and analysis builds required');
  requireValid(same(m.engine, run.browser) && m.engine?.product && same(m.dependencies, run.provenance.dependencies)
    && m.dependencies?.['js-tiktoken'] === m.tokenizers?.version, 'runtime mismatch');
  for (const k of ['pages', 'loads', 'rounds', 'fixturesSha256', 'tokenizers', 'serialisation',
    'configOverrides', 'mcp', 'readiness', 'captureOrder', 'startedAt', 'endedAt']) {
    requireValid(m[k] !== undefined && same(m[k], run[k]), 'inconsistent manifest field: ' + k);
  }
  requireValid(Array.isArray(m.pages) && m.pages.length && new Set(m.pages.map(p => p.page)).size === m.pages.length
    && new Set(m.pages.map(p => p.fixture)).size === m.pages.length, 'invalid page list');
  for (const { page, fixture } of m.pages) {
    requireValid(typeof page === 'string' && /^[a-z][a-z0-9_]*$/.test(page)
      && typeof fixture === 'string' && /^[a-zA-Z0-9_-]+\.html$/.test(fixture)
      && hash(m.fixturesSha256[fixture]), 'invalid fixture identity');
  }
  requireValid(Number.isSafeInteger(m.loads) && m.loads > 0 && m.rounds.length === m.loads
    && m.rounds.every((r, i) => r.load === i + 1 && r.product === m.engine.product &&
      same([...r.order].sort(), m.pages.map(p => p.page).sort())), 'invalid load schedule');
  requireValid(m.tokenizers.implementation === 'js-tiktoken' && tokenizers.every(k => hash(m.tokenizers.ranks[k]?.sha256))
    && Object.keys(m.tokenizers.ranks).length === tokenizers.length, 'invalid tokenizer identity');
  const expected = m.loads * m.pages.length * primary.length * tokenizers.length;
  requireValid(m.counts?.rows === expected && m.counts.expected === expected, 'inconsistent primary count denominator');
}

function amount(r) {
  if (r.missing_reason) {
    requireValid(['tokens', 'parts', 'chars', 'utf8_bytes', 'sha256'].every(k => r[k] === ''), 'missing row has values');
    return null;
  }
  requireValid(hash(r.sha256) && r.missing_reason === '', 'invalid measurement');
  const parts = integer(r.parts, 1);
  requireValid(r.representation === 'l0_plus_reads' || parts === 1, 'unexpected multipart response');
  return { tokens: integer(r.tokens, r.representation === 'html_initial' ? 1 : 0),
    meta: { parts, chars: integer(r.chars), bytes: integer(r.utf8_bytes), sha: r.sha256 } };
}

function content(r) {
  if (r.missing_reason) return null;
  requireValid(r.missing_reason === '', 'invalid truth row');
  const facts = integer(r.facts_retained), factTotal = integer(r.facts_total);
  const targets = integer(r.targets_operable), targetTotal = integer(r.targets_total);
  requireValid(facts <= factTotal && targets <= targetTotal, 'invalid coverage');
  return { facts, factTotal, targets, targetTotal };
}

function integrity(r) {
  if (r.errors || r.page_state_unchanged !== 'true' || r.subresources !== '0'
    || !['false', ''].includes(r.read_truncated)) return null;
  requireValid(r.errors === '' && r.viewport && r.scroll, 'invalid state evidence');
  return { viewport: r.viewport, scroll: r.scroll, retries: integer(r.failed_attempts_before),
    readsChecked: r.read_truncated === 'false' };
}

export function loadRun(dir) {
  const files = {};
  const read = name => {
    const bytes = readFileSync(join(dir, name));
    files[name] = sha(bytes);
    return bytes.toString('utf8');
  };
  const manifest = JSON.parse(read('manifest.json'));
  validateManifest(manifest, JSON.parse(read('run.json')));
  const pages = new Map(manifest.pages.map(p => [p.page, p]));
  const byCell = new Map(), byTruth = new Map(), byState = new Map();
  const seen = new Set();
  for (const source of ['counts', 'diagnostics', 'truth', 'integrity']) {
    for (const r of csv(read(source + '.csv'))) {
      const { page, representation: view, tokenizer: tok } = r, load = integer(r.load, 1);
      requireValid(pages.has(page) && load <= manifest.loads, 'unknown page/load');
      const id = key(page, load, view, tok);
      const unique = key(source, id);
      requireValid(!seen.has(unique), 'duplicate row in ' + source);
      seen.add(unique);
      if (source === 'integrity') byState.set(key(page, load), integrity(r));
      else if (source === 'truth') {
        requireValid(primary.includes(view), 'unexpected truth view');
        if (measuredTruth.includes(view)) byTruth.set(key(page, load, view), content(r));
      } else {
        requireValid(tokenizers.includes(tok) && view &&
          (source === 'counts' ? primary.includes(view) : !primary.includes(view)), 'wrong count table or tokenizer');
        if (!views.includes(view)) continue;
        const value = amount(r);
        if (view === 'html_initial' && value) requireValid(value.meta.sha === manifest.fixturesSha256[pages.get(page).fixture],
          'HTML does not match fixture');
        byCell.set(id, value);
      }
    }
  }
  return { dir, manifest, files, byCell, byState, byTruth };
}

export function pairedDesign(left, right, vary) {
  const a = left.manifest, b = right.manifest;
  requireValid(left.files['run.json'] !== right.files['run.json'], 'duplicate source run');
  for (const k of ['pages', 'fixturesSha256', 'tokenizers', 'serialisation', 'mcp', 'captureOrder', 'readiness', 'loads',
    'configOtherwise', 'frameScope', 'networkStubs', 'retryPolicy']) {
    requireValid(same(a[k], b[k]), 'unmatched ' + k);
  }
  requireValid(a.engine.product === b.engine.product && same(a.rounds.map(r => r.order), b.rounds.map(r => r.order)),
    'browser version or load order changed');
  const changed = (x, y) => [...new Set([...Object.keys(x), ...Object.keys(y)])].filter(k => !same(x[k], y[k])).sort();
  const settings = changed(a.configOverrides, b.configOverrides);
  requireValid(same(settings, [...vary].sort()) && settings.every(k => /^[a-zA-Z][a-zA-Z0-9._-]*$/.test(k)),
    'changed settings must exactly match --vary');
  const dependencies = changed(a.dependencies, b.dependencies);
  requireValid(dependencies.every(k => /^[a-zA-Z0-9@/._-]+$/.test(k)), 'invalid dependency names');
  return { settings, dependencies };
}
