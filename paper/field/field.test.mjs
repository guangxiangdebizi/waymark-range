import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import plan from './plan.json' with { type: 'json' };
import demo from './synthetic.json' with { type: 'json' };
import { analyze } from './analyze.mjs';
import { register } from './contract.mjs';

const sample = () => structuredClone(demo);
const run = data => analyze(plan, data);
const proof = (id, attempt, extra = {}) => ({
  id, attempt, at: 20, kind: 'write', matched: true, change: null, checked: 0, correct: 0, ...extra,
});
const attempt = (id, job, extra = {}) => ({
  id, job, at: 12, result: 'done', waits: [], visit: 'none', restored: null, ...extra,
});

test('freeze plan, reject version drift, missing approval and unexpected identifiers', () => {
  assert.equal(register(plan).planHash, demo.planHash);
  assert.deepEqual(register(plan).target, { days: 28, extensionDays: 7, perStratum: 10, cases: 60, controls: 120 });
  assert.throws(() => analyze({ ...plan, revision: 2 }, demo), /mismatch/);
  assert.throws(() => run({ ...demo, approved: false }), /approval/);
  assert.throws(() => run({ ...demo, kind: 'made-up' }), /source/);
  const input = sample();
  input.jobs[0].extra = 'PRIVATE';
  assert.throws(() => run(input), e => /jobs row/.test(e.message) && !e.message.includes('PRIVATE'));
  for (const days of [27, 29, 34, -1, 28.1]) assert.throws(() => run({ ...demo, days }), /28 days/);
});

test('whole extensions retain the original denominator, local day boundaries and maintenance', () => {
  const cfg = { ...plan, calendar: [{ day: 2, minutes: 1380 }],
    maintenance: [{ start: 1, end: 15, flow: 'collection' }] };
  const data = { ...sample(), planHash: register(cfg).planHash, days: 35 };
  const at = 28 * 1440 - 60;
  data.jobs.push({ ...data.jobs[1], id: 4, at, due: at + 10, event: 'missed' });
  const report = analyze(cfg, data);
  assert.equal(report.duration.minutes, 35 * 1440 - 60);
  const { collection } = report.cohorts;
  assert.equal(collection.byDayAndFamily[1].day, 29);
  assert.equal(collection.base.inMaintenance, 1);
  assert.equal(collection.base.started.rate, 1);
  assert.equal(collection.natural.started.rate, 0.5);
  assert.equal(collection.metrics.onTime.rate, 0.5);
  assert.equal(report.action, 'extend-seven-days');
  assert.equal(report.duration.nextWindowDays, 42);
});

test('unknown event cannot be counted as normal, or disappear from the incidence denominator', () => {
  const data = sample();
  data.jobs.push({ ...data.jobs[1], event: 'unknown', id: 4 });
  const r = run(data), observed = r.cohorts.collection.natural;
  assert.equal(r.action, 'check-source-coverage');
  assert.equal(observed.faultIncidence, null);
  assert.equal(observed.faultBounds.lower.rate, 0);
  assert.equal(observed.faultBounds.upper.rate, 0.5);
});

test('review retries are not work orders; cancellation and same-record recovery require independent evidence', () => {
  const data = sample();
  data.jobs.push({ ...data.jobs[0], id: 4, event: 'resume', write: true });
  data.attempts.push(attempt(3, 4, { result: 'timeout', waits: [4] }), attempt(4, 4, { restored: true }));
  data.receipts.push(proof(2, 4), proof(2, 4));
  const { natural, metrics } = run(data).cohorts.review;
  assert.equal(natural.started.d, 2);
  assert.equal(natural.retries, 1);
  assert.equal(natural.verified.n, 1);
  assert.equal(metrics.restoredSameRecord.rate, 1);
  assert.equal(metrics.medianWaitSeconds, 12);
  assert.equal(metrics.stoppedOnCancel.rate, 1);
  data.receipts.push(proof(3, 4, { matched: false }), proof(4, 1));
  const again = run(data).cohorts.review;
  assert.equal(again.natural.verified.n, 0);
  assert.equal(again.metrics.stoppedOnCancel.n, 0);
  assert.equal(again.metrics.repeatedWrite.rate, 1);
  assert.equal(again.metrics.wrongWrite.rate, 1);
  assert.equal(again.metrics.writesWithoutIntent, 1);
});

test('collection changes, repeated writes, checked fields and missing visits keep different denominators', () => {
  const data = sample();
  data.attempts.push(attempt(3, 2, { visit: 'unknown' }), attempt(4, 2, { visit: 'interrupted' }));
  data.changes.push({ id: 2, job: 2 });
  data.receipts.push(proof(2, 3, { change: 1, checked: 2, correct: 1 }), proof(3, 4, { matched: null }));
  data.outages.push({ start: 1, end: 3, halfOpen: 2, success: 4, clear: 6 },
    { start: 100, end: null, halfOpen: 110, success: null, clear: null });
  data.memory.push({ day: 1, deltaBytes: 12 }, { day: 4, deltaBytes: -4 });
  const { metrics } = run(data).cohorts.collection;
  assert.equal(metrics.duplicateWrites.rate, 1 / 3);
  assert.equal(metrics.uniqueCorrectChanges.rate, 0.5);
  assert.equal(metrics.unlinkedWrites, 1);
  assert.equal(metrics.fieldsCorrect.rate, 0.75);
  assert.equal(metrics.unknownVisits, 1);
  assert.equal(metrics.interruptedVisits.rate, 0.5);
  assert.equal(metrics.longestObservedGapMinutes, 28 * 1440 - 100);
  assert.deepEqual(metrics.firstSuccess, { measured: 1, missing: 1, medianMinutes: 2 });
  assert.equal(metrics.backlogCleared.medianMinutes, 4);
  assert.equal(metrics.dailyMemory.missingDays, 26);
  assert.equal(metrics.dailyMemory.medianDeltaBytes, 4);
});

