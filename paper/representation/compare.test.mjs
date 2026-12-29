import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compare, run } from './compare.mjs';
import { csv, key, loadRun, sha, tokenizers } from './input.mjs';

function synthetic(folder, version) {
  mkdirSync(folder);
  const pages = ['small', 'large'].map(page => ({ page, fixture: page + '.html' }));
  const fixturesSha256 = Object.fromEntries(pages.map(p => [p.fixture, sha(p.page)]));
  const loads = 2;
  const rounds = [1, 2].map(load => ({ load, order: ['small', 'large'], product: 'mock' }));
  const dependencies = { 'js-tiktoken': '1.0.21' };
  const shared = { loads, rounds, pages, fixturesSha256, serialisation: { truth: 'truth-rules/1' },
    tokenizers: { implementation: 'js-tiktoken', version: '1.0.21', ranks: Object.fromEntries(
      tokenizers.map(t => [t, { sha256: sha(t) }])) },
    configOverrides: { mode: 1 }, mcp: 'local', readiness: 'ready', captureOrder: ['view'],
    startedAt: '2026-01-01T00:00:00Z', endedAt: '2026-01-01T00:01:00Z' };
  const commit = sha(version).slice(0, 40), browser = { product: 'mock' };
  const write = (name, body) => writeFileSync(join(folder, name), body);
  write('manifest.json', JSON.stringify({ ...shared, version, commit, dirty: false, dependencies, engine: browser,
    counts: { rows: 48, expected: 48 }, analysedWith: { commit, dirtyFiles: 0 } }));
  write('run.json', JSON.stringify({ ...shared, browser, provenance: { dependencies, dirty: false,
    waymarkVersion: version, commit } }));
  const columns = 'page,load,representation,tokenizer,tokens,parts,chars,utf8_bytes,sha256,missing_reason';
  const counts = [columns], diagnostics = [columns];
  const truth = ['page,load,representation,facts_retained,facts_total,targets_operable,targets_total,missing_reason'];
  const integrity = ['page,load,failed_attempts_before,page_state_unchanged,viewport,scroll,subresources,read_truncated,errors'];
  for (const { page } of pages) for (const { load } of rounds) {
    integrity.push([page, load, 0, 'true', '800x600@1', '"0,0"', '0', 'false', ''].join(','));
    const html = page === 'small' ? 10 : 90;
    const full = version === '1.0.0' ? html : page === 'small' ? 20 : 45;
    const views = { html_initial: html, dom_rendered: html, ax_full_cleaned: html, py_cleaned_tree_historical: html,
      l0_snapshot: full, l0_plus_reads: full + load, l0_text_field: 4 };
    for (const [view, value] of Object.entries(views)) {
      const primary = view !== 'l0_text_field';
      if (primary) truth.push([page, load, view, view === 'l0_plus_reads' ? 2 : 1, 2, 1, 1, ''].join(','));
      for (const tok of tokenizers) {
        (primary ? counts : diagnostics).push([page, load, view, tok, value, view === 'l0_plus_reads' ? 2 : 1,
          value, value, sha(view === 'html_initial' ? page : view), ''].join(','));
      }
    }
  }
  for (const [name, values] of Object.entries({ counts, diagnostics, truth, integrity })) write(name + '.csv', values.join('\r\n') + '\r\n');
}

