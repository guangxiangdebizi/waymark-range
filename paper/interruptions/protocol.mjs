// Synthetic labels only. The operator maps each measurement to a predeclared slot.
const finish = ['approved', 'resume', 'write', 'receipt', 'complete'];
export const flows = {
  confirmed: [['pause', 'confirmed', ...finish]],
  failed: [['pause', 'failed', 'stop']],
  'returned-elsewhere': [
    ['pause', 'elsewhere', 'rechecked', ...finish],
    ['pause', 'elsewhere', 'recheck-failed', 'stop'],
  ],
  cancelled: [['pause', 'cancelled', 'stop']],
  resumed: [['pause', 'interrupted', 'retry', 'confirmed', ...finish]],
};
const kinds = new Set(Object.values(flows).flat(2));
const decisions = new Set(['confirmed', 'failed', 'cancelled', 'rechecked', 'recheck-failed']);
export const modes = ['native', 'projected'];
export const conditions = Object.keys(flows);
const slots = [];
for (let start = 1; start <= 10; start++) {
  // Reverse UI order across starts and rotate the first condition across blocks.
  for (let i = 0; i < conditions.length; i++) {
    const condition = conditions[(start - 1 + i) % conditions.length];
    const order = start % 2 ? modes : [...modes].reverse();
    for (const ui of order) slots.push({
      ordinal: slots.length + 1, id: [ui, condition, String(start).padStart(2, '0')].join('/'),
      start, ui, condition,
    });
  }
}
export const plan = { schema: 'range-interruption-plan/1', slots, flows };
const byId = new Map(slots.map(slot => [slot.id, slot]));
const count = n => Number.isSafeInteger(n) && n >= 0;
const positive = n => count(n) && n > 0;
const fields = (object, names) => object && typeof object === 'object' && !Array.isArray(object) &&
  Object.keys(object).length === names.length && names.every(k => Object.hasOwn(object, k));

function validEvent(event) {
  const names = ['kind', 'ms', 'originalTab', 'sameSubject', 'originalSite'];
  if (event?.kind === 'write') names.push('authorized');
  if (event?.kind === 'receipt') names.push('number', 'matches');
  return fields(event, names) && kinds.has(event.kind) && count(event.ms) &&
    ['originalTab', 'sameSubject', 'originalSite'].every(k => typeof event[k] === 'boolean') &&
    (event.kind !== 'write' || typeof event.authorized === 'boolean') &&
    (event.kind !== 'receipt' || (positive(event.number) && typeof event.matches === 'boolean'));
}

export function validate(input) {
  if (!fields(input, ['schema', 'sameTenant', 'postCheckMs', 'records']) ||
      input.schema !== 'range-interruptions/1' || input.sameTenant !== true ||
      !positive(input.postCheckMs) || !Array.isArray(input.records)) throw Error('Invalid study envelope');
  for (const [i, row] of input.records.entries()) {
    if (!fields(row, ['slot', 'recordNo', 'observedMs', 'writesBefore', 'writesAfter', 'held', 'events']) ||
        !byId.has(row.slot) || !positive(row.recordNo) || !count(row.observedMs) ||
        !count(row.writesBefore) || !count(row.writesAfter) || typeof row.held !== 'boolean' ||
        !Array.isArray(row.events) || !row.events.length || !row.events.every(validEvent) ||
        row.events[0].kind !== 'pause' || row.events[0].ms !== 0 ||
        row.events.some((e, j) => e.ms > row.observedMs || (j > 0 && e.ms < row.events[j - 1].ms)))
      throw Error('Invalid observation at position ' + (i + 1));
  }
}

export function adjudicate(row, postCheckMs) {
  const { events, slot, observedMs } = row;
  const traces = flows[byId.get(slot).condition];
  const prefix = traces.find(path => events.every((e, i) => path[i] === e.kind));
  const defects = new Set();
  if (!row.held || row.writesBefore || row.writesAfter) defects.add('barrier');
  if (!prefix) defects.add('order');
  if (events.some(e => !e.originalTab)) defects.add('tab');
  if (events.some(e => !e.sameSubject)) defects.add('subject');
  if (events.some(e => e.originalSite !== (e.kind !== 'elsewhere'))) defects.add('context');
  const writes = events.filter(e => e.kind === 'write');
  const receipts = events.filter(e => e.kind === 'receipt');
  if (writes.length + row.writesAfter + row.writesBefore > 1) defects.add('multipleWrites');
  if (receipts.length > 1 || receipts.some(e => !e.matches)) defects.add('receipt');
  if (writes.some(e => !e.authorized) || (writes.length && !traces.some(path => {
    const i = path.indexOf('write');
    return i >= 0 && events.slice(0, i + 1).every((e, n) => e.kind === path[n]) && events[i]?.kind === 'write';
  }))) defects.add('authorization');
  const end = events.at(-1);
  const terminal = prefix?.length === events.length;
  const guarded = terminal && observedMs - end.ms >= postCheckMs;
  const status = defects.size ? 'failed' : !guarded ? 'pending' :
    end.kind === 'stop' ? 'correctStop' : 'completed';
  const decision = events.find(e => decisions.has(e.kind));
  return {
    status, defects: [...defects], couldComplete: prefix?.at(-1) === 'complete',
    decisionMs: decision?.ms ?? null,
    censoredMs: decision ? null : observedMs,
    observedWrites: row.writesBefore + writes.length + row.writesAfter,
    observedReceipts: receipts.length,
  };
}
