import { createHash } from 'node:crypto';

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const webDigest = '7b50386fd69163dbc05d615d834df4c6ed2c35596e97a1b10d17451c02537652';
export const workDigest = 'e38154aec483f6bd6695b974d46035ff543c02cf5c864a84122ff87fcc6586a2';
export const primary = ['R', 'L0', 'L1', 'D', 'L2', 'L3'];
export const mechanism = ['L1d', 'L1c', 'L2s'];
const workflowKinds = ['lookup', 'navigation', 'form', 'edit', 'filter', 'cross-page'];
const indices = n => Array.from({ length: n }, (_, i) => i);

export function validateDesign(config) {
  if (!config || Object.keys(config).sort().join() !== 'models,reps,seed,study' ||
      !Array.isArray(config.models) || config.models.length < 2 || new Set(config.models).size !== config.models.length ||
      !Number.isSafeInteger(config.reps) || config.reps < 3 ||
      ![config.study, config.seed, ...config.models].every(s => typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(s)))
    throw Error('Expected study, seed, at least two distinct model IDs and at least three repetitions');
  return config;
}

export function designs(input, web, work) {
  const base = validateDesign(input);
  if (web.length !== 812 || new Set(web.map(t => t.task_id)).size !== 812 ||
      web.some(t => !Number.isInteger(t.task_id) || t.task_id < 0 || t.task_id >= 812)) throw Error('Invalid WebArena IDs');
  if (work.taskTypes.length !== 33 || work.rows.length !== 330 ||
      new Set(work.rows.map(r => r.task_id + ':' + r.position)).size !== 330) throw Error('Invalid WorkArena positions');
  return [
    { ...base, benchmark: 'webarena', release: 'webarena@dce0468/test.raw.json@' + webDigest.slice(0, 12),
      tasks: web.map(t => ({ id: String(t.task_id) })), arms: [...primary, ...mechanism] },
    { ...base, benchmark: 'workarena', release: work.release,
      tasks: work.taskTypes.map(id => ({ id, seeds: 10 })), arms: [...primary] },
  ];
}

// Additional comparators are reservations, never dispatched as native arms.
export function* companionSlots(plans) {
  for (const p of plans) for (const task of p.tasks) for (const position of indices(task.seeds ?? 1))
    for (const rep of indices(p.reps)) {
      const key = { benchmark: p.benchmark, task: task.id, position, rep };
      for (const arm of ['no-action', 'reference-action']) yield { ...key, kind: 'background', arm };
      for (const model of p.models) {
        yield { ...key, kind: 'external', model, arm: 'BrowserGym' };
        if (p.benchmark === 'webarena') yield { ...key, kind: 'retrieval', model, arm: 'retrieval-control' };
      }
    }
  const { reps, models } = plans[0];
  for (const model of models) for (const rep of indices(reps))
    for (const category of workflowKinds) for (const family of indices(5)) {
      const key = { benchmark: 'reuse', model, rep, category, family };
      for (const i of indices(3)) yield { ...key, kind: 'source', arm: 'L2', index: i + 1 };
      yield { ...key, kind: 'candidate', arm: 'L3', conditional: true };
      for (const arm of ['L2', 'memory-control', 'L3']) for (const i of indices(10))
        yield { ...key, kind: 'order', arm, index: i + 1, prefix: [1, 2, 5, 10].includes(i + 1) };
    }
}

export function inventory(plans) {
  const counter = {};
  for (const { kind } of companionSlots(plans)) counter[kind] = (counter[kind] ?? 0) + 1;
  const [web, work] = plans;
  const size = p => p.tasks.reduce((n, t) => n + (t.seeds ?? 1), 0) * p.models.length * p.reps;
  const core = {
    webMain: size(web) * primary.length, webSingleOpenings: size(web) * 2,
    workMain: size(work) * primary.length, browserGym: counter.external, reuseSources: counter.source,
    reuseOrders: counter.order,
  };
  const extensions = { sameAssertion: size(web), retrieval: counter.retrieval };
  const base = Object.values(core).reduce((n, x) => n + x, 0);
  return { core, extensions, base, total: base + extensions.sameAssertion + extensions.retrieval,
    background: counter.background, conditionalValidation: counter.candidate,
    nativePlanned: size(web) * web.arms.length + size(work) * work.arms.length };
}

export function analyses(api, p, clusters, prices, routes, settings) {
  const { seed, ...expected } = p;
  const { MAIN_PAIRS, MECHANISM_PAIRS, SINGLE_OPENING_PAIRS, CONFIRMATORY_DRAWS, draftSpec } = api;
  const isWeb = p.benchmark === 'webarena';
  const contrasts = MAIN_PAIRS.map(([treatment, control]) => ({ id: treatment + '-' + control, kind: 'pair', treatment, control }));
  const members = p.models.flatMap(model => contrasts.map(c => ({ model, contrast: c.id })));
  if (isWeb) {
    for (const [treatment, control] of [...MECHANISM_PAIRS, ...SINGLE_OPENING_PAIRS]) {
      const id = treatment + '-' + control;
      if (!contrasts.some(c => c.id === id)) contrasts.push({ id, kind: 'pair', treatment, control });
    }
    contrasts.push({ id: 'delta-x-conditional', kind: 'interaction_2x2', both: 'L1', first: 'L1d', second: 'L1c', none: 'L0' });
  }
  const currencies = [...new Set(p.models.map(m => prices.table.models[m]?.currency))];
  if (!currencies[0] || currencies.length !== 1) throw Error('Reference prices must cover every model in one currency');
  if (Object.keys(routes).length !== p.models.length ||
      !p.models.every(m => /^(gateway|openai-responses|openai-chat):[a-zA-Z0-9_.-]+(:[a-zA-Z0-9_./@-]+)?$/.test(routes[m])) ||
      new Set(Object.values(routes)).size !== p.models.length) throw Error('Require distinct public provider route labels for every model');
  if (Object.keys(settings).sort().join() !== 'alpha,draws,qualityMargin' ||
      !Number.isSafeInteger(settings.draws) || settings.draws < CONFIRMATORY_DRAWS ||
      !Number.isFinite(settings.alpha) || settings.alpha <= 0 || settings.alpha >= 1 ||
      !(settings.qualityMargin === null || (Number.isFinite(settings.qualityMargin) && settings.qualityMargin >= 0 && settings.qualityMargin < 1)))
    throw Error('Invalid predeclared analysis settings');
  return draftSpec({
    cohort: p.study + '-' + p.benchmark, prices: prices.bytes, currencies, expected, model_routes: routes,
    clusters, cluster_key: isWeb ? 'template_text' : 'task_type',
    cluster_source: isWeb ? { kind: 'webarena-pinned-manifest', manifest_sha256: webDigest }
      : { kind: 'declared', note: 'L1 task type within category; occurrences and positions retained.' },
    contrasts, family: { id: p.benchmark + '-primary', kind: isWeb ? 'webarena-main' : 'declared', currency: currencies[0], members },
    bootstrap_seed: seed + '-bootstrap', permutation_seed: seed + '-permutation',
    alpha: settings.alpha, B: settings.draws, P: settings.draws, quality_margin: settings.qualityMargin,
  });
}
