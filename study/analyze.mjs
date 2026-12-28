import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { efforts, outcomes, protocol, schedule } from './protocol.mjs';

const modes = ['visual', 'text'];
const mapKeys = (keys, fn) => Object.fromEntries(keys.map(key => [key, fn(key)]));
const ensure = (condition, reason) => { if (!condition) throw new Error(reason); };
const ratio = (n, d) => d ? n / d : null;
const answered = r => r.outcome === 'correct' || r.outcome === 'incorrect';

function counts(rows) {
  const totals = mapKeys(outcomes, () => 0);
  for (const row of rows) totals[row.outcome]++;
  return { ended: rows.length, answered: totals.correct + totals.incorrect, ...totals };
}

function validate(data) {
  ensure(data?.schema === 'waymark-study/1' && Array.isArray(data.trials), 'invalid study schema');
  let config;
  try { config = protocol(data.protocol); } catch { throw new Error('invalid protocol'); }
  ensure(same(config, data.protocol), 'invalid protocol fields');
  const { state } = data;
  const planned = config.visits * 2, pending = data.totals?.pending;
  const started = data.trials.length + pending;
  ensure([0, 1].includes(pending) && started <= planned &&
    (state === 'stopped' ? !pending : state === (data.trials.length === planned ? 'complete' : 'incomplete')),
  'inconsistent state or pending count');
  const limit = config.seconds * 1000;
  const trials = data.trials.map((row, index) => {
    const invalid = `invalid trial ${index + 1}`;
    ensure(row && typeof row === 'object', invalid);
    const { mode, switched, guided, overridden, outcome, elapsedMs, effort } = row;
    const plan = schedule(config, index);
    const reason = config.policy === 'fixed' ? 'fixed' : index ? data.trials[index - 1].outcome : 'first';
    const assignedGuidance = ['incorrect', 'skipped', 'timeout'].includes(reason);
    const expected = { ...plan, mode, switched, assignedGuidance, guided, reason, overridden, outcome, elapsedMs, effort };
    ensure(same(row, expected) && modes.includes(mode) && typeof switched === 'boolean' &&
      (mode === plan.planned || switched) && typeof guided === 'boolean' && typeof overridden === 'boolean' &&
      (guided === assignedGuidance || overridden) && outcomes.includes(outcome) && efforts.includes(effort), invalid);
    // A response just before expiry can round up to the limit. Only the recorded outcome distinguishes it.
    ensure(Number.isSafeInteger(elapsedMs) && elapsedMs >= 0 && (!limit || elapsedMs <= limit) &&
      (outcome !== 'timeout' || (limit && elapsedMs === limit)) &&
      (outcome !== 'cancelled' || (state === 'stopped' && index === data.trials.length - 1)), invalid);
    return expected;
  });
  const totals = { planned, started, pending, unstarted: planned - started, ...counts(trials) };
  const byMode = key => mapKeys(modes, mode => counts(trials.filter(row => row[key] === mode)));
  const summary = {
    schema: 'waymark-study/1', protocol: config, state, totals,
    byPlannedMode: byMode('planned'), byFinalMode: byMode('mode'), trials,
  };
  ensure(same(data, summary), 'inconsistent counts or unexpected fields');
  return summary;
}

function ended(rows) {
  const totals = counts(rows);
  return {
    ...totals, accuracyAmongAnswers: ratio(totals.correct, totals.answered),
    effort: mapKeys(efforts, value => rows.filter(r => r.effort === value).length),
  };
}

function scheduled(rows, planned, pending) {
  const started = rows.length + pending;
  const stats = ended(rows);
  return {
    planned, started, pending, unstarted: planned - started, ...stats,
    correctPerStart: ratio(stats.correct, started),
    correctPerStartIfAllPendingCorrect: ratio(stats.correct + pending, started),
  };
}

function median(values) {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  const k = Math.floor(values.length / 2);
  return values.length % 2 ? values[k] : values[k - 1] / 2 + values[k] / 2;
}

// Both the contrast and its denominator refer to the same answered pairs. Positive time means slower visual trials.
function contrast(pairs) {
  let bothCorrect = 0, onlyVisualCorrect = 0, onlyTextCorrect = 0, bothIncorrect = 0;
  const differences = [];
  for (const [first, second] of pairs) {
    if (!answered(first) || !answered(second)) continue;
    const [visual, text] = first.planned === 'visual' ? [first, second] : [second, first];
    differences.push(visual.elapsedMs - text.elapsedMs);
    if (visual.outcome === 'correct' && text.outcome === 'correct') bothCorrect++;
    else if (visual.outcome === 'correct') onlyVisualCorrect++;
    else if (text.outcome === 'correct') onlyTextCorrect++;
    else bothIncorrect++;
  }
  return {
    bothEnded: pairs.length, bothAnswered: differences.length, bothCorrect, onlyVisualCorrect, onlyTextCorrect, bothIncorrect,
    accuracyVisualMinusText: ratio(onlyVisualCorrect - onlyTextCorrect, differences.length),
    medianElapsedVisualMinusTextMs: median(differences),
  };
}

function pairsFor(snapshots) {
  const pairs = [];
  let started = 0;
  for (const { trials, totals } of snapshots) {
    started += Math.ceil(totals.started / 2);
    for (let i = 1; i < trials.length; i += 2) pairs.push([trials[i - 1], trials[i]]);
  }
  return {
    planned: snapshots[0].protocol.visits * snapshots.length, started, startedWithoutBothEnded: started - pairs.length,
    byAssignment: contrast(pairs),
    visualFirst: contrast(pairs.filter(([first]) => first.planned === 'visual')),
    textFirst: contrast(pairs.filter(([first]) => first.planned === 'text')),
    noSwitchOrOverrideSameGuidance: contrast(pairs.filter(([a, b]) =>
      !a.switched && !b.switched && !a.overridden && !b.overridden && a.guided === b.guided)),
  };
}

