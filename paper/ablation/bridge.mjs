import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, isDeepStrictEqual as same } from 'node:util';
import { analyses, companionSlots, designs, inventory, sha256, webDigest, workDigest } from './design.mjs';
import { aggregate } from './evidence.mjs';

const base = resolve('benchmarks/ablation');
const load = name => import(pathToFileURL(join(base, name + '.ts')).href);
const json = file => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const save = (file, bytes) => writeFileSync(file, bytes, { flag: 'wx' });
const saveJson = (dir, name, value) => save(join(dir, name), JSON.stringify(value, null, 2) + '\n');
const lines = values => Array.from(values, v => JSON.stringify(v) + '\n').join('');
const check = (ok, message) => { if (!ok) throw Error(message); };
const hashFile = file => sha256(readFileSync(file));
const print = data => console.log(JSON.stringify(data, null, 2));
const fresh = dir => {
  mkdirSync(dirname(dir), { recursive: true });
  mkdirSync(dir);
};

async function prepare(input, raw) {
  const pin = await load('webarena/pin');
  const official = await load('webarena/rawManifest');
  const curriculum = await load('workarena/curriculum');
  const planner = await load('plan');
  const spec = await load('analysis/spec');
  const protocol = await load('protocol');
  check(protocol.PROTOCOL_ID === 'wm-ablation-protocol/4', 'The Waymark protocol must be v4');
  check(sha256(raw) === webDigest && pin.RAW_MANIFEST_SHA256 === webDigest, 'WebArena source changed');
  const web = official.parseRawManifest(raw);
  const work = curriculum.loadCurriculum();
  check(work.sha256 === workDigest, 'WorkArena source changed');
  const plans = designs(input, web, work);
  check(plans[0].release === pin.WEBARENA_RELEASE, 'Unexpected WebArena release');
  const clusters = {
    webarena: spec.webarenaClusterMap(raw, plans[0].tasks.map(t => t.id)),
    workarena: Object.fromEntries(work.taskTypes.map(id => [id, { cluster: id, stratum: work.meta.categories[id] }])),
  };
  const manifest = {
    schema: 'range-cost-freeze/1', design: input, waymark: json('package.json').version,
    sourceDigest: (await load('manifest')).sourceDigest(),
    protocol: { id: protocol.PROTOCOL_ID, digest: protocol.PROTOCOL_SHA256 },
    webDigest, workDigest, inventory: inventory(plans), benchmarks: {},
    companionDigest: sha256(lines(companionSlots(plans))),
    curriculumDigest: sha256(lines(work.rows)), execution: 'plan-only',
  };
  for (const p of plans) {
    const map = clusters[p.benchmark];
    const cells = planner.expandPlan(p);
    manifest.benchmarks[p.benchmark] = {
      cells: cells.length, cellsDigest: sha256(lines(cells)), release: p.release, clusterDigest: sha256(JSON.stringify(map)),
      clusters: new Set(Object.values(map).map(x => x.cluster)).size,
      strata: new Set(Object.values(map).map(x => x.stratum)).size,
    };
  }
  const digest = sha256(JSON.stringify(manifest));
  function verify(dir, expected) {
    check(expected === digest && same(json(join(dir, 'freeze.json')), manifest), 'Plan does not match the supplied study digest');
    check(hashFile(join(dir, 'comparators.jsonl')) === manifest.companionDigest, 'Companion schedule changed');
    check(hashFile(join(dir, 'curriculum.jsonl')) === manifest.curriculumDigest, 'Official seed mapping changed');
    for (const p of plans) {
      const run = join(dir, p.benchmark);
      const { file, cells } = planner.loadPlan(run);
      const summary = manifest.benchmarks[p.benchmark];
      check(file.schema === 'wm-ablation-plan/1' && same(p, file.config) &&
        file.count === summary.cells && cells.length === summary.cells && file.cells_sha256 === summary.cellsDigest &&
        hashFile(join(run, 'plan.jsonl')) === summary.cellsDigest, 'Native schedule changed');
      check(same(json(join(run, 'clusters.json')), clusters[p.benchmark]), 'Cluster assignment changed');
    }
  }
  function write(dir) {
    fresh(dir);
    for (const p of plans) {
      const run = join(dir, p.benchmark);
      planner.writePlan(run, p);
      saveJson(run, 'clusters.json', clusters[p.benchmark]);
    }
    save(join(dir, 'comparators.jsonl'), lines(companionSlots(plans)));
    save(join(dir, 'curriculum.jsonl'), lines(work.rows));
    saveJson(dir, 'freeze.json', manifest);
    verify(dir, digest);
  }
  return { plans, manifest, digest, write, verify, spec, clusters, work };
}

