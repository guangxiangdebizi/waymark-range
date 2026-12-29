import assert from 'node:assert/strict';
import { test } from 'node:test';
import config from './design.json' with { type: 'json' };
import { aggregate } from './evidence.mjs';
import { analyses, companionSlots, designs, inventory } from './design.mjs';
import routes from './routes.json' with { type: 'json' };
import settings from './settings.json' with { type: 'json' };

// Schema fixtures only; never run as an official curriculum.
const web = Array.from({ length: 812 }, (_, task_id) => ({ task_id }));
const taskTypes = Array.from({ length: 33 }, (_, i) => 'task-' + i);
const work = { release: 'fixture', taskTypes, rows: taskTypes.flatMap(task_id =>
  Array.from({ length: 10 }, (_, position) => ({ task_id, position }))) };
const plans = designs(config, web, work);

test('planned slots, non-model windows and conditional candidates remain separate', () => {
  const n = inventory(plans);
  assert.equal(n.core.webMain, 29232);
  assert.equal(n.core.workMain, 11880);
  assert.equal(n.base, 63648);
  assert.equal(n.total, 73392);
  assert.equal(n.nativePlanned, 55728);
  assert.equal(n.background, 6852);
  assert.equal(n.conditionalValidation, 180);
  const rows = [...companionSlots(plans)];
  assert.equal(new Set(rows.map(x => JSON.stringify(x))).size, rows.length);
  assert.equal(rows.filter(r => r.kind === 'source').length, 540);
  assert.equal(rows.filter(r => r.prefix).length, 180 * 3 * 4);
  assert.ok(rows.every(r => r.kind !== 'background' || !r.model));
  assert.equal(inventory(designs({ ...config, reps: 6 }, web, work)).total, 2 * n.total);
});

test('no reduced, repeated, malformed, silently extended or partial designs', () => {
  for (const bad of [{ models: ['a'] }, { models: ['a', 'a'] }, { reps: 2 }, { seed: '' }, { typo: 1 }])
    assert.throws(() => designs({ ...config, ...bad }, web, work));
  assert.throws(() => designs(config, web.slice(1), work));
  assert.throws(() => designs(config, [...web.slice(1), web[1]], work));
  assert.throws(() => designs(config, web, { ...work, rows: work.rows.slice(0, -1) }));
});

test('five primary pairs per model, never promote mechanism checks into the family', () => {
  const api = { MAIN_PAIRS: [['L0', 'R'], ['L1', 'L0'], ['D', 'L1'], ['L2', 'D'], ['L3', 'L2']],
    MECHANISM_PAIRS: [['L2', 'D'], ['L2', 'L2s']], SINGLE_OPENING_PAIRS: [['L1c', 'L0'], ['L1d', 'L0']],
    draftSpec: x => x, CONFIRMATORY_DRAWS: 10000 };
  const prices = { table: { models: Object.fromEntries(config.models.map(m => [m, { currency: 'USD' }])) } };
  const reg = (cfg, cost = prices, p = plans[0]) => analyses(api, p, {}, cost, routes, cfg);
  const spec = reg(settings);
  assert.equal(spec.family.members.length, 10);
  assert.ok(spec.contrasts.some(c => c.kind === 'interaction_2x2'));
  assert.equal(spec.contrasts.filter(c => c.id === 'L2-D').length, 1);
  assert.equal(reg(settings, prices, plans[1]).contrasts.length, 5);
  assert.throws(() => reg(settings, { table: { models: {} } }));
  assert.throws(() => reg({ ...settings, draws: 9999 }));
});

function example() {
  const plan = ['a', 'b', 'c'].map(key => ({ key, coords: { task_id: key, seed_position: 0 } }));
  const facts = {
    schema: 'wm-ablation-facts/2', formal: true, synthetic: false,
    cells: plan.map(({ key, coords }, i) => ({
      key, ...coords, model: 'example', arm: 'R', stratum: 'forms', started: true, sealed: true,
      synthetic: false, integrity: false, infrastructure: false, models_unexpected: [], cost_gaps: 0,
      business: ['success', 'failure', 'not_judgeable'][i], protocol: 'completed', strict: !i, verifiable: i !== 2,
      expected_initial_sha256: 'x', initial_sha256: ['x'], cost: { USD: String(4 + i) }, official: null,
    })),
    requests: plan.map(({ key }) => ({ cell: key, event: key, synthetic: false })),
    allocations: plan.map(({ key }, i) => ({ event: key, cell: key, state: 'priced', currency: 'USD', amount: String(4 + i) })),
  };
  const tables = { formal: true, confirmatory: true, coverage: {
    complete: true, registered_cells: 3, cells_present: 3, cells_in_scope: 3,
  }, totals: { USD: { cost_total_nano: '15' } }, currencies: ['USD'] };
  return { plan, facts, tables };
}
const calc = ({ plan, facts, tables }) => aggregate(plan, facts, tables, 'USD');

test('failed, unknown and retried work costs stay in the numerator; zero success is undefined', () => {
  const input = example();
  input.facts.requests.push({ cell: 'a', event: 'a', synthetic: false });
  const result = calc(input);
  assert.equal(result.paidAmount, null);
  const g = result.groups[0];
  assert.deepEqual(g.perBusinessSuccessNano, { numerator: '15', denominator: 1 });
  assert.equal(g.nonSuccessCostNano, '11');
  assert.equal(g.unknown, 1);
  assert.equal(g.conflicts, 1);
  Object.assign(input.facts.cells[0], { business: 'failure', strict: false });
  assert.equal(calc(input).groups[0].perBusinessSuccessNano, null);
});

test('partial, synthetic, unpriced, double-counted and incomparable inputs cannot pass', () => {
  for (const change of [
    r => r.facts.cells.pop(), r => r.tables.confirmatory = false, r => r.tables.coverage.complete = false,
    r => r.facts.cells[1].cost_gaps++, r => r.facts.cells[0].initial_sha256.push('other'),
    r => r.facts.cells[1].models_unexpected.push('drift'), r => r.facts.cells[2].sealed = false,
    r => r.facts.allocations[1].amount = '12', r => r.facts.allocations[1].currency = 'CNY',
    r => r.facts.allocations.push(r.facts.allocations[0]), r => r.facts.requests[0].synthetic = true,
    r => r.facts.allocations[0].state = 'unknown', r => r.facts.cells[1].synthetic = true,
    r => r.facts.cells[1].infrastructure = true, r => r.tables.totals.USD.cost_total_nano = '10',
  ]) {
    const input = example();
    change(input);
    assert.throws(() => calc(input), /withheld/);
  }
});
