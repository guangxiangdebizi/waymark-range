import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scenarios } from '../run.mjs';
import { ARMS } from '../src/arms.mjs';
import { compile, digest, phaseJobs, validateRows } from '../src/campaign-plan.mjs';
import { compare, summarize } from '../src/campaign-report.mjs';
import { run } from '../campaign.mjs';
import plan from '../plans/lifecycle.json' with { type: 'json' };
import pair from '../plans/paired.json' with { type: 'json' };
import { listenForBrowser } from '../src/loopback.mjs';
import { createServer } from 'node:net';
import { EventEmitter } from 'node:events';

test('loopback pages use dynamic ports and skip occupied bindings', async t => {
  const site = createServer();
  await listenForBrowser(site);
  t.after(() => site.close());
  assert.equal(site.address().address, '127.0.0.1');
  assert.ok(site.address().port >= 49152 && site.address().port <= 65535);
  const fake = new EventEmitter(), ports = new Set();
  fake.listen = port => {
    ports.add(port);
    queueMicrotask(() => ports.size === 1 ? fake.emit('error', { code: 'EADDRINUSE' }) : fake.emit('listening'));
  };
  await listenForBrowser(fake);
  assert.equal(ports.size, 2);
});

const all = await scenarios();
const make = config => compile(config, all, ARMS);
const row = (job, ok = true) => ({
  ...job, ok, fingerprint: 'test', checks: [{ ok }], failure: null, ms: 4, metrics: { outcome: 'pending' },
});

test('crosses timing, device, state and preference without multiplying the exact boundary', () => {
  const design = make(plan);
  assert.equal(design.cells.size, (4 * (2 + 1 + 2) * 2) + (6 * 2 * 2 * 3) + 1);
  assert.equal(make(pair).cells.size, 48);
  const jobs = phaseJobs(design, 'baseline');
  assert.deepEqual(jobs, phaseJobs(make(plan), 'baseline'));
  const reordered = { ...plan, suites: Object.fromEntries(Object.entries(plan.suites).reverse()) };
  assert.deepEqual(jobs, phaseJobs(make(reordered), 'baseline'));
  assert.equal(new Set(jobs.map(j => j.key)).size, jobs.length);
  const at = jobs.filter(j => j.scenario.startsWith('timeline/at-'));
  assert.equal(at.length, 8);
  for (const job of at) assert.equal(job.factors.distanceMinutes, 0);
  const testCase = [...design.cells.values()].find(c => c.scenario === 'timeline/before-unchanged'
    && c.factors.distanceMinutes === 10 && c.factors.device === 'phone');
  assert.equal(testCase.fixture.phone, true);
  assert.equal(testCase.fixture.options.offsetMinutes, -10);
  assert.equal(all.find(s => s.id === testCase.scenario).options.offsetMinutes, -1);
  assert.equal(digest({ b: [1], a: 3 }), digest({ a: 3, b: [1] }));
});

test('unknown, duplicate, impossible and contaminated settings fail before launch', () => {
  for (const bad of [
    { holdout: plan.seeds }, { followUp: [23, 23] }, { seeds: [1.1] }, { arms: ['toString'] },
    { followUp: null }, { suites: {} }, { suites: { native: {} } }, { suites: { handoff: { visit: [0] } } },
    { suites: { handoff: { cases: ['timeline/at-repriced'] } } },
    { suites: { timeline: { device: ['phone', 'phone'] } } },
    { suites: { timeline: { deadlineMinutes: [1], distanceMinutes: [2] } } },
    { suites: { handoff: { guidnace: ['auto'] } } },
  ]) assert.throws(() => make({ ...plan, ...bad }));
});

