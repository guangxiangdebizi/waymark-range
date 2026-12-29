import { randomUUID, createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Waymark } from '../../work/src/waymark.mjs';
import { listenForBrowser } from '../../work/src/loopback.mjs';
import { digest, fileDigest, hour, minute, plan, shouldWrite, slots } from './protocol.mjs';
import { inspect, protocolId, verify } from './verify.mjs';

const now = () => new Date().toISOString();
const sum = values => values.reduce((x, y) => x + y, 0);
const append = (path, record) => appendFileSync(path, JSON.stringify(record) + '\n', { flush: true });

function sources(source) {
  const manifest = join(source, 'package.json');
  const loader = createRequire(manifest)('tsx/cjs/api');
  const use = name => loader.require('./benchmarks/' + name + '.ts', manifest);
  return {
    ...use('shared/manifest'), ...use('concurrency/ledger'),
    ...use('concurrency/processes'), ...use('concurrency/load'),
  };
}

function freeze(source, chrome) {
  const dist = join(source, 'dist');
  const hash = createHash('sha256');
  for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter(x => x.isFile()).map(x => join(x.parentPath, x.name).slice(dist.length + 1)).sort()) {
    hash.update(JSON.stringify([entry.replaceAll('\\', '/'), fileDigest(join(dist, entry))]));
  }
  const upstream = ['concurrency/load', 'concurrency/ledger', 'concurrency/processes', 'shared/manifest'];
  const local = ['./collect.mjs', './protocol.mjs', '../../work/src/waymark.mjs', '../../work/src/loopback.mjs'];
  return {
    browser: fileDigest(chrome), build: hash.digest('hex'),
    harness: digest(JSON.stringify([
      ...upstream.map(f => fileDigest(join(source, 'benchmarks', f + '.ts'))),
      ...local.map(f => fileDigest(fileURLToPath(new URL(f, import.meta.url)))),
      fileDigest(join(source, 'package-lock.json')),
    ])),
  };
}

export function counter(agents) {
  return {
    lanes: Array(agents).fill(0), writesStarted: 0, completed: 0, inFlight: 0,
    steps: 0, attempts: 0, right: 0, failures: { timeout: 0, other: 0 },
  };
}

// One upstream turn still owns its measurements when it crosses a minute boundary.
export async function turn(agent, load, Measures, totals) {
  const n = totals.lanes[agent.index]++;
  const writes = shouldWrite(load, agent.index, n);
  totals.inFlight++;
  totals.writesStarted += Number(writes);
  const measured = new Measures(false);
  let ok = true;
  try { await agent.turn(n, writes, measured); }
  catch (error) {
    const timeout = error.code === 'TIMEOUT' || error.code === -32001 || /timed out/i.test(error.message);
    totals.failures[timeout ? 'timeout' : 'other']++;
    ok = false;
  } finally {
    for (const key of ['steps', 'attempts', 'right']) totals[key] += measured[key];
    totals.completed++;
    totals.inFlight--;
  }
  return ok;
}

async function telemetry(source, app) {
  const [tree, health] = await Promise.all([
    source.processTree(app.child.pid),
    fetch(app.url + '/api/profiles/health', { signal: AbortSignal.timeout(minute) }).then(r => {
      if (!r.ok) throw Error('Health unavailable');
      return r.json();
    }),
  ]);
  if (!tree || !Array.isArray(health.profiles)) throw Error('Telemetry missing');
  const breakers = {};
  for (const profile of health.profiles) {
    if (Array.isArray(profile.egress)) for (const item of profile.egress) {
      breakers[item.state] = (breakers[item.state] ?? 0) + 1;
    }
  }
  const { privateMb, handles, processes } = tree;
  return { privateMb, handles, processes, breakers };
}

