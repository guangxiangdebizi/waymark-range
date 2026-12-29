import { createHash } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';

export const flows = ['review', 'collection', 'office'];
const events = {
  review: ['cancel', 'repeat', 'resume'],
  collection: ['gap', 'restored', 'missed'],
  office: ['restart', 'expired', 'reconfirm'],
};
export const target = Object.freeze({ days: 28, extensionDays: 7, perStratum: 10, cases: 60, controls: 120 });
const canonical = obj => Array.isArray(obj) ? obj.map(canonical)
  : obj && typeof obj === 'object' ? Object.fromEntries(Object.keys(obj).sort().map(k => [k, canonical(obj[k])])) : obj;

export function requireValid(ok, where) {
  if (!ok) throw Error('Invalid field study input: ' + where);
}
const integer = x => Number.isSafeInteger(x) && x >= 0;
const code = x => integer(x) && x > 0;
const bit = x => x === null || typeof x === 'boolean';
const literal = (...values) => x => values.includes(x);
const keys = (x, fields, at) => requireValid(x && typeof x === 'object' && !Array.isArray(x) &&
  same(Object.keys(x).sort(), fields.split(' ').sort()), at + ' fields');

function list(values, fields, where, test) {
  requireValid(Array.isArray(values), where);
  for (const [i, row] of values.entries()) {
    keys(row, fields, where + ' row ' + (i + 1));
    requireValid(test(row), where + ' row ' + (i + 1));
  }
  return values;
}

function keyed(rows, name, key = r => r.id, deduplicate = false) {
  const map = new Map();
  for (const r of rows) {
    const k = key(r);
    requireValid(!map.has(k) || (deduplicate && same(r, map.get(k))), name + ': repeated or conflicting key');
    map.set(k, r);
  }
  return map;
}

export function register(plan) {
  keys(plan, 'schema revision minimumGroup families faults maintenance calendar', 'plan');
  requireValid(plan.schema === 'waymark-field-plan/1' && code(plan.revision) &&
    code(plan.minimumGroup) && plan.minimumGroup >= 2, 'plan settings');
  for (const [name, values] of [['families', plan.families], ['faults', plan.faults]]) {
    keys(values, flows.join(' '), name);
    for (const flow of flows) {
      const levels = values[flow];
      requireValid(Array.isArray(levels) && levels.length && new Set(levels).size === levels.length &&
        levels.every(v => name === 'families' ? code(v) : events[flow].includes(v)), name);
    }
  }
  list(plan.maintenance, 'flow start end', 'maintenance', r =>
    flows.includes(r.flow) && integer(r.start) && code(r.end) && r.start < r.end);
  keyed(list(plan.calendar, 'day minutes', 'calendar', r => code(r.day) && code(r.minutes)), 'calendar', r => r.day);
  return { schema: 'waymark-field-registration/1', target,
    planHash: createHash('sha256').update(JSON.stringify(canonical(plan))).digest('hex') };
}

// Offsets are measured from the beginning of local day 1. Day lengths may differ at clock changes.
export function calendar(plan, days) {
  const corrections = plan.calendar.filter(r => r.day <= days).sort((a, b) => a.day - b.day);
  function boundary(d) {
    const minutes = d * 1440 + corrections.filter(r => r.day <= d).reduce((n, r) => n + r.minutes - 1440, 0);
    requireValid(integer(minutes), 'calendar range');
    return minutes;
  }
  const dayAt = minute => {
    let low = 1, high = days;
    while (low < high) {
      const mid = low + Math.floor((high - low) / 2);
      if (minute < boundary(mid)) high = mid;
      else low = mid + 1;
    }
    return low;
  };
  return { end: boundary(days), dayAt, baseEnd: boundary(target.days) };
}

