import { createHash } from 'node:crypto';
import { rng } from './rng.mjs';

export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
}
export const digest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');

function keys(obj, allowed, where) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw Error(where + ': expected object');
  for (const key of Object.keys(obj)) if (!allowed.includes(key)) throw Error(where + ': unknown key ' + key);
}

function list(values, test, label, empty = false) {
  if (!Array.isArray(values) || (!empty && !values.length) || values.some(v => !test(v)) ||
      new Set(values).size !== values.length) throw Error(label + ': expected distinct valid levels');
  return values;
}

const positive = n => Number.isSafeInteger(n) && n > 0;
const oneOf = (...values) => x => values.includes(x);
const defaults = { device: [oneOf('desktop', 'phone'), ['desktop']] };

// An axis can only change a site that explicitly supports that variation.
const families = {
  handoff: {
    axes: { ...defaults, visit: [positive, [1]], guidance: [oneOf('auto', 'compact', 'expanded'), ['auto']] },
    bind(s, { device, visit, guidance }) {
      return { ...s, phone: device === 'phone', options: { ...s.options, visit, guidance } };
    },
  },
  timeline: {
    axes: { ...defaults, deadlineMinutes: [positive, [30]], distanceMinutes: [positive, [1]] },
    bind(s, { device, deadlineMinutes, distanceMinutes }) {
      const offsetMinutes = Math.sign(s.options.offsetMinutes) * distanceMinutes;
      if (!Number.isSafeInteger(deadlineMinutes + offsetMinutes) || deadlineMinutes + offsetMinutes < 0)
        throw Error(s.id + ': return must fall within the supported business clock');
      return { ...s, phone: device === 'phone', options: { ...s.options, deadlineMinutes, offsetMinutes } };
    },
  },
  native: { axes: {}, bind: s => s },
};

function grid(axes, levels) {
  return Object.entries(axes).reduce((rows, [key, [accept, fallback]]) => {
    const values = list(Object.hasOwn(levels, key) ? levels[key] : fallback, accept, key);
    return rows.flatMap(row => values.map(value => ({ ...row, [key]: value })));
  }, [{}]);
}

export function compile(config, scenarios, drivers) {
  keys(config, ['schema', 'arms', 'seeds', 'followUp', 'holdout', 'suites'], 'plan');
  if (config.schema !== 'waymark-campaign/1') throw Error('Expected waymark-campaign/1');
  const arms = list(config.arms, x => typeof x === 'string' && Object.hasOwn(drivers, x), 'arms');
  const seeds = list(config.seeds, Number.isSafeInteger, 'seeds');
  const followUp = list(config.followUp === undefined ? [] : config.followUp, Number.isSafeInteger, 'followUp', true);
  const holdout = list(config.holdout === undefined ? [] : config.holdout, Number.isSafeInteger, 'holdout', true);
  list([...seeds, ...followUp, ...holdout], Number.isSafeInteger, 'seed sets must be disjoint');
  keys(config.suites, Object.keys(families), 'suites');
  const cells = new Map();
  for (const family of Object.keys(families)) {
    if (!Object.hasOwn(config.suites, family)) continue;
    const options = config.suites[family];
    const { axes, bind } = families[family];
    keys(options, ['cases', ...Object.keys(axes)], family);
    const available = scenarios.filter(s => family === 'native' ? !Object.hasOwn(families, s.job) : s.job === family);
    const ids = available.map(s => s.id);
    const selected = list(Object.hasOwn(options, 'cases') || family === 'native' ? options.cases : ids,
      x => ids.includes(x), family + '.cases');
    for (const s of available.filter(s => selected.includes(s.id))) {
      for (const arm of arms) if (typeof s[drivers[arm].part] !== 'function') throw Error(s.id + ': unsupported arm ' + arm);
      for (const factors of grid(axes, options)) {
        // At the boundary the distance is always zero, not a repeated sample at every distance.
        if (family === 'timeline' && s.options.offsetMinutes === 0) factors.distanceMinutes = 0;
        const scenario = bind(s, factors);
        const cell = { scenario: s.id, factors };
        const id = digest(cell);
        if (!cells.has(id)) cells.set(id, { ...cell, id, fixture: scenario });
      }
    }
  }
  if (!cells.size) throw Error('Empty campaign');
  return { arms, cells, seeds, followUp, holdout };
}

export function phaseJobs(plan, phase, results = []) {
  if (!['baseline', 'followUp', 'holdout'].includes(phase)) throw Error('Unknown phase');
  const seeds = phase === 'baseline' ? plan.seeds : plan[phase];
  const reasons = new Map();
  for (const r of results) if (r.phase === 'baseline' && !r.ok) {
    if (!reasons.has(r.cell)) reasons.set(r.cell, []);
    reasons.get(r.cell).push(r.key);
  }
  const jobs = [];
  for (const cell of plan.cells.values()) {
    if (phase === 'followUp' && !reasons.has(cell.id)) continue;
    for (const seed of seeds) for (const arm of plan.arms) {
      const identity = { phase, cell: cell.id, seed, arm };
      jobs.push({ ...identity, key: digest(identity), scenario: cell.scenario, factors: cell.factors,
        ...(phase === 'followUp' ? { triggeredBy: reasons.get(cell.id).sort() } : {}) });
    }
  }
  return rng(phase + '/' + seeds.join(',')).shuffle(jobs);
}

export function validateRows(plan, rows, fingerprint) {
  const seen = new Set();
  let offset = 0;
  for (const phase of ['baseline', 'followUp', 'holdout']) {
    for (const job of phaseJobs(plan, phase, rows.slice(0, offset))) {
      if (offset === rows.length) return;
      const row = rows[offset++];
      if (!row || row.fingerprint !== fingerprint || seen.has(row.key) || typeof row.ok !== 'boolean' ||
          !Array.isArray(row.checks) || !Number.isFinite(row.ms) || row.ms < 0 ||
          row.checks.some(c => typeof c?.ok !== 'boolean') ||
          !row.metrics || typeof row.metrics !== 'object' || Array.isArray(row.metrics) ||
          ![null, 'driver', 'site', 'judge'].includes(row.failure) || (row.ok && row.failure !== null) ||
          (row.failure === 'driver' && typeof row.error !== 'string') ||
          (row.error !== undefined && !['driver', 'site'].includes(row.failure)) ||
          row.ok !== (row.error === undefined && row.checks.length > 0 && row.checks.every(c => c.ok === true)) ||
          Object.entries(job).some(([k, v]) => digest(row[k] ?? null) !== digest(v)))
        throw Error('Result does not match the frozen plan at row ' + offset);
      seen.add(row.key);
    }
  }
  if (offset !== rows.length) throw Error('Unexpected extra results');
}
