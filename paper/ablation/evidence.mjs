import { isDeepStrictEqual as same } from 'node:util';

const requireEvidence = (ok, label) => { if (!ok) throw Error('Evidence withheld: ' + label); };
function amount(s) {
  requireEvidence(typeof s === 'string' && /^(0|[1-9]\d*)$/.test(s), 'invalid amount');
  return BigInt(s);
}

// The source recount runs before this stricter whole-study gate. Never infer money from text length.
export function aggregate(plan, facts, tables, currency) {
  const n = plan.length;
  const coverage = tables.coverage;
  requireEvidence(n && facts.schema === 'wm-ablation-facts/2' && facts.formal === true &&
    facts.synthetic === false && tables.formal === true && tables.confirmatory === true &&
    coverage.complete === true && [coverage.registered_cells, coverage.cells_present, coverage.cells_in_scope,
      facts.cells.length].every(count => count === n), 'not a complete, non-synthetic, confirmatory study');
  requireEvidence(same(tables.currencies, [currency]), 'currency mismatch');
  const allocations = new Map(), events = new Set(), keys = new Set(), witnesses = new Map();
  for (const e of facts.allocations) {
    requireEvidence(!events.has(e.event), 'repeated event');
    events.add(e.event);
    if (e.state === 'not_sent') continue;
    requireEvidence(e.state === 'priced' && e.cell && e.currency === currency, 'unresolved charge');
    allocations.set(e.cell, (allocations.get(e.cell) ?? 0n) + amount(e.amount));
  }
  const byKey = new Map(facts.cells.map(c => [c.key, c]));
  requireEvidence([...allocations.keys()].every(key => byKey.has(key)), 'unplanned charge');
  requireEvidence(facts.requests.every(r => !r.synthetic && byKey.has(r.cell) && events.has(r.event)), 'unexpected transmission');
  const groups = new Map(), strata = new Map();
  let total = 0n;
  for (const { key, coords } of plan) {
    const c = byKey.get(key);
    requireEvidence(c && !keys.has(key) && Object.entries(coords).every(([k, v]) => c[k] === v), 'unpaired cell');
    keys.add(key);
    requireEvidence(c.started && c.sealed && !c.synthetic && !c.infrastructure && !c.integrity &&
      !c.models_unexpected.length && !c.not_comparable_observations && c.cost_gaps === 0 &&
      ['success', 'failure', 'not_judgeable'].includes(c.business) &&
      ['completed', 'not_completed'].includes(c.protocol) && c.strict === (c.business === 'success' && c.protocol === 'completed'),
    'incomplete or incompatible verdict');
    const task = JSON.stringify([c.task_id, c.seed_position]);
    requireEvidence(c.expected_initial_sha256 && same(c.initial_sha256, [c.expected_initial_sha256]) &&
      (!witnesses.has(task) || witnesses.get(task) === c.expected_initial_sha256), 'initial state changed');
    witnesses.set(task, c.expected_initial_sha256);
    const billed = allocations.get(key);
    if (billed === undefined) {
      requireEvidence(Object.keys(c.cost).length === 0 && ['no_request', 'not_sent'].includes(c.zero_proof), 'unproven zero');
    } else {
      requireEvidence(same(Object.keys(c.cost), [currency]) && amount(c.cost[currency]) === billed, 'cost mismatch');
    }
    total += billed ?? 0n;
    for (const [map, columns] of [[groups, { model: c.model, arm: c.arm }],
      [strata, { model: c.model, arm: c.arm, stratum: c.stratum }]]) {
      const id = JSON.stringify(columns);
      if (!map.has(id)) map.set(id, { ...columns, cells: 0, businessSuccess: 0, strictSuccess: 0,
        protocolCompleted: 0, unknown: 0, officialScored: 0, conflicts: 0, charges: 0n, failedCharges: 0n });
      const summary = map.get(id);
      summary.cells++;
      summary.businessSuccess += Number(c.business === 'success');
      summary.protocolCompleted += Number(c.protocol === 'completed');
      summary.strictSuccess += Number(c.strict);
      summary.unknown += Number(c.business === 'not_judgeable');
      summary.officialScored += Number(Number.isFinite(c.official));
      summary.conflicts += Number(Boolean(c.verifiable) && (c.business === 'success') !== (c.protocol === 'completed'));
      summary.charges += billed ?? 0n;
      if (c.business !== 'success') summary.failedCharges += billed ?? 0n;
    }
  }
  requireEvidence(allocations.size && amount(tables.totals[currency]?.cost_total_nano) === total, 'recount disagrees');
  const finalize = map => [...map.values()].map(({ charges, failedCharges, ...g }) => ({
    ...g, costNano: String(charges), nonSuccessCostNano: String(failedCharges),
    perBusinessSuccessNano: g.businessSuccess ? { numerator: String(charges), denominator: g.businessSuccess } : null,
  }));
  return { schema: 'range-reference-cost/1', priceBasis: 'ledger_time_of_day_reference', paidAmount: null,
    currency, costNano: String(total), groups: finalize(groups), strata: finalize(strata) };
}