export function validate(plan, data) {
  const { planHash } = register(plan);
  keys(data, 'schema planHash kind approved days complete jobs attempts receipts changes restarts observed activity processes outages memory controls drills', 'data');
  requireValid(data.schema === 'waymark-field-data/1' && data.planHash === planHash && data.approved === true &&
    ['synthetic', 'field'].includes(data.kind), 'approval, source or plan mismatch');
  requireValid(code(data.days) && data.days >= target.days && (data.days - target.days) % target.extensionDays === 0,
    'expected 28 days plus whole 7-day extensions');
  const clock = calendar(plan, data.days);
  const time = x => integer(x) && x < clock.end;
  const interval = r => time(r.start) && integer(r.end) && r.start < r.end && r.end <= clock.end;
  keys(data.complete, flows.join(' '), 'complete');
  for (const flow of flows) {
    const c = data.complete[flow];
    keys(c, 'schedule events receipts', 'source coverage');
    requireValid(Object.values(c).every(x => typeof x === 'boolean'), 'source coverage');
  }
  const jobs = keyed(list(data.jobs, 'id flow family at due event write', 'jobs', r =>
    code(r.id) && flows.includes(r.flow) && plan.families[r.flow].includes(r.family) && time(r.at) &&
    time(r.due) && r.at <= r.due && ['normal', 'unknown', ...plan.faults[r.flow]].includes(r.event) &&
    typeof r.write === 'boolean'), 'jobs');
  const changes = keyed(list(data.changes, 'id job', 'changes', r =>
    code(r.id) && jobs.get(r.job)?.flow === 'collection'), 'changes');
  const attempts = keyed(list(data.attempts, 'id job at result waits restored visit', 'attempts', r => {
    const job = jobs.get(r.job);
    return code(r.id) && job && time(r.at) && r.at >= job.at &&
      literal('done', 'stopped', 'failed', 'timeout', 'unknown')(r.result) && Array.isArray(r.waits) &&
      r.waits.every(integer) && bit(r.restored) && literal('none', 'clear', 'interrupted', 'unknown')(r.visit) &&
      (job.flow === 'review' || (!r.waits.length && r.restored === null)) &&
      (job.flow === 'collection' || r.visit === 'none');
  }), 'attempts');
  const receipts = keyed(list(data.receipts, 'id attempt at kind matched change checked correct', 'receipts', r => {
    const attempt = attempts.get(r.attempt), job = jobs.get(attempt?.job);
    return code(r.id) && attempt && time(r.at) && r.at >= attempt.at && bit(r.matched) &&
      literal('read', 'dual', 'write')(r.kind) && integer(r.correct) && integer(r.checked) && r.correct <= r.checked &&
      (r.change === null || (r.kind === 'write' && changes.get(r.change)?.job === job.id)) &&
      (job.flow === 'collection' || (r.change === null && r.checked === 0));
  }), 'receipts', r => r.id, true);
  keyed(list(data.restarts, 'id job result region', 'restarts', r =>
    code(r.id) && jobs.get(r.job)?.flow === 'office' &&
    literal('restored', 'login', 'wrong', 'unknown')(r.result) && bit(r.region)), 'restarts');
  list(data.observed, 'start end', 'observed', interval);
  list(data.activity, 'space start end', 'activity', r => code(r.space) && interval(r));
  list(data.processes, 'start end', 'processes', interval);
  list(data.outages, 'start end halfOpen success clear', 'outages', r => {
    const t = x => x === null || (time(x) && x >= r.start);
    return time(r.start) && (r.end === null || interval(r)) && t(r.halfOpen) && t(r.success) && t(r.clear) &&
      (r.halfOpen === null ? r.success === null && r.clear === null :
        (r.success === null || r.success >= r.halfOpen) && (r.clear === null || r.clear >= r.halfOpen));
  });
  keyed(list(data.memory, 'day deltaBytes', 'memory', r => code(r.day) && r.day <= data.days &&
    (r.deltaBytes === null || Number.isSafeInteger(r.deltaBytes))), 'memory', r => r.day);
  keyed(list(data.controls, 'job copy path passed', 'controls', r =>
    jobs.has(r.job) && code(r.copy) && literal('human', 'system')(r.path) && bit(r.passed)),
    'controls', r => r.job + '/' + r.path);
  keyed(list(data.drills, 'id flow event passed', 'drills', r =>
    code(r.id) && !jobs.has(r.id) && flows.includes(r.flow) && plan.faults[r.flow].includes(r.event) && bit(r.passed)),
    'drills');
  return { clock, jobs, attempts, receipts };
}
