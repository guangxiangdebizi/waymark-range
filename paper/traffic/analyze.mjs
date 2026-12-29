import { rng } from '../../work/src/rng.mjs';
import { arms, check, tokenizers } from './meter.mjs';

export function schedule(cases, seeds) {
  check(seeds.length && seeds.every(Number.isSafeInteger) && new Set(seeds).size === seeds.length, 'seeds must be distinct integers');
  check(cases.length && new Set(cases).size === cases.length, 'duplicate or empty scenarios');
  return seeds.flatMap(seed => rng('traffic/cases/' + seed).shuffle(cases).flatMap(scenario =>
    rng('traffic/arms/' + seed + '/' + scenario).shuffle(arms).map((arm, position) =>
      ({ seed, scenario, arm, position: position + 1 }))));
}

const sum = (xs, get) => xs.reduce((n, x) => n + get(x), 0);
const key = row => [row.seed, row.scenario].join(':');
const identity = row => [key(row), row.arm].join(':');
const ratio = (n, d) => d ? n / d : null;
const input = row => row.calls.filter(c => c.tool === 'read');

function validate(row) {
  check(Array.isArray(row.calls) && typeof row.ok === 'boolean', 'invalid record');
  for (const call of row.calls) {
    check(['read', 'tabs', 'act'].includes(call.tool), 'unexpected call');
    for (const t of tokenizers) {
      const valid = n => Number.isSafeInteger(n) && n >= 0;
      check(valid(call.args?.[t]) && (call.reply === null || valid(call.reply?.[t])), 'invalid token count');
    }
  }
  if (!row.ok) return;
  check(row.calls.every(c => c.status === 'received' && c.reply !== null) &&
    /^[0-9a-f]{64}$/.test(row.payload) && row.checks?.length && row.checks.every(c => c.ok), 'invalid success evidence');
  const expected = { grouped: [10], section: [4, 4, 2], field: Array(10).fill(1) }[row.arm];
  const reserved = row.outcome === 'reserved';
  if (reserved) expected.push(1);
  check(JSON.stringify(input(row).map(c => c.fields)) === JSON.stringify(expected), 'unexpected read partition');
  const order = ['tabs', 'act', 'act', ...expected.slice(0, reserved ? -1 : undefined).map(() => 'read')];
  if (reserved) order.push('act', 'read');
  check(order.join() === row.calls.map(c => c.tool).join(), 'unexpected action sequence');
}

function totals(rows, name) {
  const calls = rows.flatMap(row => row.calls);
  const read = calls.filter(c => c.tool === 'read'), known = calls.filter(c => c.reply);
  return {
    cases: rows.length, calls: calls.length, reads: read.length, missingReplies: calls.length - known.length,
    args: sum(calls, c => c.args[name]), observedReplies: sum(known, c => c.reply[name]),
    observedReadReplies: sum(known.filter(c => c.tool === 'read'), c => c.reply[name]),
  };
}

export function analyze(plan, rows) {
  const expected = new Map(plan.map(job => [identity(job), job]));
  check(expected.size === plan.length, 'duplicate jobs');
  const seen = new Map();
  for (const row of rows) {
    const id = identity(row), job = expected.get(id);
    check(job && job.position === row.position && !seen.has(id), 'duplicate or unexpected result');
    validate(row);
    seen.set(id, row);
  }
  const matched = [], excluded = [];
  for (const [id, jobs] of Map.groupBy(plan, key)) {
    check(jobs.length === arms.length && arms.every(a => jobs.some(j => j.arm === a)), 'incomplete plan');
    const block = jobs.map(job => seen.get(identity(job)));
    const missing = jobs.filter((_, i) => !block[i]).map(j => j.arm);
    const failed = block.filter(r => r && !r.ok).map(r => r.arm);
    const diverged = new Set(block.filter(r => r?.ok).map(r => r.payload + ':' + r.outcome)).size > 1;
    if (missing.length || failed.length || diverged) excluded.push({ id, missing, failed, diverged });
    else matched.push(Object.fromEntries(block.map(r => [r.arm, r])));
  }
  const tables = tokenizers.map(tokenizer => {
    const paired = Object.fromEntries(arms.map(arm => [arm, totals(matched.map(m => m[arm]), tokenizer)]));
    const contrasts = [['grouped', 'field'], ['grouped', 'section'], ['section', 'field']].map(([policy, reference]) => {
      const reductions = matched.map(m => {
        const p = totals([m[policy]], tokenizer), r = totals([m[reference]], tokenizer);
        return ratio(r.observedReplies - p.observedReplies, r.observedReplies);
      });
      const p = paired[policy], r = paired[reference];
      return {
        policy, reference,
        pooledReplyReduction: ratio(r.observedReplies - p.observedReplies, r.observedReplies),
        pooledReadReplyReduction: ratio(r.observedReadReplies - p.observedReadReplies, r.observedReadReplies),
        equalBlockReplyReduction: reductions.includes(null) ? null : ratio(sum(reductions, n => n), reductions.length),
        smaller: reductions.filter(n => n > 0).length, same: reductions.filter(n => n === 0).length,
        larger: reductions.filter(n => n < 0).length,
      };
    });
    return { tokenizer, observed: Object.fromEntries(arms.map(a => [a, totals(rows.filter(r => r.arm === a), tokenizer)])),
      paired, contrasts };
  });
  return {
    schema: 'waymark-e1b/1', measurement: 'MCP content text and tool arguments, not billed usage',
    planned: plan.length, recorded: rows.length, succeeded: rows.filter(r => r.ok).length,
    missing: plan.length - rows.length, failed: rows.filter(r => !r.ok).length,
    pairedBlocks: matched.length, excluded, tables, complete: !excluded.length,
  };
}