async function measure({ source, app, site, agents, audit, state, save, file, stopped, smoke }) {
  const active = counter(agents.length);
  const workers = [];
  let running = true;
  const duration = smoke ? 1 : state.hours * 60;
  state.range.measuredAt = now();
  const epoch = performance.now();
  let last = counter(agents.length), previousMs = 0;
  save();
  const check = () => {
    if (stopped() || app.child.exitCode !== null || app.child.signalCode) throw Error('Stopped');
  };
  try {
    if (smoke) {
      for (const agent of agents) for (let i = 0; i < 3; i++) await turn(agent, state.range.load, source.Measures, active);
      await sleep(500);
    } else {
      for (const agent of agents) workers.push((async () => {
        while (running && !stopped()) {
          if (!await turn(agent, state.range.load, source.Measures, active)) await sleep(300);
        }
      })());
    }
    for (let index = 1; index <= duration; index++) {
      while (!smoke && performance.now() - epoch < index * minute) {
        check();
        await sleep(Math.min(1000, index * minute - (performance.now() - epoch)));
      }
      check();
      const elapsedMs = Math.floor(performance.now() - epoch), at = now();
      const totals = structuredClone(active);
      const failures = Object.fromEntries(Object.entries(totals.failures).map(([key, n]) => [key, n - last.failures[key]]));
      const delta = key => totals[key] - last[key];
      const strays = site.strays(), receipts = site.typed.length;
      site.typed.length = 0;
      const ledgerBytes = source.ledgerBytes(audit);
      const sample = {
        at, elapsedMs, hours: Math.round(elapsedMs / 3600) / 1000, segment: 1, minuteIndex: index,
        attempts: delta('attempts'), right: delta('right'), strays, receipts, failures, failed: sum(Object.values(failures)),
        stepsPerMinute: Math.round(delta('steps') * minute / Math.max(1, elapsedMs - previousMs)),
        lanes: totals.lanes, writesStarted: totals.writesStarted, completed: totals.completed, inFlight: totals.inFlight,
        ledgerBytes, ledgerMiB: Math.round(ledgerBytes / 1024 ** 2 * 10) / 10,
        ...await telemetry(source, app),
      };
      check();
      append(file('samples.jsonl'), sample);
      state.workedMs = elapsedMs;
      state.aliveAt = at;
      save();
      if (!smoke && (Math.floor(elapsedMs / minute) !== index ||
        Math.abs(Date.parse(at) - Date.parse(state.range.measuredAt) - elapsedMs) >= minute))
        throw Error('Missed sampling window');
      previousMs = elapsedMs;
      last = totals;
    }
  } finally {
    running = false;
    await Promise.race([Promise.allSettled(workers), sleep(minute, undefined, { ref: false })]);
  }
}

async function localPort() {
  const placeholder = createServer();
  await listenForBrowser(placeholder);
  const { port } = placeholder.address();
  await new Promise(done => placeholder.close(done));
  return port;
}

