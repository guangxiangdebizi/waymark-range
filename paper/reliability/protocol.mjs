import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const minute = 60_000;
export const hour = 60 * minute;
export const slots = ['mixed-1', 'all-write-1', 'all-write-2', 'mixed-2'].map((id, order) => ({
  id, order: order + 1, load: id.slice(0, -2), repetition: Number(id.at(-1)),
}));
export const plan = {
  schema: 'range-reliability/1', slots, agents: 30, seedBytes: 100 * 1024 ** 2, hours: 72,
  sampleMinutes: 1, warmupMinutes: 5, engine: 'server', targetHours: 72 * slots.length,
};
export const digest = value => createHash('sha256').update(value).digest('hex');
export const fileDigest = name => digest(readFileSync(name));
export const shouldWrite = (load, lane, turn) => load === 'all-write' || (lane + turn) % 3 === 0;
export function writeCount(load, lane, turns) {
  if (load === 'all-write') return turns;
  const first = (3 - lane % 3) % 3;
  return Math.floor((turns + 2 - first) / 3);
}
export function median(values) {
  if (!values.length) return null;
  const ordered = [...values].sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return ordered.length % 2 ? ordered[mid] : (ordered[mid - 1] + ordered[mid]) / 2;
}

// Use actual sample hours; a missing hour does not compress the time axis.
function trend(hours, field) {
  const points = hours.filter(h => h[field] !== null);
  const slopes = [];
  for (let i = 0; i < points.length; i++) for (const next of points.slice(i + 1)) {
    const start = points[i];
    slopes.push((next[field] - start[field]) / (next.hour - start.hour));
  }
  return {
    hours: points.length, medianSlopePerHour: median(slopes),
    firstToLast: points.length > 1 ? points.at(-1)[field] - points[0][field] : null,
  };
}

export function describe(rows, continuous) {
  const counters = ['attempts', 'right', 'strays', 'failed'];
  const fields = ['privateMb', 'handles', 'processes', 'stepsPerMinute', 'inFlight', 'ledgerMiB'];
  const sums = records => Object.fromEntries(counters.map(k => [k, records.reduce((n, r) => n + r[k], 0)]));
  const buckets = Map.groupBy(rows, r => Math.floor((r.minuteIndex - 1) / 60) + 1);
  const hours = Array.from({ length: plan.hours }, (_, i) => {
    const group = buckets.get(i + 1) ?? [];
    const values = Object.fromEntries(fields.map(k => [k, median(group.map(r => r[k]).filter(Number.isFinite))]));
    return { hour: i + 1, samples: group.length, ...sums(group), ...values };
  });
  const totals = sums(rows);
  return {
    totals: {
      ...totals, rightPerAttempt: totals.attempts ? totals.right / totals.attempts : null,
      siteReceipts: rows.length && rows.every(r => Number.isSafeInteger(r.receipts))
        ? rows.reduce((n, r) => n + r.receipts, 0) : null,
      timeoutFailures: rows.length && rows.every(r => Number.isSafeInteger(r.failures.timeout))
        ? rows.reduce((n, r) => n + r.failures.timeout, 0) : null,
    },
    hours: rows.length ? hours : [],
    trends: continuous ? Object.fromEntries(fields.map(k => [k, trend(hours, k)])) : null,
  };
}