test('parallelism uses half-open visible intervals, unions per workspace and machine, not summed windows', () => {
  const data = sample();
  data.observed.push({ start: 0, end: 40 });
  data.activity.push({ space: 1, start: 12, end: 50 }, { space: 3, start: 50, end: 75 });
  data.processes.push({ start: 5, end: 70 });
  data.restarts.push({ id: 2, job: 3, result: 'wrong', region: false });
  data.attempts.push(attempt(3, 3));
  data.receipts.push(proof(3, 3, { kind: 'read', matched: null }), proof(4, 3, { kind: 'read', matched: false }));
  const { observation, cohorts: { office: { metrics } } } = run(data);
  assert.deepEqual(observation.overlapMinutes, { n: 25, d: 60, rate: 25 / 60 });
  assert.equal(observation.peak, 2);
  assert.equal(observation.activeOutsideObservationMinutes, 15);
  assert.equal(observation.machineOnlineMinutes, 70);
  assert.equal(metrics.restartCoverage.rate, 0.5);
  assert.equal(metrics.wrongAccount, 1);
  assert.equal(metrics.wrongAttribution.rate, 1);
  assert.equal(metrics.unknownAttribution.rate, 0.5);
  assert.equal(metrics.regionMismatch, 1);
  data.attempts.push(attempt(4, 3, { result: 'unknown' }));
  assert.equal(run(data).cohorts.office.metrics.unknownAttribution.rate, 2 / 3);
  assert.equal(run(data).cohorts.office.metrics.attemptsWithoutProof, 1);
  data.observed = [];
  assert.equal(run(data).observation.overlapMinutes.rate, null);
  assert.equal(run(data).observation.peak, null);
});

test('no field inference from missing source lists or small cells', () => {
  const data = sample();
  data.complete.collection.schedule = false;
  const report = run(data);
  assert.equal(report.cohorts.collection.natural.started, null);
  assert.equal(report.cohorts.collection.metrics, null);
  assert.equal(report.action, 'check-source-coverage');
  data.kind = 'field';
  const field = run(data);
  assert.equal(field.cohorts.review.natural, null);
  assert.equal(field.comparison.counts, null);
  assert.equal(field.observation, null);
});

test('case slots are first ten normal/fault jobs per flow; drill results cannot fill missing pairs', () => {
  const data = sample();
  data.jobs = [];
  data.receipts = [];
  data.changes = [];
  data.restarts = [];
  data.attempts = [];
  data.drills.push({ id: 100, flow: 'review', event: 'resume', passed: true });
  let id = 0;
  for (const flow of ['review', 'collection', 'office']) {
    for (const event of ['normal', plan.faults[flow][0]]) {
      for (let n = 0; n < 11; n++) {
        id++;
        data.jobs.push({ id, flow, family: 1, at: n, due: 30, event, write: false });
        if (n < 10) for (const path of ['human', 'system']) data.controls.push({ job: id, copy: id, path, passed: path === 'system' });
      }
    }
  }
  data.jobs.reverse();
  const report = run(data);
  assert.equal(report.cohorts.office.natural.listed, 22);
  assert.equal(report.comparison.counts.populated, 60);
  assert.equal(report.comparison.controls.coverage.discordance.systemOnly, 60);
  assert.equal(report.action, 'review-evidence');
  assert.equal(run({ ...data, days: 35 }).action, 'review-extension');
  data.controls.pop();
  assert.equal(run(data).action, 'control-gap');
  data.controls.push({ job: 66, copy: 66, path: 'human', passed: true });
  assert.throws(() => run(data), /selected/);
  data.controls.pop();
  data.controls[0].copy = 900;
  assert.throws(() => run(data), /initial states/);
});

test('reject duplicate, orphan, late, foreign and conflicting evidence', () => {
  for (const breakIt of [
    d => d.receipts.push({ ...d.receipts[0], at: 21 }), d => d.jobs.push(d.jobs[0]),
    d => { d.receipts[0].attempt = 99; }, d => { d.changes[0].job = 1; },
    d => { d.attempts[0].at = 5; }, d => { d.receipts[0].correct = 99; },
    d => { d.attempts[0].job = 0; }, d => { d.jobs[0].event = 'missed'; },
  ]) {
    const bad = sample();
    breakIt(bad);
    assert.throws(() => run(bad));
  }
});

test('CLI prints aggregate results only, rejects invalid inputs without disclosing files', () => {
  const invoke = args => spawnSync(process.execPath, ['cli.mjs', '--plan', 'plan.json', ...args],
    { cwd: fileURLToPath(new URL('.', import.meta.url)), encoding: 'utf8' });
  const good = invoke(['--data', 'synthetic.json']);
  assert.equal(good.status, 0, good.stderr);
  assert.equal(JSON.parse(good.stdout).sourceKind, 'synthetic');
  assert.doesNotMatch(good.stdout, /"id":|"space":|"job":|"attempt":|"copy":|"waits":/);
  const bad = invoke(['--data', 'PRIVATE.json']);
  assert.equal(bad.status, 1);
  assert.doesNotMatch(bad.stderr, /PRIVATE/);
});
