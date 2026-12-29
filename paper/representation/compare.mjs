import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual as same, parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { key, loadRun, pairedDesign, measuredTruth, requireValid, sha, tokenizers, views } from './input.mjs';
import { loadCounter } from './recount.mjs';

const sum = xs => xs.reduce((a, b) => a + b, 0);
const mean = xs => xs.length ? sum(xs) / xs.length : null;
const reduction = (a, b) => b ? 1 - a / b : null;
const source = ({ manifest: m, files }) => ({
  version: m.version, commit: m.commit, startedAt: m.startedAt, endedAt: m.endedAt, files,
  settingsDigest: sha(JSON.stringify(m.configOverrides)),
});

// A page enters every column on both sides, or none. Never silently pair different reloads.
function checkCell(run, page, load) {
  const state = run.byState.get(key(page, load));
  if (!state) return 'state';
  for (const view of views) {
    const rows = tokenizers.map(t => run.byCell.get(key(page, load, view, t)));
    if (rows.some(r => !r)) return view;
    requireValid(same(rows[0].meta, rows[1].meta), 'tokenizers describe different payloads');
  }
  for (const view of measuredTruth) if (!run.byTruth.get(key(page, load, view))) return 'truth-' + view;
  for (const tok of tokenizers) {
    const get = view => run.byCell.get(key(page, load, view, tok));
    const full = get('l0_snapshot'), plus = get('l0_plus_reads');
    if (plus.meta.parts > 1 && !state.readsChecked) return 'read-status';
    requireValid(plus.tokens >= full.tokens && (plus.meta.parts !== 1 || same(full, plus)),
      'inconsistent read accounting');
  }
  return 'ok';
}

function pageRow([left, right], page, loads, tokenizer, view) {
  const tokens = (run, name) => mean(loads.map(i => run.byCell.get(key(page, i, name, tokenizer)).tokens));
  const html = tokens(left, 'html_initial');
  const baseline = tokens(left, view), candidate = tokens(right, view);
  return { tokenizer, view, page, loads: loads.length, html, baseline, candidate,
    delta: candidate - baseline, baselineVsHtml: reduction(baseline, html), candidateVsHtml: reduction(candidate, html) };
}

function statistics(rows, tokenizer, view) {
  const total = k => rows.length ? sum(rows.map(r => r[k])) : null;
  const html = total('html'), baseline = total('baseline'), candidate = total('candidate');
  const baseEqual = mean(rows.map(r => r.baselineVsHtml)), nextEqual = mean(rows.map(r => r.candidateVsHtml));
  return {
    tokenizer, view, pages: rows.length, html, baseline, candidate,
    baselineEqualPageReduction: baseEqual, candidateEqualPageReduction: nextEqual,
    changePercentagePoints: rows.length ? (nextEqual - baseEqual) * 100 : null,
    baselinePooledReduction: reduction(baseline, html), candidatePooledReduction: reduction(candidate, html),
    pooledCandidateVsBaseline: reduction(candidate, baseline),
    smaller: rows.filter(r => r.delta < 0).length, larger: rows.filter(r => r.delta > 0).length,
    tied: rows.filter(r => r.delta === 0).length,
  };
}

function preservation(run, pages, loads, view) {
  const perLoad = loads.map(load => {
    const rows = pages.map(page => run.byTruth.get(key(page, load, view)));
    const total = k => rows.length ? sum(rows.map(r => r[k])) : null;
    return { load, factsRetained: total('facts'), factsTotal: total('factTotal'),
      targetsOperable: total('targets'), targetsTotal: total('targetTotal') };
  });
  return { view, perLoad };
}