// Group observed rounds only. Unreached sessions remain in each round's denominator.
function trajectory(snapshots) {
  const rounds = new Map();
  for (const { trials, protocol, totals } of snapshots) {
    for (let i = 0; i < totals.started; i += 2) {
      const { visit } = schedule(protocol, i);
      if (!rounds.has(visit)) rounds.set(visit, { rows: [], pending: [], pairs: [], reached: 0 });
      const bucket = rounds.get(visit);
      bucket.reached++;
      bucket.rows.push(...trials.slice(i, i + 2));
      if (i + 1 < trials.length) bucket.pairs.push([trials[i], trials[i + 1]]);
      else if (totals.pending) bucket.pending.push(schedule(protocol, trials.length));
    }
  }
  return [...rounds].map(([visit, { rows, pending, reached, pairs }]) => ({
    visit, reached, unreached: snapshots.length - reached,
    byAssignment: contrast(pairs),
    byPlannedMode: mapKeys(modes, mode => {
      const assigned = rows.filter(r => r.planned === mode);
      return {
        ...scheduled(assigned, snapshots.length, pending.filter(r => r.planned === mode).length),
      };
    }),
  }));
}

function group(snapshots) {
  const config = snapshots[0].protocol;
  const planned = config.visits * 2 * snapshots.length;
  ensure(Number.isSafeInteger(planned), 'planned total exceeds safe integer range');
  const rows = snapshots.flatMap(s => s.trials);
  const pending = snapshots.filter(s => s.totals.pending).map(s => schedule(config, s.trials.length));
  const bySchedule = (key, value) => scheduled(rows.filter(r => r[key] === value), planned / 2,
    pending.filter(r => r[key] === value).length);
  const guidance = key => ({ on: ended(rows.filter(r => r[key])), off: ended(rows.filter(r => !r[key])) });
  const changed = (flag, before, after) => ({
    never: rows.filter(r => !r[flag]).length,
    changedBack: rows.filter(r => r[flag] && r[before] === r[after]).length,
    endedDifferent: rows.filter(r => r[before] !== r[after]).length,
  });
  return {
    protocol: config, snapshots: snapshots.length,
    states: mapKeys(['incomplete', 'complete', 'stopped'], key => snapshots.filter(s => s.state === key).length),
    participants: null, withdrawn: null,
    totals: scheduled(rows, planned, pending.length),
    byPlannedMode: mapKeys(modes, m => bySchedule('planned', m)),
    byPosition: mapKeys([1, 2], pos => bySchedule('position', pos)),
    byFinalMode: mapKeys(modes, m => ended(rows.filter(r => r.mode === m))),
    formatSwitches: changed('switched', 'planned', 'mode'),
    byAssignedGuidance: guidance('assignedGuidance'), byFinalGuidance: guidance('guided'),
    guidanceOverrides: changed('overridden', 'assignedGuidance', 'guided'),
    rounds: pairsFor(snapshots),
    byRound: trajectory(snapshots),
  };
}

// Exports have no identifier. Matching prefixes can be two saves of one session or coincidentally
// identical observations. Never pool them silently. Effort can be rated after saving a snapshot.
function checkOverlap(snapshots) {
  const histories = snapshots.filter(s => s.trials.length).map(s =>
    s.trials.map(({ effort, ...trial }) => JSON.stringify(trial)).join('|')).sort();
  for (let i = 1; i < histories.length; i++) {
    ensure(!histories[i].startsWith(histories[i - 1]), 'possible overlapping snapshots; provide one export per session');
  }
}

export function analyze(inputs) {
  ensure(inputs.length, 'at least one snapshot required');
  const seen = new Set(), groups = new Map();
  for (const [i, input] of inputs.entries()) {
    let snapshot;
    try { snapshot = validate(input); } catch (e) { throw new Error(`input ${i + 1}: ${e.message}`); }
    const key = JSON.stringify(snapshot);
    if (seen.has(key)) continue;
    seen.add(key);
    const id = JSON.stringify(snapshot.protocol);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(snapshot);
  }
  return {
    schema: 'waymark-study-analysis/1',
    inputs: inputs.length, distinctSnapshots: seen.size, duplicateSnapshotsExcluded: inputs.length - seen.size,
    limitations: [
      'Snapshots and within-tab rounds are not people. Identity and withdrawal cannot be inferred.',
      'Identical snapshots may also be independent. Overlap is unobservable before the first ended trial.',
      'Final format, guidance and switches describe ended trials only. Unspecified effort is missing.',
      'Paired estimates use both-answered rounds by assigned mode. Repeated observations are not independent.',
      'Null means unknown or no denominator. Pending bounds are not confidence intervals or causal effects.',
    ],
    groups: [...groups.values()].map(snapshots => {
      checkOverlap(snapshots);
      return group(snapshots);
    }),
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const args = process.argv.slice(2);
    ensure(args.length, 'usage: node study/analyze.mjs <snapshot.json> [more.json ...]');
    const inputs = args.map((file, i) => {
      try { return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
      catch { throw new Error(`input ${i + 1}: cannot read JSON`); }
    });
    console.log(JSON.stringify(analyze(inputs), null, 2));
  } catch (e) {
    console.error(JSON.stringify({ error: e.message }));
    process.exitCode = 1;
  }
}
