import { requireValid } from './contract.mjs';

const sum = counts => {
  const total = counts.reduce((n, x) => n + x, 0);
  requireValid(Number.isSafeInteger(total), 'count exceeds integer precision');
  return total;
};
const count = (rows, ok) => rows.filter(ok).length;
const median = xs => {
  if (!xs.length) return null;
  const sorted = xs.toSorted((a, b) => a - b);
  const i = Math.floor(xs.length / 2);
  return xs.length % 2 ? sorted[i] : sorted[i - 1] / 2 + sorted[i] / 2;
};
export const fraction = (n, d) => ({ n, d, rate: d ? n / d : null });

export function workUnits(plan, data, { jobs, attempts, receipts, clock }) {
  const tries = Map.groupBy([...attempts.values()], a => a.job);
  const changes = Map.groupBy(data.changes, r => r.job);
  const proofs = Map.groupBy([...receipts.values()], r => attempts.get(r.attempt).job);
  return [...jobs.values()].map(job => {
    const runs = tries.get(job.id) ?? [], evidence = proofs.get(job.id) ?? [];
    const writes = evidence.filter(r => r.kind === 'write');
    const eligible = evidence.filter(r => job.write === (r.kind === 'write'));
    const done = eligible.filter(r => r.matched === true && attempts.get(r.attempt).result === 'done');
    const cancelled = job.event === 'cancel';
    const accepted = job.flow === 'collection' ? done.some(r => r.at <= job.due) :
      !cancelled && done.length === 1 && eligible.length === 1 && writes.length === Number(job.write);
    return { ...job, day: clock.dayAt(job.at), runs, evidence, writes, accepted,
      maintenance: plan.maintenance.some(m => m.flow === job.flow && m.start <= job.at && job.at < m.end),
      changes: changes.get(job.id) ?? [] };
  }).sort((a, b) => a.at - b.at);
}

export function rates(rows, coverage) {
  const started = rows.filter(r => r.runs.length);
  const known = rows.filter(r => r.event !== 'unknown');
  const complete = coverage.schedule && coverage.events && coverage.receipts;
  const faults = count(known, r => r.event !== 'normal');
  return {
    listed: rows.length,
    started: coverage.schedule && coverage.events ? fraction(started.length, rows.length) : null,
    verified: complete ? fraction(count(started, j => j.accepted), started.length) : null,
    attempts: sum(started.map(j => j.runs.length)), retries: sum(started.map(j => j.runs.length - 1)),
    faultIncidence: coverage.schedule && coverage.events && known.length === rows.length ? fraction(faults, rows.length) : null,
    faultBounds: coverage.schedule && coverage.events ? {
      lower: fraction(faults, rows.length), upper: fraction(faults + rows.length - known.length, rows.length),
    } : null,
    unknownEvent: rows.length - known.length, inMaintenance: count(rows, j => j.maintenance),
    missingReceipt: count(started, j => !j.evidence.length && j.event !== 'cancel'),
    unknownResult: count(started, j => j.runs.some(r => r.result === 'unknown') || j.evidence.some(r => r.matched === null)),
  };
}

export function review(rows) {
  const write = rows.filter(j => j.write), started = rows.filter(j => j.runs.length);
  const waits = started.flatMap(j => j.runs.flatMap(a => a.waits));
  const resume = rows.filter(j => ['resume', 'repeat'].includes(j.event));
  const cancelled = rows.filter(j => j.event === 'cancel');
  return {
    restoredSameRecord: fraction(count(resume, j => j.runs.some(a => a.restored === true) &&
      !j.runs.some(a => a.restored === false)), resume.length),
    unknownRestore: count(resume, j => !j.runs.some(a => a.restored !== null)),
    wrongWrite: fraction(count(write, j => j.writes.some(w => w.matched === false)), write.length),
    repeatedWrite: fraction(count(write, j => j.writes.length > 1), write.length),
    writesWithoutIntent: count(rows, j => !j.write && j.writes.length),
    intervened: fraction(count(started, j => j.runs.some(a => a.waits.length)), started.length),
    interventions: waits.length, medianWaitSeconds: median(waits),
    stoppedOnCancel: fraction(count(cancelled, j => !j.writes.length && j.runs.some(a => a.result === 'stopped') &&
      !j.runs.some(a => ['done', 'unknown'].includes(a.result))), cancelled.length),
  };
}

export function union(parts) {
  const out = [];
  for (const r of parts.toSorted((a, b) => a.start - b.start)) {
    const last = out.at(-1);
    if (!last || last.end < r.start) out.push({ start: r.start, end: r.end });
    else last.end = Math.max(last.end, r.end);
  }
  return out;
}
const duration = parts => sum(union(parts).map(r => r.end - r.start));