export function compare(left, right, { vary = [], counter } = {}) {
  const changed = pairedDesign(left, right, vary);
  const runs = [left, right], planned = left.manifest.pages;
  const loads = left.manifest.rounds.map(r => r.load);
  const used = [], coverage = [], pages = [], comparisons = [];
  let recounted = 0;
  for (const { page, fixture } of planned) {
    let complete = true, totals;
    const fixedHTML = new Map();
    for (const load of loads) {
      const [baseline, candidate] = runs.map(run => checkCell(run, page, load));
      const [a, b] = runs.map(run => run.byState.get(key(page, load)));
      coverage.push({ page, load, baseline, candidate, baselineRetries: a?.retries ?? null, candidateRetries: b?.retries ?? null });
      if (baseline !== 'ok' || candidate !== 'ok') { complete = false; continue; }
      requireValid(a.viewport === b.viewport && a.scroll === b.scroll, 'different viewport or scroll');
      for (const tok of tokenizers) {
        const cell = view => runs.map(run => run.byCell.get(key(page, load, view, tok)));
        const [html1, html2] = cell('html_initial');
        const [plus1, plus2] = cell('l0_plus_reads');
        if (!fixedHTML.has(tok)) fixedHTML.set(tok, html1);
        requireValid(same(html1, html2) && same(html1, fixedHTML.get(tok)), 'different HTML baseline');
        requireValid(plus1.meta.parts === plus2.meta.parts, 'inconsistent read schedule');
      }
      for (const run of runs) {
        for (const view of measuredTruth) {
          const { factTotal, targetTotal } = run.byTruth.get(key(page, load, view));
          totals ??= { factTotal, targetTotal };
          requireValid(same(totals, { factTotal, targetTotal }), 'truth denominators changed');
        }
        if (counter) recounted += counter(run, page, fixture, load);
      }
    }
    if (complete) used.push(page);
  }
  for (const tok of tokenizers) for (const view of views.slice(1)) {
    const block = used.map(page => pageRow(runs, page, loads, tok, view));
    pages.push(...block);
    comparisons.push(statistics(block, tok, view));
  }
  const truth = run => measuredTruth.map(view => preservation(run, used, loads, view));
  const summary = {
    schema: 'waymark-e1-comparison/1', complete: used.length === planned.length,
    measurement: 'local tokenizer counts, not API usage or cost',
    plannedPages: planned.length, pairedPages: used.length, pairedLoads: used.length * loads.length,
    engine: left.manifest.engine.product,
    tokenizer: { implementation: left.manifest.tokenizers.implementation, version: left.manifest.tokenizers.version,
      rankDigests: Object.fromEntries(tokenizers.map(k => [k, left.manifest.tokenizers.ranks[k].sha256])) },
    baseline: source(left), candidate: source(right), changed, recounted,
    excludedPages: planned.map(p => p.page).filter(p => !used.includes(p)),
    comparisons, truth: { baseline: truth(left), candidate: truth(right) },
  };
  return { summary, pages, comparisons, coverage };
}

function asCsv(rows, cols) {
  // Fields are fixed enums, validated fixture identifiers, numbers or nulls.
  return [cols.join(','), ...rows.map(r => cols.map(k => r[k] ?? '').join(','))].join('\n') + '\n';
}

export async function run({ baseline, candidate, out, recount, vary = '' }) {
  requireValid(baseline && candidate && out, 'use --baseline DIR --candidate DIR --out NEW_DIR [--recount CHECKOUT] [--vary KEY,...]');
  requireValid(!existsSync(out), 'output directory must be new');
  const a = loadRun(baseline), b = loadRun(candidate);
  const counter = recount && await loadCounter(recount, a.manifest.tokenizers);
  const result = compare(a, b, { counter, vary: vary ? vary.split(',') : [] });
  const { summary, pages, comparisons, coverage } = result;
  const files = {
    'pages.csv': asCsv(pages, ['tokenizer', 'view', 'page', 'loads', 'html', 'baseline', 'candidate', 'delta', 'baselineVsHtml', 'candidateVsHtml']),
    'comparisons.csv': asCsv(comparisons, Object.keys(comparisons[0])),
    'coverage.csv': asCsv(coverage, Object.keys(coverage[0])),
  };
  mkdirSync(out);
  for (const [name, contents] of Object.entries(files)) writeFileSync(join(out, name), contents, { flag: 'wx' });
  writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n', { flag: 'wx' });
  return summary;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const { values } = parseArgs({ options: Object.fromEntries(
      ['baseline', 'candidate', 'out', 'recount', 'vary'].map(k => [k, { type: 'string' }])) });
    const summary = await run(values);
    console.log(JSON.stringify({ complete: summary.complete, paired: summary.pairedPages, planned: summary.plannedPages,
      recounted: summary.recounted }));
    if (!summary.complete) process.exitCode = 2;
  } catch (err) {
    console.error(err.message?.startsWith('E1: ') ? err.message : 'E1: cannot read, verify or write benchmark files');
    process.exitCode = 1;
  }
}
