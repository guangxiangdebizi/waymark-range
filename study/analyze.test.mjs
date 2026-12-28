import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from './analyze.mjs';
import { Study } from './protocol.mjs';

function fixture(options = {}) {
  let now = 0;
  const study = new Study({
    language: 'en', visits: 2, order: 'alternate-visual', policy: 'fixed', seconds: 0, ...options,
  }, true, () => now);
  const trial = (outcome, ms, changes = []) => {
    study.begin();
    for (const name of changes) study.change(name);
    now += ms;
    study.finish(outcome);
  };
  return { study, trial, report: () => analyze([study.summary()]).groups[0] };
}

test('pending is a known assignment but not a final mode or an answered trial', () => {
  const { study, trial, report } = fixture();
  assert.equal(report().totals.correctPerStart, null);
  assert.equal(report().totals.accuracyAmongAnswers, null);
  trial('correct', 200);
  study.begin();
  study.change('mode');
  const group = report();
  assert.equal(group.totals.planned, 4);
  assert.equal(group.totals.started, 2);
  assert.equal(group.totals.pending, 1);
  assert.equal(group.totals.ended, 1);
  assert.equal(group.totals.unstarted, 2);
  assert.equal(group.totals.accuracyAmongAnswers, 1);
  assert.equal(group.totals.correctPerStart, 0.5);
  assert.equal(group.totals.correctPerStartIfAllPendingCorrect, 1);
  assert.equal(group.byPlannedMode.text.pending, 1);
  assert.equal(group.byPosition[2].pending, 1);
  assert.equal(group.byFinalMode.visual.ended, 1);
  assert.equal(group.byFinalMode.text.ended, 0);
  assert.equal(group.rounds.startedWithoutBothEnded, 1);
  assert.equal(group.rounds.byAssignment.accuracyVisualMinusText, null);
  assert.equal(group.rounds.byAssignment.medianElapsedVisualMinusTextMs, null);
});

test('round trends retain unreached snapshots and report only observed exposure', () => {
  const early = fixture(), later = fixture();
  early.trial('cancelled', 30);
  later.trial('correct', 500);
  later.trial('skipped', 60);
  later.study.begin();
  const [first, second] = analyze([early.study.summary(), later.study.summary()]).groups[0].byRound;
  assert.equal(first.reached, 2);
  assert.equal(first.byPlannedMode.visual.answered, 1);
  assert.equal(first.byAssignment.bothAnswered, 0);
  assert.equal(second.reached, 1);
  assert.equal(second.unreached, 1);
  assert.equal(second.byPlannedMode.visual.unstarted, 2);
  assert.equal(second.byPlannedMode.text.pending, 1);
  assert.equal(second.byPlannedMode.text.unstarted, 1);
});

test('skip, timeout, cancellation, withdrawal and missing effort have different meanings', () => {
  const { study, trial, report } = fixture({ seconds: 1 });
  trial('skipped', 30);
  trial('timeout', 1234);
  study.begin();
  study.stop();
  const group = report();
  assert.equal(group.states.stopped, 1);
  assert.equal(group.totals.skipped, 1);
  assert.equal(group.totals.timeout, 1);
  assert.equal(group.totals.cancelled, 1);
  assert.equal(group.totals.answered, 0);
  assert.equal(group.totals.accuracyAmongAnswers, null);
  assert.equal(group.totals.effort.unspecified, 3);
  assert.equal(group.rounds.byAssignment.bothEnded, 1);
  assert.equal(group.rounds.byAssignment.bothAnswered, 0);
  assert.equal(group.withdrawn, null);
  assert.equal(group.participants, null);
  study.withdraw();
  assert.equal(report().totals.started, 0);
  assert.equal(report().withdrawn, null);
});

test('pair by assigned mode even with reversed order, keep switchbacks and guidance overrides separate', () => {
  const { study, trial, report } = fixture({ policy: 'adaptive' });
  trial('correct', 600, ['mode', 'guidance']);
  study.rate('moderate');
  trial('incorrect', 200, ['mode', 'mode']);
  trial('correct', 500, ['guidance', 'guidance']);
  trial('incorrect', 300);
  const group = report();
  assert.deepEqual(group.formatSwitches, { never: 2, endedDifferent: 1, changedBack: 1 });
  assert.deepEqual(group.guidanceOverrides, { never: 2, endedDifferent: 1, changedBack: 1 });
  assert.equal(group.byAssignedGuidance.on.ended, 1);
  assert.equal(group.byFinalGuidance.on.ended, 2);
  assert.equal(group.byPlannedMode.visual.correct, 1);
  assert.equal(group.byFinalMode.visual.correct, 0);
  assert.equal(group.byFinalMode.text.effort.moderate, 1);
  const { byAssignment, visualFirst, textFirst, noSwitchOrOverrideSameGuidance } = group.rounds;
  assert.equal(byAssignment.bothAnswered, 2);
  assert.equal(byAssignment.onlyVisualCorrect, 1);
  assert.equal(byAssignment.onlyTextCorrect, 1);
  assert.equal(byAssignment.accuracyVisualMinusText, 0);
  assert.equal(byAssignment.medianElapsedVisualMinusTextMs, 100);
  assert.equal(visualFirst.accuracyVisualMinusText, 1);
  assert.equal(textFirst.accuracyVisualMinusText, -1);
  assert.equal(noSwitchOrOverrideSameGuidance.bothAnswered, 0);
});

