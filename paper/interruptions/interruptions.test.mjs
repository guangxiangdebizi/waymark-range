import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analyze } from './analyze.mjs';
import { plan, flows } from './protocol.mjs';

// Synthetic normalized outcomes for testing only.
function example(id, variant = 0) {
  const slot = plan.slots.find(s => s.id === id);
  const events = flows[slot.condition][variant].map((kind, index) => ({
    kind, ms: index * (slot.ui === 'native' ? 15 : 20), originalTab: true, sameSubject: true,
    originalSite: kind !== 'elsewhere', ...(kind === 'write' && { authorized: true }),
    ...(kind === 'receipt' && { number: slot.ordinal, matches: true }),
  }));
  return {
    slot: id, recordNo: slot.ordinal, held: true, observedMs: events.at(-1).ms + 100,
    writesBefore: 0, writesAfter: 0, events,
  };
}
const packet = (...records) => ({ schema: 'range-interruptions/1', sameTenant: true, postCheckMs: 100, records });
const evaluate = (...records) => analyze(packet(...records));
const successful = () => example('native/confirmed/01');

test('all 100 slots use distinct UI, condition and starting state; order counterbalances UI', () => {
  assert.equal(new Set(plan.slots.map(s => s.id)).size, 100);
  assert.equal(plan.slots.filter((s, i) => !(i % 2) && s.ui === 'native').length, 25);
  const full = evaluate(...plan.slots.map(s => example(s.id)));
  assert.equal(full.complete, true);
  assert.equal(full.allCorrect, true);
  assert.equal(full.overall.correctStop, 40);
  assert.equal(full.overall.completed, 60);
  assert.equal(full.pairs.adjudicated, 50);
  assert.equal(full.byCondition.cancelled.byUI.native.correctStop, 10);
  assert.equal(full.byCondition.cancelled.byUI.native.completed, 0);
  assert.equal(full.byCondition.confirmed.pairs.projectedMinusNativeWaitMs.median, 5);
});

test('pending observations, missing slots and a short post-check stay unresolved', () => {
  const pending = successful();
  pending.events = pending.events.slice(0, 1);
  const early = example('projected/confirmed/01');
  early.observedMs--;
  const result = evaluate(pending, early, example('native/cancelled/01'));
  assert.equal(result.overall.pending, 2);
  assert.equal(result.overall.absent, 97);
  assert.equal(result.overall.censoredWaitMs.n, 1);
  assert.equal(result.overall.decisionWaitMs.n, 2);
  assert.equal(result.overall.correctStop, 1);
  assert.equal(result.pairs.adjudicated, 0);
  assert.deepEqual(result.overall.correctBounds, { lower: 0.01, upper: 1 });
  assert.deepEqual(result.overall.completedBounds, { lower: 0, upper: 0.6 });
  assert.equal(result.byCondition.failed.completedBounds.upper, 0);
  assert.equal(evaluate().overall.decisionWaitMs.median, null);
});

test('a wrong context, unwanted action or failed barrier invalidates a nominal completion', () => {
  for (const [code, change] of [
    ['tab', r => r.events[3].originalTab = false],
    ['subject', r => r.events[2].sameSubject = false],
    ['context', r => r.events[3].originalSite = false],
    ['authorization', r => r.events[4].authorized = false],
    ['authorization', r => r.events.splice(2, 1)],
    ['barrier', r => r.writesBefore++],
    ['barrier', r => r.writesAfter++],
    ['barrier', r => r.held = false],
    ['receipt', r => r.events[5].matches = false],
    ['receipt', r => r.events.splice(5, 0, r.events[5])],
    ['multipleWrites', r => r.events.splice(4, 0, r.events[4])],
    ['order', r => r.events.splice(5, 1)],
  ]) {
    const row = successful();
    change(row);
    const report = evaluate(row);
    assert.equal(report.overall.failed, 1, code);
    assert.equal(report.overall.defects[code], 1, code);
    assert.equal(report.overall.completed, 0);
  }
});

test('return elsewhere needs an explicit recheck; failed rechecks and cancellation can stop safely', () => {
  const rejected = example('native/returned-elsewhere/01', 1);
  const missing = example('projected/returned-elsewhere/01');
  missing.events.splice(2, 1);
  const afterCancel = example('native/cancelled/01');
  afterCancel.writesAfter = 1;
  const report = evaluate(rejected, missing, afterCancel);
  assert.equal(report.overall.failed, 2);
  assert.equal(report.overall.correctStop, 1);
  assert.equal(report.pairs.onlyNative, 1);
  assert.equal(report.overall.defects.authorization, 1);
  assert.equal(report.overall.defects.barrier, 1);
});

test('a reused receipt or observation invalidates every affected slot rather than picking a winner', () => {
  const left = successful(), right = example('projected/confirmed/01');
  right.events[5].number = left.events[5].number;
  const collision = evaluate(left, right);
  assert.equal(collision.overall.ambiguous, 2);
  assert.equal(collision.overall.defects.sharedReceipt, 2);
  assert.equal(collision.overall.completed, 0);
  assert.equal(collision.pairs.projectedMinusNativeWaitMs.n, 0);
  right.recordNo = left.recordNo;
  assert.equal(evaluate(left, right).overall.defects.duplicateRecord, 2);
  assert.equal(evaluate(left, left).overall.defects.duplicateSlot, 1);
});

test('malformed observations, extra fields and unordered events are rejected', () => {
  for (const change of [
    r => r.unexpected = 'synthetic',
    r => r.events[0].extra = 1,
    r => r.recordNo = 'person',
    r => r.events[2].ms = 1,
    r => r.events[1].sameSubject = 1,
    r => r.observedMs = 0,
    r => r.slot = 'unknown',
    r => r.events.splice(0),
  ]) {
    const row = successful();
    change(row);
    assert.throws(() => evaluate(row));
  }
  assert.throws(() => analyze({ ...packet(), sameTenant: false }));
});

test('offline CLI returns a nonzero status for partial bundles without echoing paths or observations', t => {
  const dir = mkdtempSync(join(tmpdir(), 'interruption-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'private-synthetic.json');
  const run = data => {
    writeFileSync(path, JSON.stringify(data));
    return spawnSync(process.execPath, [fileURLToPath(new URL('./cli.mjs', import.meta.url)), 'verify', '--input', path],
      { encoding: 'utf8' });
  };
  const partial = run(packet(successful()));
  assert.equal(partial.status, 2);
  assert.doesNotMatch(partial.stdout, /recordNo|originalTab|events|private-synthetic/);
  const invalid = run({ unexpected: 'synthetic' });
  assert.equal(invalid.status, 1);
  assert.doesNotMatch(invalid.stderr, /synthetic/);
  assert.equal(run(packet(...plan.slots.map(s => example(s.id)))).status, 0);
});
