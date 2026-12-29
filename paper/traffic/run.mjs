import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { play } from '../../work/run.mjs';
import { lang } from '../../work/src/i18n.mjs';
import { Waymark } from '../../work/src/waymark.mjs';
import timeline from '../../work/scenarios/timeline/kit.mjs';
import { analyze, schedule } from './analyze.mjs';
import { check, MeasuredAgent, readPolicy, sha, tokenizer } from './meter.mjs';

const save = (dir, file, data) => writeFileSync(join(dir, file), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const label = 'E1b supplemental local quote read diagnostic';

async function measure(server, job, folder, count) {
  const task = timeline.find(caseDef => caseDef.id === job.scenario);
  const agent = new MeasuredAgent(server.url, 'traffic-' + job.seed + '-' + job.scenario.replace('/', '-') + '-' + job.arm, count);
  const trace = [];
  let payload = null, connected = false;
  const driver = {
    async solve(scenario, run) {
      await agent.connect();
      connected = true;
      const answer = await scenario.waymark({ start: run.start, tool: readPolicy(agent, job.arm, trace) });
      payload = sha(JSON.stringify({ trace, answer }));
      return answer;
    },
  };
  const startedAt = new Date().toISOString();
  let result;
  try {
    result = await play({ ...task, job: 'timeline', trace: true }, driver, job.seed, folder, job.arm);
  } catch {
    result = { ok: false, failure: 'runner', checks: [] };
  }
  const calls = structuredClone(agent.calls);
  let cleaned = null;
  if (connected) {
    try {
      await agent.tool('tabs', { action: 'close', filter: { task: 'mine' } }, { timeoutMs: 20_000 });
      cleaned = true;
    } catch { cleaned = false; }
  }
  const failure = result.failure ?? (!result.ok ? 'checks' : cleaned === false ? 'cleanup' : null);
  return { ...job, startedAt, ok: result.ok && cleaned === true, failure, payload, calls,
    outcome: result.metrics?.outcome ?? null, checks: result.checks.map(({ name, ok }) => ({ name, ok })) };
}

export async function run({ source, out, chrome = process.env.ARENA_CHROME, seeds = '1' }) {
  check(source && out && chrome, 'use --source WAYMARK --out NEW_DIR --chrome EXE [--seeds 1,2,3]');
  source = resolve(source);
  check(/^-?\d+(,-?\d+)*$/.test(seeds), 'invalid seeds');
  const plan = schedule(timeline.map(s => s.id), seeds.split(',').map(Number));
  const { spec, count } = await tokenizer(source);
  const version = JSON.parse(readFileSync(join(source, 'package.json'))).version;
  const hashes = Object.fromEntries([
    'run.mjs', 'analyze.mjs', 'meter.mjs', '../../work/scenarios/timeline/kit.mjs', '../../work/sites/timeline.mjs',
    '../../work/src/waymark.mjs', '../../work/run.mjs', '../../work/src/server.mjs', '../../work/src/rng.mjs',
    '../../work/i18n/' + lang + '.json',
  ].map(path => [path, sha(readFileSync(new URL(path, import.meta.url)))]));
  const manifest = { label, lang, version, node: process.version, tokenizer: spec, hashes,
    entryDigest: sha(readFileSync(join(source, 'dist', 'index.js'))), chromeDigest: sha(readFileSync(chrome)),
    startedAt: new Date().toISOString(), plan };
  mkdirSync(out);
  save(out, 'manifest.json', manifest);
  const server = new Waymark(source, mkdtempSync(join(resolve(out), 'runtime-')),
    { browser: { headless: true, engine: 'chromium', executablePath: resolve(chrome) } });
  const rows = [];
  let summary;
  try {
    await server.start();
    check(version === server.version, 'running build differs from package version');
    for (const job of plan) {
      const row = await measure(server, job, out, count);
      appendFileSync(join(out, 'results.jsonl'), JSON.stringify(row) + '\n', { flush: true });
      rows.push(row);
      console.log(row.scenario, row.seed, row.arm, row.ok ? 'pass' : row.failure);
    }
  } finally {
    await server.close();
    summary = analyze(plan, rows);
    save(out, 'summary.json', { ...summary, runtime: server.version ?? null,
      recordsDigest: sha(JSON.stringify(rows)), planDigest: sha(JSON.stringify(manifest)) });
  }
  return summary;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const { values } = parseArgs({ options: Object.fromEntries(
      ['source', 'out', 'chrome', 'seeds'].map(k => [k, { type: 'string' }])) });
    if (!(await run(values)).complete) process.exitCode = 2;
  } catch (e) {
    console.error(e.message?.startsWith('E1b: ') ? e.message : 'E1b: could not load trusted build, start runtime or write new results');
    process.exitCode = 1;
  }
}