test('a failure selects both arms, never chooses holdout and never rewrites the baseline', () => {
  const design = make(pair);
  const base = phaseJobs(design, 'baseline').map((job, i) => row(job, i !== 0));
  const follow = phaseJobs(design, 'followUp', base);
  assert.equal(follow.length, 2);
  assert.deepEqual(follow.map(j => j.arm).sort(), [...pair.arms].sort());
  for (const j of follow) {
    assert.equal(j.seed, 2);
    assert.deepEqual(j.triggeredBy, [base[0].key]);
    assert.equal(j.cell, base[0].cell);
  }
  assert.deepEqual(phaseJobs(design, 'holdout', base), phaseJobs(design, 'holdout'));
  assert.equal(phaseJobs(design, 'followUp', []).length, 0);
  assert.equal(summarize(design, base.slice(0, 1)).adaptiveDecided, false);
  const rows = [...base, ...follow.map(j => row(j)), ...phaseJobs(design, 'holdout').map(j => row(j))];
  validateRows(design, rows, 'test');
  const summary = summarize(design, rows);
  assert.equal(summary.groups.reduce((sum, g) => sum + g.failedChecks, 0), 1);
  assert.equal(summary.groups.reduce((sum, g) => sum + g.missing, 0), 0);
  for (const invalid of [[...base, base[0]], rows.slice(1), [...base, { ...rows[base.length], triggeredBy: [] }],
    [{ ...base[0], ok: true }], [{ ...base[0], seed: 999 }], [{ ...base[0], metrics: null }],
    [base[0], { ...base[1], failure: 'driver' }]]) {
    assert.throws(() => validateRows(design, invalid, 'test'));
  }
});

test('a matched comparison reports asymmetric omissions and conditional latency', () => {
  const jobs = phaseJobs(make(plan), 'baseline');
  const before = jobs.slice(0, 5).map((j, i) => row(j, i < 3));
  const after = jobs.slice(1, 6).map((j, i) => ({ ...row(j, i === 0 || i === 2), ms: 12 }));
  assert.deepEqual(compare(before, after), {
    matched: 4, onlyPrevious: 1, onlyCurrent: 1, bothPassed: 1, bothFailed: 1,
    regressions: [jobs[2].key], recovered: [jobs[3].key], medianPairedDeltaMs: 8,
  });
  assert.equal(compare([], []).medianPairedDeltaMs, null);
});

test('local run freezes versions, resumes once, rejects damaged evidence and compares a second driver build', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'campaign-'));
  const options = { plan: join(folder, 'plan.json'), out: join(folder, 'first') };
  const config = { ...plan, suites: { handoff: { cases: ['handoff/pending'] } } };
  writeFileSync(options.plan, JSON.stringify(config));
  let version = 'v1', runs = 0;
  const paths = [];
  const drivers = { playwright: {
    part: 'playwright', start: async () => ({ version }), stop: async () => {},
    solve: async (_, job) => { paths.push(job.folder); runs++; throw Error('fixture failure'); },
  } };
  assert.deepEqual(await run(options, drivers), { failed: 3, total: 3 });
  const file = join(options.out, 'results.jsonl');
  const old = readFileSync(file, 'utf8');
  const records = old.trimEnd().split('\n').map(s => JSON.parse(s));
  assert.deepEqual(records.map(r => r.phase), ['baseline', 'followUp', 'holdout']);
  assert.ok(records.every(r => r.failure === 'driver'));
  await run(options, drivers);
  assert.equal(runs, 3);
  assert.equal(readFileSync(file, 'utf8'), old);
  writeFileSync(file, old.slice(0, old.indexOf('\n') + 1));
  await run(options, drivers);
  assert.equal(runs, 5);
  assert.notEqual(paths[1], paths[3]);
  assert.notEqual(paths[2], paths[4]);
  version = 'v2';
  await assert.rejects(run(options, drivers), /Incompatible/);
  const next = { ...options, out: join(folder, 'second'), compare: options.out };
  await run(next, drivers);
  const summary = JSON.parse(readFileSync(join(next.out, 'summary.json'), 'utf8'));
  assert.equal(summary.reference.count, 3);
  assert.notEqual(summary.reference.evidence, summary.evidence);
  assert.ok(summary.groups.every(g => g.comparison.matched === 1 && g.errors.driver === 1));
  writeFileSync(join(next.out, 'results.jsonl'), old.slice(0, -3));
  await assert.rejects(run(next, drivers), /Incomplete result line/);
  assert.equal(runs, 8);
});