async function validateRoutes(study, routes, prices) {
  const missing = study.manifest.design.models.filter(m => !Object.hasOwn(prices.table.models, m));
  check(!missing.length, 'Missing reference price for: ' + missing.join(', ') + '. No substitution.');
  const protocol = await load('protocol');
  const gateway = await load('gateway/normalize');
  const mapping = gateway.GATEWAY_MAPPING_V1.version + '@' + gateway.mappingSha(gateway.GATEWAY_MAPPING_V1).slice(0, 12);
  for (const model of study.manifest.design.models) {
    const route = routes[model];
    const kind = typeof route === 'string' ? route.split(':')[0] : '';
    const price = prices.table.models[model];
    check(kind !== 'scripted' && protocol.BILLING_BINDINGS[kind]?.price_provider === price.provider &&
      route === kind + ':' + model + (kind === 'gateway' ? ':' + mapping : '') &&
      (model !== 'deepseek-flash' || kind === 'gateway'), 'Route does not match the model, provider or mapping: ' + model);
  }
}

async function register(o, study, raw) {
  const routes = json(o.routes), settings = json(o.settings);
  const prices = (await load('prices')).parsePriceTable(readFileSync(o.prices), 'reference');
  await validateRoutes(study, routes, prices);
  const registrations = study.plans.map(p => {
    const reg = analyses(study.spec, p, study.clusters[p.benchmark], prices, routes, settings);
    const errors = [...study.spec.validateSpec(reg), ...study.spec.clusterSourceProblems(reg, () => raw)];
    check(!errors.length, errors.join('; '));
    return [p.benchmark, reg, study.spec.analysisSha(reg)];
  });
  fresh(o.out);
  const receipt = { study: study.digest, registrations: {}, externalRegistrationProven: false };
  for (const [name, reg, digest] of registrations) {
    const path = join(o.out, name + '.json');
    save(path, JSON.stringify(reg, null, 2) + '\n');
    study.spec.loadSpec(path, digest);
    receipt.registrations[name] = digest;
  }
  saveJson(o.out, 'digests.json', receipt);
  print(receipt);
}