function sample(t) {
  const temp = mkdtempSync(join(tmpdir(), 'representation-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const baseline = join(temp, 'a'), candidate = join(temp, 'b'), out = join(temp, 'report');
  synthetic(baseline, '1.0.0');
  synthetic(candidate, '1.1.0');
  return { baseline, candidate, out, a: loadRun(baseline), b: loadRun(candidate) };
}

test('per-page and pooled effects can reverse sign; never count reloads as pages', t => {
  const { a, b } = sample(t);
  const { summary, comparisons } = compare(a, b);
  assert.equal(summary.complete, true);
  assert.equal(summary.pairedPages, 2);
  assert.equal(summary.pairedLoads, 4);
  const full = comparisons.find(r => r.view === 'l0_snapshot');
  assert.equal(full.candidateEqualPageReduction, -0.25);
  assert.equal(full.candidatePooledReduction, 0.35);
  assert.equal(full.smaller, 1);
  assert.equal(full.larger, 1);
  assert.equal(comparisons.find(r => r.view === 'l0_plus_reads').candidate, 68);
  assert.deepEqual(summary.truth.candidate[0].perLoad.map(r => r.factsTotal), [4, 4]);
});

test('one missing side or state excludes the entire page across views and tokenizers', t => {
  const { a, b } = sample(t);
  b.byCell.delete(key('large', 2, 'l0_text_field', 'o200k_base'));
  let output = compare(a, b);
  assert.deepEqual(output.summary.excludedPages, ['large']);
  assert.equal(output.summary.complete, false);
  assert.equal(output.coverage.at(-1).candidate, 'l0_text_field');
  assert.ok(output.pages.every(row => row.page === 'small'));
  a.byState.delete('small/1');
  output = compare(a, b);
  assert.equal(output.summary.pairedPages, 0);
  assert.ok(output.comparisons.every(r => r.baselinePooledReduction === null && r.changePercentagePoints === null));
});

test('an unverified multipart read does not silently count as complete', t => {
  const { a, b } = sample(t);
  b.byState.get('small/1').readsChecked = false;
  const { coverage, summary } = compare(a, b);
  assert.equal(summary.complete, false);
  assert.equal(coverage[0].candidate, 'read-status');
  assert.deepEqual(summary.excludedPages, ['small']);
});

test('known settings contrasts are explicit and named, not silent', t => {
  const { a, b } = sample(t);
  b.manifest.configOverrides.mode++;
  assert.throws(() => compare(a, b), /--vary/);
  assert.deepEqual(compare(a, b, { vary: ['mode'] }).summary.changed.settings, ['mode']);
  b.manifest.tokenizers.ranks.cl100k_base.sha256 = sha('other');
  assert.throws(() => compare(a, b, { vary: ['mode'] }), /tokenizers/);
});

test('build identity, HTML, schedule and observed viewport must match the protocol', t => {
  const { a, b } = sample(t);
  assert.throws(() => compare(a, a), /duplicate source/);
  const alter = fn => { const changed = structuredClone(b); fn(changed); return () => compare(a, changed); };
  assert.throws(alter(x => x.manifest.rounds[0].order.reverse()), /order/);
  assert.throws(alter(x => x.manifest.fixturesSha256['small.html'] = sha('other')), /fixtures/);
  assert.throws(alter(x => x.byState.get('small/1').viewport = 'different'), /viewport/);
  assert.throws(alter(x => x.byCell.get('small/1/html_initial/o200k_base').tokens++), /HTML/);
  assert.throws(alter(x => x.byTruth.get('small/1/l0_snapshot').factTotal++), /truth/);
  assert.throws(alter(x => x.byCell.get('large/2/l0_snapshot/o200k_base').meta.sha = sha('other')), /payloads/);
});

test('reject duplicate cells, shifted run metadata and invalid numbers at ingestion', t => {
  const { baseline, candidate } = sample(t);
  const file = join(baseline, 'counts.csv');
  const original = readFileSync(file, 'utf8');
  appendFileSync(file, original.split('\r\n')[1] + '\r\n');
  assert.throws(() => loadRun(baseline), /duplicate/);
  writeFileSync(file, original.replace('cl100k_base,10,', 'cl100k_base,-1,'));
  assert.throws(() => loadRun(baseline), /numeric/);
  const meta = join(candidate, 'run.json');
  const run = JSON.parse(readFileSync(meta));
  run.provenance.waymarkVersion = 'other';
  writeFileSync(meta, JSON.stringify(run));
  assert.throws(() => loadRun(candidate), /matching/);
});

test('quoted evidence stays private in exports; never overwrite reports', async t => {
  assert.deepEqual(csv('a,b\r\n1,"alpha,\r\n""beta"""\r\n'), [{ a: '1', b: 'alpha,\n"beta"' }]);
  assert.throws(() => csv('a,b\n1,"'), /CSV/);
  const { baseline, candidate, out } = sample(t);
  const file = join(candidate, 'integrity.csv');
  writeFileSync(file, readFileSync(file, 'utf8').replace('false,\r\n', 'false,"PRIVATE, example"\r\n'));
  const result = await run({ baseline, candidate, out });
  assert.equal(result.complete, false);
  for (const name of ['summary.json', 'comparisons.csv', 'coverage.csv', 'pages.csv']) {
    const text = readFileSync(join(out, name), 'utf8');
    assert.ok(!text.includes('PRIVATE') && !text.includes(candidate));
  }
  await assert.rejects(run({ baseline, candidate, out }), /new/);
});
