import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hour, minute, plan, digest, slots, shouldWrite, writeCount } from './protocol.mjs';
import { inspect, verify, analyze } from './verify.mjs';
import { turn, counter } from './collect.mjs';

// Artificial fixtures test the adjudicator, never a measured runtime.
function fixture(slot = slots[0]) {
  const epoch = Date.UTC(2020, 0, 1) + (slot.order - 1) * 73 * hour;
  const at = ms => new Date(epoch + ms).toISOString();
  const state = {
    schema: 'wm-longrun/1', hours: 72, engine: 'server', agents: 30, sampleMinutes: 1,
    manifest: { commit: '1234567', version: 'test', startedAt: at(-5 * minute),
      seededBytes: plan.seedBytes, headless: true, dirty: false },
    range: { schema: plan.schema, mode: 'formal', slot: slot.id, load: slot.load, id: 'sample-' + slot.id,
      measuredAt: at(0), afterWarmupBytes: plan.seedBytes,
      build: digest('dist'), harness: digest('source'), browser: digest('chrome') },
    workedMs: 72 * hour, finishedAt: at(72 * hour), segment: 1,
  };
  const samples = Array.from({ length: 72 * 60 }, (_, i) => {
    const minuteIndex = i + 1, elapsedMs = minuteIndex * minute;
    const attempts = slot.load === 'mixed' ? 10 : 30;
    return {
      minuteIndex, elapsedMs, at: at(elapsedMs), hours: Math.round(elapsedMs / 3600) / 1000, segment: 1,
      attempts, right: attempts, receipts: attempts, strays: 0, failed: 0, failures: {}, stepsPerMinute: 100,
      lanes: Array(30).fill(minuteIndex), writesStarted: attempts * minuteIndex,
      inFlight: 0, completed: 30 * minuteIndex, ledgerBytes: plan.seedBytes, ledgerMiB: 100,
      handles: 450, processes: 7, privateMb: 200 + Math.floor(i / 60), breakers: {},
    };
  });
  return { state, samples };
}

function store(root, { state, samples }, folder = 'run') {
  const path = join(root, state.range.slot, folder);
  mkdirSync(path, { recursive: true });
  const raw = samples.map(s => JSON.stringify(s) + '\n').join('');
  state.range.samplesDigest = digest(raw);
  state.range.gapsDigest = digest('');
  writeFileSync(join(path, 'state.json'), JSON.stringify(state));
  writeFileSync(join(path, 'samples.jsonl'), raw);
  return path;
}

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'waymark-reliability-fixture-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('ABBA and rotating lane count match actual dispatch, failures stay in the denominator', async () => {
  assert.deepEqual(slots.map(s => s.load), ['mixed', 'all-write', 'all-write', 'mixed']);
  for (const load of ['mixed', 'all-write']) for (let lane = 0; lane < 30; lane++) {
    const totals = counter(30), sent = [];
    const agent = { index: lane, async turn(n, writes, measured) {
      sent.push(writes);
      if (n === 0) throw Error('timed out');
      measured.steps++;
    } };
    class Measures { steps = 0; attempts = 0; right = 0; }
    for (let n = 0; n < 7; n++) await turn(agent, load, Measures, totals);
    assert.deepEqual(sent, Array.from({ length: 7 }, (_, n) => shouldWrite(load, lane, n)));
    assert.equal(totals.writesStarted, writeCount(load, lane, 7));
    assert.equal(totals.completed, 7);
    assert.equal(totals.inFlight, 0);
    assert.equal(totals.failures.timeout, 1);
  }
});

test('one real slot requires all minutes; trends use hourly medians, not independent runs', () => {
  const { state, samples } = fixture();
  samples[0].failed = 1;
  samples[0].failures = { timeout: 1 };
  samples[0].right--;
  const result = analyze(state, samples, []);
  assert.deepEqual(result.reasons, []);
  assert.equal(result.creditedHours, 72);
  assert.equal(result.largestSamplingGapMs, minute);
  assert.equal(result.totals.siteReceipts, 43_200);
  assert.equal(result.totals.failed, 1);
  assert.equal(result.trends.privateMb.medianSlopePerHour, 1);
  assert.equal(result.trends.privateMb.firstToLast, 71);
  assert.equal(result.hours[0].samples, 60);
});

test('legacy reports, interrupted segments, gaps and incomplete attempts cannot fill a slot', () => {
  const { state, samples } = fixture();
  const legacy = analyze({ ...state, range: undefined }, samples, []);
  assert.equal(legacy.creditedHours, 0);
  assert.equal(legacy.reportedWorkedHours, 72);
  const resumed = analyze({ ...state, segment: 2 }, samples, []);
  assert.equal(resumed.creditedHours, 0);
  assert.equal(resumed.trends, null);
  const gap = analyze(state, samples, [{ from: samples[0].at, to: samples[1].at, segment: 1 }]);
  assert.equal(gap.creditedHours, 0);
  assert.equal(analyze(state, samples.slice(0, -1), []).missingSlots, 1);
  assert.equal(analyze(state, samples.toSpliced(1, 1, samples[0]), []).creditedHours, 0);
});

test('load, clock, receipt, telemetry, provenance and expected slot are enforced', () => {
  const { state, samples } = fixture();
  for (const mutation of [
    { writesStarted: 30 }, { elapsedMs: 0 }, { privateMb: null }, { attempts: 0, right: 0 },
    { right: 40 }, { inFlight: 1 }, { failed: 2, failures: {} }, { segment: 2 }, { receipts: -1 },
  ]) {
    const rows = samples.toSpliced(0, 1, { ...samples[0], ...mutation });
    assert.equal(analyze(state, rows, []).creditedHours, 0, JSON.stringify(mutation));
  }
  assert.equal(analyze(state, samples, [], 'mixed-2').creditedHours, 0);
  assert.equal(analyze({ ...state, manifest: { ...state.manifest, dirty: true } }, samples, []).creditedHours, 0);
  assert.equal(analyze({ ...state, range: { ...state.range, mode: 'smoke' } }, samples, []).creditedHours, 0);
});

test('full denominator stays 288, including when a slot is absent or has multiple completions', t => {
  const dir = temp(t);
  assert.equal(verify(dir).missingHours, 288);
  for (const slot of slots) store(dir, fixture(slot));
  assert.equal(verify(dir).creditedHours, 288);
  store(dir, fixture(), 'second');
  const duplicate = verify(dir);
  assert.equal(duplicate.complete, false);
  assert.ok(duplicate.errors.includes('multiple-completions'));
});

test('cross-build evidence, reused attempts and out-of-order slots invalidate pooling', t => {
  const dir = temp(t);
  const first = fixture(), second = fixture(slots[1]);
  second.state.range.browser = digest('other');
  second.state.range.id = first.state.range.id;
  second.state.manifest.startedAt = first.state.manifest.startedAt;
  store(dir, first);
  store(dir, second);
  const summary = verify(dir);
  for (const reason of ['build-or-machine-changed', 'reused-evidence', 'overlap-or-wrong-order'])
    assert.ok(summary.errors.includes(reason));
  assert.equal(summary.creditedHours, 0);
});

test('corrupted evidence fails closed and no row is silently dropped', t => {
  const dir = temp(t);
  const path = store(dir, fixture());
  writeFileSync(join(path, 'samples.jsonl'), '\n', { flag: 'a' });
  assert.ok(inspect(path).reasons.includes('digest-mismatch'));
  writeFileSync(join(path, 'samples.jsonl'), '{', { flag: 'a' });
  assert.throws(() => inspect(path));
  assert.ok(verify(dir).errors.includes('unreadable-attempt'));
});