export async function collect({ source: input, out, slot: id, smoke = false }) {
  const slot = slots.find(s => s.id === id);
  if (!input || !out || !slot || !process.env.ARENA_CHROME) throw Error('Specify --source, --out, --slot and ARENA_CHROME');
  const checkout = resolve(input), chrome = resolve(process.env.ARENA_CHROME);
  const source = sources(checkout);
  const initial = source.manifestOf();
  if (initial.dirty || initial.commit === 'unknown') throw Error('Use a clean versioned Waymark source checkout');
  const root = resolve(out);
  const location = relative(checkout, root);
  if (location !== '..' && !location.startsWith('..' + sep) && !isAbsolute(location))
    throw Error('Keep campaign data outside the Waymark source checkout');
  const report = verify(root);
  if (!smoke && (report.errors.length || report.arms.find(item => !item.observed)?.id !== id))
    throw Error('Use the first unobserved slot in ABBA order and a valid campaign');
  const experiment = { schema: plan.schema, id: randomUUID(), slot: id, load: slot.load,
    mode: smoke ? 'smoke' : 'formal', ...freeze(checkout, chrome) };
  const previous = report.arms.flatMap(arm => arm.attempts).find(a => a.status === 'observed');
  if (!smoke && previous && previous.protocolId !== protocolId({ ...initial, headless: true }, plan.engine, experiment))
    throw Error('Build, machine or collector changed since the previous slot');
  const base = join(root, smoke ? 'diagnostics' : slot.id);
  mkdirSync(base, { recursive: true });
  const dir = join(base, experiment.id);
  mkdirSync(dir);
  const file = name => join(dir, name);
  const audit = file('data/audit');
  const state = {
    schema: 'wm-longrun/1', manifest: { ...initial, headless: true, startedAt: now() }, range: experiment,
    engine: plan.engine, hours: smoke ? 0 : plan.hours, agents: smoke ? 1 : plan.agents,
    sampleMinutes: plan.sampleMinutes, workedMs: 0, segment: 1, aliveAt: now(),
  };
  const save = () => {
    writeFileSync(file('state.tmp'), JSON.stringify(state, null, 2) + '\n', { flush: true });
    renameSync(file('state.tmp'), file('state.json'));
  };
  save();
  const profiles = Object.fromEntries(Array.from({ length: state.agents }, (_, i) =>
    ['lane-' + i, { cookies: { anonymous: true } }]));
  const app = new Waymark(checkout, dir, { profiles, browser: { engine: 'chromium', executablePath: chrome } });
  const site = new source.BenchSite(), agents = [];
  let stopping = false, opened = false;
  const signal = () => { stopping = true; };
  process.once('SIGINT', signal);
  process.once('SIGTERM', signal);
  try {
    state.manifest.seededBytes = await source.seedLedger(audit, file('data/tasks'), smoke ? 1 : plan.seedBytes / 1024 ** 2);
    save();
    await site.open(await localPort());
    opened = true;
    if (stopping) throw Error('Stopped');
    await app.start();
    if (app.version !== initial.version) throw Error('Application version mismatch');
    for (let i = 0; i < state.agents; i++) {
      if (stopping) throw Error('Stopped');
      const agent = new source.Agent(i, app.url, site);
      agents.push(agent);
      await agent.connect();
      const tab = await agent.call('tabs', { action: 'new', profile: 'lane-' + i,
        url: 'http://127.0.0.1:' + site.port + '/agent-' + i + '?turn=open' });
      agent.page = tab.id ?? tab.page;
      if (!agent.page) throw Error('No target page');
    }
    const warm = counter(agents.length);
    const until = performance.now() + (smoke ? 0 : plan.warmupMinutes * minute);
    await Promise.all(agents.map(async agent => {
      while (!stopping && performance.now() < until) {
        if (!await turn(agent, slot.load, source.Measures, warm)) await sleep(300);
      }
    }));
    if (stopping) throw Error('Stopped');
    await sleep(500);
    site.typed.length = 0;
    experiment.afterWarmupBytes = source.ledgerBytes(audit);
    await measure({ source, app, site, agents, audit, state, save, file, stopped: () => stopping, smoke });
    if (stopping) throw Error('Stopped');
    const final = freeze(checkout, chrome);
    if (Object.entries(final).some(([key, value]) => value !== experiment[key])) throw Error('Changed build');
    experiment.samplesDigest = fileDigest(file('samples.jsonl'));
    experiment.gapsDigest = digest('');
    state.finishedAt = now();
  } catch (error) {
    state.stopped = stopping ? 'signal' : 'incomplete';
    append(file('gaps.jsonl'), { from: state.aliveAt, to: now(), reason: state.stopped, segment: 1 });
    throw error;
  } finally {
    process.removeListener('SIGINT', signal);
    process.removeListener('SIGTERM', signal);
    save();
    await Promise.allSettled(agents.map(a => a.close()));
    try { if (opened) await site.close(); }
    finally { if (app.child) await app.close({ keep: true }); }
  }
  return inspect(dir);
}