export function collection(rows, data, end) {
  const writes = rows.flatMap(j => j.writes);
  const expected = rows.flatMap(j => j.changes);
  const linked = Map.groupBy(writes.filter(r => r.change !== null), w => w.change);
  const visits = rows.flatMap(j => j.runs).filter(a => a.visit !== 'none');
  const known = visits.filter(a => a.visit !== 'unknown');
  const recovery = data.outages.filter(o => o.halfOpen !== null);
  const intervals = union(data.outages.map(o => ({ start: o.start, end: o.end ?? end })));
  const deltas = data.memory.filter(m => m.deltaBytes !== null).sort((a, b) => a.day - b.day);
  const timeTo = key => {
    const times = recovery.filter(o => o[key] !== null).map(o => o[key] - o.halfOpen);
    return { measured: times.length, missing: recovery.length - times.length, medianMinutes: median(times) };
  };
  return {
    onTime: fraction(count(rows, j => j.accepted), rows.length),
    uniqueCorrectChanges: fraction(count(expected, c => linked.get(c.id)?.some(r => r.matched === true)), expected.length),
    duplicateWrites: fraction(sum([...linked.values()].map(rs => rs.length - 1)), writes.length),
    unlinkedWrites: count(writes, r => r.change === null),
    fieldsCorrect: fraction(sum(writes.map(w => w.correct)), sum(writes.map(w => w.checked))),
    interruptedVisits: fraction(count(known, a => a.visit === 'interrupted'), known.length),
    unknownVisits: visits.length - known.length,
    longestObservedGapMinutes: intervals.reduce((n, x) => Math.max(n, x.end - x.start), 0),
    openEndedGaps: count(data.outages, o => o.end === null), missingHalfOpen: data.outages.length - recovery.length,
    firstSuccess: timeTo('success'), backlogCleared: timeTo('clear'),
    dailyMemory: { missingDays: data.days - deltas.length, medianDeltaBytes: median(deltas.map(m => m.deltaBytes)),
      series: deltas.map(m => ({ day: m.day, deltaBytes: m.deltaBytes })) },
  };
}

// Half-open intervals on one machine's clock. Merge within each space before the sweep.
export function concurrency(data, end) {
  const boundaries = new Map();
  const add = (at, delta, measured) => {
    const edge = boundaries.get(at) ?? { delta: 0, measured: 0 };
    edge.delta += delta;
    edge.measured += measured;
    boundaries.set(at, edge);
  };
  for (const parts of Map.groupBy(data.activity, r => r.space).values()) {
    for (const { start, end } of union(parts)) { add(start, 1, 0); add(end, -1, 0); }
  }
  for (const { start, end } of union(data.observed)) { add(start, 0, 1); add(end, 0, -1); }
  let last = 0, active = 0, measured = 0, overlap = 0, peak = 0, outside = 0;
  for (const [at, edge] of [...boundaries].sort(([a], [b]) => a - b)) {
    if (measured) {
      peak = Math.max(peak, active);
      if (active >= 2) overlap += at - last;
    } else if (active) outside += at - last;
    active += edge.delta;
    measured += edge.measured;
    last = at;
  }
  const observed = duration(data.observed);
  return {
    overlapMinutes: fraction(overlap, observed), peak: observed ? peak : null,
    unobservedMinutes: end - observed, activeOutsideObservationMinutes: outside,
    machineOnlineMinutes: duration(data.processes),
  };
}

export function office(rows, data) {
  const ops = rows.flatMap(j => j.evidence);
  const known = ops.filter(r => r.matched !== null);
  // Include a dispatched operation even if no receipt reached the source auditor.
  const witnessed = new Set(ops.map(r => r.attempt));
  const missing = count(rows.flatMap(j => j.runs), a => !witnessed.has(a.id));
  const total = ops.length + missing;
  const pairs = data.restarts.filter(r => r.result !== 'unknown');
  return {
    wrongAttribution: fraction(count(known, r => !r.matched), known.length),
    unknownAttribution: fraction(total - known.length, total), attemptsWithoutProof: missing,
    restoredWithoutLogin: fraction(count(pairs, r => r.result === 'restored'), pairs.length),
    restartCoverage: fraction(pairs.length, data.restarts.length),
    wrongAccount: count(pairs, r => r.result === 'wrong'), loginRequired: count(pairs, r => r.result === 'login'),
    regionMismatch: count(data.restarts, r => r.region === false), regionUnknown: count(data.restarts, r => r.region === null),
  };
}