async function audit(o, study, raw) {
  const reg = study.spec.loadSpec(o.registration, o['registration-sha']);
  const plan = study.plans.find(p => p.benchmark === reg.expected.benchmark);
  check(plan && same({ ...reg.expected, seed: plan.seed }, plan) &&
    same(reg.clusters, study.clusters[plan.benchmark]), 'Registration is for different cells or clusters');
  const errors = [...study.spec.validateSpec(reg), ...study.spec.clusterSourceProblems(reg, () => raw)];
  check(!errors.length, 'Registration failed native validation');
  const tables = json(join(o.tables, 'index.json'));
  check(tables.schema === 'wm-ablation-tables/2' && tables.root_sha256 === o.root &&
    tables.analysis_sha256 === o['registration-sha'] && tables.roots?.length === 1 && tables.roots[0] === o.root,
    'Snapshot and table provenance do not agree');
  check(tables.files.every(f => /^[a-zA-Z0-9_.-]+$/.test(f.path) && basename(f.path) === f.path), 'Invalid table path');
  const snapshot = (await load('dataset')).loadPublished(o.snapshot, o.root);
  const ds = (await load('verifyLedger')).verifySnapshot(snapshot, 'publishable');
  check(ds.ok && ds.root_sha256 === o.root, 'Evidence did not pass publishable verification');
  check(same(ds.plan?.cells, (await load('plan')).expandPlan(plan)), 'Evidence does not match the randomized plan');
  const invariant = ds.run?.invariant;
  check(invariant?.executor === 'browser' && invariant.price_table?.synthetic === false &&
    invariant.source_sha256 === study.manifest.sourceDigest && invariant.waymark_version === study.manifest.waymark,
    'Browser execution, price basis or source differs from the freeze');
  if (plan.benchmark === 'workarena') {
    const expected = new Map(study.work.rows.map(row => [row.task_id + ':' + row.position, row]));
    for (const entry of invariant.seed_mapping) {
      const key = entry.task_id + ':' + entry.position, target = expected.get(key);
      check(target && entry.official_seed === target.official_seed && entry.order === target.order, 'Official seed mismatch');
      expected.delete(key);
    }
    check(!expected.size, 'Missing official seed mappings');
  }
  const prices = (await load('prices')).parsePriceTable(snapshot.files.get('frozen/prices.json'), 'frozen prices');
  await validateRoutes(study, reg.model_routes, prices);
  const expectedReg = analyses(study.spec, plan, study.clusters[plan.benchmark], prices, reg.model_routes,
    { alpha: reg.alpha, qualityMargin: reg.quality_margin, draws: reg.B });
  check(same(reg, expectedReg), 'Changed family, mechanism contrasts or inference policy');
  const api = await load('analysis/facts');
  const facts = api.buildFacts(ds, reg, { rawManifest: () => raw });
  check(api.factsSha(facts) === tables.facts_sha256, 'Facts digest differs');
  // recheckTables uses the native cache, never a live download. Require the pinned bytes there.
  if (plan.benchmark === 'webarena') (await load('webarena/pin')).loadPinnedManifest();
  const audit = (await load('analysis/recheck')).recheckTables(o.snapshot, o.tables, reg, o['registration-sha']);
  check(audit.ok && !audit.admission.length, 'Independent recount failed or the registration is diagnostic');
  const stats = await load('analysis/tables');
  const calculated = stats.contrastTables(facts, reg, { table: '2', scope: 'registration',
    contrasts: reg.contrasts.filter(study.spec.isMainContrast).map(row => row.id),
    metrics: ['business_success'], costs: true, draws: stats.drawsFor(facts, reg, 'registration') });
  const family = stats.familyRows(calculated.rows, reg, { complete: facts.formal, why: null });
  check(family.length === reg.family.members.length && family.every(r => r.confirmatory === true) &&
    (await load('analysis/render')).toCsv(family) === readFileSync(join(o.tables, '2-family.csv'), 'utf8'),
    'Confirmatory contrasts could not be independently reproduced');
  const result = aggregate(ds.plan.cells, facts, tables, reg.currencies[0]);
  // The current upstream library has only a connectivity contract. Never certify transfer from its label.
  const status = { paperReady: false, libraryValidity: invariant.library?.validity ?? 'unverified',
    limit: 'Separate held-out transfer evidence is required for L3.' };
  fresh(o.out);
  saveJson(o.out, 'cost.json', { study: study.digest, root: o.root, registration: o['registration-sha'], ...status, ...result });
  print({ ...status, cells: facts.cells.length, groups: result.groups.length, priceBasis: result.priceBasis });
}

async function main() {
  const command = process.argv[2];
  const keys = ['design', 'manifest', 'out', 'plan', 'digest', 'routes', 'prices', 'settings', 'registration', 'registration-sha', 'snapshot', 'root', 'tables'];
  const { values: o } = parseArgs({ args: process.argv.slice(3), options: Object.fromEntries(keys.map(k => [k, { type: 'string' }])) });
  const raw = readFileSync(o.manifest);
  const study = await prepare(command === 'plan' ? json(o.design) : json(join(o.plan, 'freeze.json')).design, raw);
  if (command === 'plan') study.write(o.out);
  else study.verify(o.plan, o.digest);
  if (command === 'register') return register(o, study, raw);
  if (command === 'audit') return audit(o, study, raw);
  print({ ...study.manifest, digest: study.digest });
}

try { await main(); }
catch (e) { console.error(e.message); process.exitCode = 1; }
