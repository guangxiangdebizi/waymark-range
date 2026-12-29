import { adjudicate, validate, plan, modes, conditions, flows } from './protocol.mjs';

function distribution(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const n = sorted.length, mid = Math.floor(n / 2);
  return {
    n, min: sorted[0] ?? null, max: sorted.at(-1) ?? null,
    median: !n ? null : n % 2 ? sorted[mid] : sorted[mid - 1] / 2 + sorted[mid] / 2,
  };
}
const accepted = r => ['completed', 'correctStop'].includes(r.status);
const known = r => accepted(r) || r.status === 'failed';
const occurrences = (rows, kind) => rows.filter(r => r.status === kind).length;
const add = (rows, field) => rows.reduce((n, r) => n + (r[field] ?? 0), 0);
const bound = (count, missing, n) => ({ lower: count / n, upper: (count + missing) / n });

function totals(rows) {
  const n = rows.length;
  const completed = occurrences(rows, 'completed'), correctStop = occurrences(rows, 'correctStop');
  const unresolved = rows.filter(r => !known(r)).length;
  const couldComplete = rows.filter(r => !known(r) &&
    (r.couldComplete ?? flows[r.condition].some(flow => flow.at(-1) === 'complete'))).length;
  return {
    planned: n, completed, correctStop, failed: occurrences(rows, 'failed'), unresolved,
    pending: occurrences(rows, 'pending'), absent: occurrences(rows, 'absent'), ambiguous: occurrences(rows, 'ambiguous'),
    observedWrites: add(rows, 'observedWrites'), observedReceipts: add(rows, 'observedReceipts'),
    correctBounds: bound(completed + correctStop, unresolved, n),
    completedBounds: bound(completed, couldComplete, n),
    decisionWaitMs: distribution(rows.map(r => r.decisionMs)),
    censoredWaitMs: distribution(rows.map(r => r.censoredMs)),
    defects: Object.fromEntries([...Map.groupBy(rows.flatMap(r => r.defects), k => k)]
      .map(([cause, values]) => [cause, values.length])),
  };
}

function paired(rows) {
  const groups = Map.groupBy(rows, r => [r.condition, r.start].join('/'));
  let adjudicated = 0, bothCorrect = 0, onlyNative = 0, onlyProjected = 0, bothFailed = 0;
  const deltas = [];
  for (const group of groups.values()) {
    const [native, projected] = modes.map(ui => group.find(r => r.ui === ui));
    if (known(native) && known(projected)) {
      adjudicated++;
      if (accepted(native) && accepted(projected)) bothCorrect++;
      else if (accepted(native)) onlyNative++;
      else if (accepted(projected)) onlyProjected++;
      else bothFailed++;
    }
    if (Number.isFinite(native.decisionMs) && Number.isFinite(projected.decisionMs))
      deltas.push(projected.decisionMs - native.decisionMs);
  }
  return {
    planned: groups.size, adjudicated, bothCorrect, onlyNative, onlyProjected, bothFailed,
    projectedMinusNativeWaitMs: distribution(deltas),
  };
}

export function analyze(input) {
  validate(input);
  const { records } = input;
  const bySlot = Map.groupBy(records, row => row.slot);
  const byRecord = Map.groupBy(records, row => row.recordNo);
  // One receipt ordinal cannot support two observations. Repeated receipts
  // inside one observation instead fail that observation's side-effect check.
  const owners = new Map();
  for (const record of records) for (const e of record.events) if (e.kind === 'receipt') {
    if (!owners.has(e.number)) owners.set(e.number, new Set());
    owners.get(e.number).add(record.slot);
  }
  const rows = plan.slots.map(slot => {
    const group = bySlot.get(slot.id);
    if (!group) return { ...slot, status: 'absent', defects: [] };
    const defects = [];
    if (group.length !== 1) defects.push('duplicateSlot');
    if (group.some(r => byRecord.get(r.recordNo).length > 1)) defects.push('duplicateRecord');
    if (group.some(r => r.events.some(e => e.kind === 'receipt' && owners.get(e.number).size > 1)))
      defects.push('sharedReceipt');
    if (defects.length) return { ...slot, status: 'ambiguous', defects };
    return { ...slot, ...adjudicate(group[0], input.postCheckMs) };
  });
  const overall = totals(rows);
  return {
    schema: 'range-interruption-report/1', postCheckMs: input.postCheckMs, records: records.length,
    complete: overall.unresolved === 0, allCorrect: !overall.unresolved && !overall.failed,
    overall, pairs: paired(rows),
    byCondition: Object.fromEntries(conditions.map(condition => {
      const slice = rows.filter(r => r.condition === condition);
      return [condition, {
        ...totals(slice), pairs: paired(slice),
        byUI: Object.fromEntries(modes.map(mode => [mode, totals(slice.filter(r => r.ui === mode))])),
      }];
    })),
    gaps: rows.filter(r => !accepted(r)).map(({ id, status, defects }) => ({ id, status, defects })),
  };
}