test('aggregation never makes a pair across snapshots; domain and order stay separate', () => {
  const base = fixture();
  base.trial('correct', 1);
  const inputs = [base.study.summary()];
  for (const settings of [{}, { seconds: 20 }, { language: 'zh' }, { order: 'text' }, { policy: 'adaptive' }, { visits: 1 }]) {
    const { study, trial } = fixture(settings);
    trial('incorrect', 99);
    inputs.push(study.summary());
  }
  const { groups } = analyze(inputs);
  assert.equal(groups.length, 6);
  assert.equal(groups[0].snapshots, 2);
  assert.equal(groups[0].rounds.started, 2);
  assert.equal(groups[0].rounds.byAssignment.bothEnded, 0);
  assert.equal(groups[0].rounds.byAssignment.accuracyVisualMinusText, null);
  assert.equal(groups[0].totals.answered, 2);
});

test('canonical duplicates do not inflate totals; possible overlapping exports reject instead of merging', () => {
  const { study, trial } = fixture();
  trial('correct', 155);
  const first = study.summary(), copy = structuredClone(first);
  copy.protocol = Object.fromEntries(Object.entries(copy.protocol).reverse());
  copy.trials[0] = Object.fromEntries(Object.entries(copy.trials[0]).reverse());
  const result = analyze([first, copy, first]);
  assert.equal(result.duplicateSnapshotsExcluded, 2);
  assert.equal(result.distinctSnapshots, 1);
  assert.equal(result.groups[0].totals.started, 1);
  study.rate('light');
  assert.throws(() => analyze([first, study.summary()]), /overlapping/);
  trial('correct', 200);
  assert.throws(() => analyze([study.summary(), first]), /overlapping/);
});

test('reject malformed settings, counts, chronology, timing and treatment records without reporting contents', () => {
  const { study, trial } = fixture({ seconds: 1, policy: 'adaptive' });
  trial('correct', 999.9); // Rounds to 1000 ms without reaching the deadline.
  trial('timeout', 1200);
  assert.equal(analyze([study.summary()]).groups[0].totals.timeout, 1);
  const mutations = [
    s => s.schema = 'other', s => s.protocol.visits = -1, s => s.protocol.unknown = 1,
    s => s.totals.pending = 2, s => s.totals.started++, s => s.totals.timeout--,
    s => s.byPlannedMode.text.answered++, s => s.byFinalMode.visual.ended++,
    s => s.state = 'complete', s => s.trials[0].outcome = 'cancelled',
    s => s.trials[0].visit++, s => s.trials[1].position--, s => s.trials[1].planned = 'visual',
    s => s.trials[1].reason = 'skipped', s => s.trials[0].mode = 'text', s => s.trials[0].guided = true,
    s => s.trials[0].assignedGuidance = true, s => s.trials[1].elapsedMs--, s => s.trials[0].elapsedMs++,
    s => s.trials[0].elapsedMs = -1, s => s.trials[0].elapsedMs = 0.1, s => s.trials[0].overridden = 'yes',
    s => s.trials[0].switched = 1, s => s.trials[1].effort = 'invalid', s => s.trials[0].answer = 'unwanted',
  ];
  for (const mutate of mutations) {
    const snapshot = structuredClone(study.summary());
    mutate(snapshot);
    assert.throws(() => analyze([snapshot]), /^Error: input 1: (?!.*unwanted)/, String(mutate));
  }
});

test('no iteration over absent rounds and no unsafe sums', () => {
  const visits = Math.floor(Number.MAX_SAFE_INTEGER / 2);
  const { study, report } = fixture({ visits });
  const empty = study.summary();
  assert.equal(report().rounds.planned, visits);
  study.begin();
  assert.throws(() => analyze([empty, study.summary()]), /safe integer/);
});

test('CLI prints aggregate JSON only; invalid JSON, missing files and invalid summaries fail privately', t => {
  const folder = mkdtempSync(join(tmpdir(), 'waymark-synthetic-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, 'private-name.json');
  const run = args => spawnSync(process.execPath,
    [fileURLToPath(new URL('./analyze.mjs', import.meta.url)), ...args], { encoding: 'utf8' });
  const { study, trial } = fixture();
  trial('correct', 7123);
  trial('correct', 2123);
  const rejected = result => {
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.ok(JSON.parse(result.stderr).error);
    assert.doesNotMatch(result.stderr, /private-name|unwanted|waymark-synthetic/);
  };
  rejected(run([]));
  rejected(run([file]));
  writeFileSync(file, '{unwanted');
  rejected(run([file]));
  writeFileSync(file, JSON.stringify({ ...study.summary(), response: 'unwanted' }));
  rejected(run([file]));
  writeFileSync(file, JSON.stringify(study.summary()));
  const result = run([file, file]);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.doesNotMatch(result.stdout, /private-name|waymark-synthetic|"trials"|7123|2123/);
  const analysis = JSON.parse(result.stdout);
  assert.equal(analysis.duplicateSnapshotsExcluded, 1);
  assert.equal(analysis.groups[0].rounds.noSwitchOrOverrideSameGuidance.medianElapsedVisualMinusTextMs, 5000);
});
