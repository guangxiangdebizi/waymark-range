import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { play, scenarios } from './run.mjs';
import { ARMS } from './src/arms.mjs';
import { lang } from './src/i18n.mjs';
import { compile, digest, phaseJobs, validateRows } from './src/campaign-plan.mjs';
import { markdown, summarize } from './src/campaign-report.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const save = (file, data, flag = 'w') => writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag });

function snapshot(root, entries) {
  const hash = createHash('sha256');
  for (const name of entries.sort()) {
    const bytes = readFileSync(join(root, name));
    hash.update(JSON.stringify([name.replaceAll('\\', '/'), bytes.length])).update(bytes);
  }
  return hash.digest('hex');
}
const files = root => readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(f => f.isFile()).map(f => join(f.parentPath.slice(root.length), f.name).replace(/^[/\\]+/, ''));

export function sourceId() {
  const sources = ['src', 'sites', 'scenarios', 'i18n'].flatMap(dir =>
    files(join(here, dir)).map(name => join(dir, name)));
  return snapshot(here, [...sources, 'campaign.mjs', 'run.mjs', 'package.json', '../arena/package-lock.json']);
}

function makeManifest(config, runtime) {
  const body = { schema: 'waymark-run/1', lang, source: sourceId(), config, runtime };
  return { ...body, fingerprint: digest(body) };
}

export function readRun(out, plan, expected, compare = false) {
  const saved = json(join(out, 'manifest.json'));
  const { fingerprint, ...body } = saved;
  if (fingerprint !== digest(body) || saved.schema !== expected.schema ||
      saved.lang !== expected.lang || saved.source !== expected.source ||
      !isDeepStrictEqual(saved.config, expected.config) || (!compare && fingerprint !== expected.fingerprint))
    throw Error('Incompatible run. Use a new output directory for a different build, plan or language.');
  const path = join(out, 'results.jsonl');
  const raw = existsSync(path) ? readFileSync(path, 'utf8') : '';
  if (raw && !raw.endsWith('\n')) throw Error('Incomplete result line. Preserve this directory and inspect the last record.');
  const rows = raw ? raw.trimEnd().split('\n').map(line => JSON.parse(line)) : [];
  validateRows(plan, rows, fingerprint);
  if (rows.some(r => r.lang !== saved.lang)) throw Error('Mismatched language');
  return { manifest: saved, rows };
}

// A machine-local lock disappears even if a browser or runner crashes.
async function lock(out) {
  const server = createServer(socket => socket.end());
  const name = 'waymark-' + digest(realpathSync(out)).slice(0, 32);
  const path = process.platform === 'win32' ? '\\\\.\\pipe\\' + name
    : process.platform === 'linux' ? '\0' + name : '/tmp/' + name + '.sock';
  return new Promise((yes, no) => {
    server.once('error', no);
    server.listen(path, () => yes(server));
  });
}

export async function run(options, drivers = ARMS) {
  if (!options.plan) throw Error('Use --plan <file> and --out <directory>, or --preview.');
  const config = json(options.plan), plan = compile(config, await scenarios(), drivers);
  if (options.preview) {
    const totals = { cells: plan.cells.size, baseline: phaseJobs(plan, 'baseline').length,
      holdout: phaseJobs(plan, 'holdout').length, maximumFollowUp: plan.cells.size * plan.arms.length * plan.followUp.length };
    console.log(JSON.stringify(totals));
    return totals;
  }
  if (!options.out) throw Error('Specify --out');
  const out = resolve(options.out), release = resolve(options.release || process.env.WAYMARK_RELEASE || '.');
  mkdirSync(out, { recursive: true });
  const mutex = await lock(out);
  const started = [];
  try {
    if (options.compare && realpathSync(options.compare) === realpathSync(out)) throw Error('Cannot compare a run to itself');
    const manifestFile = join(out, 'manifest.json'), resultsFile = join(out, 'results.jsonl');
    if (!existsSync(manifestFile) && readdirSync(out).length) throw Error('Use an empty directory or an existing campaign');
    const runtime = { node: process.version, os: process.platform, arch: process.arch, headed: Boolean(options.headed), drivers: {} };
    if (plan.arms.includes('playwright') && drivers.playwright === ARMS.playwright) {
      const require = createRequire(new URL('../arena/package.json', import.meta.url));
      runtime.playwright = require('playwright-core/package.json').version;
    }
    if (plan.arms.some(name => drivers[name].part === 'waymark')) {
      if (!process.env.ARENA_CHROME) throw Error('Set ARENA_CHROME to pin the browser for Waymark campaigns');
      const dist = join(release, 'dist');
      runtime.release = snapshot(dist, files(dist));
    }
    const exe = process.env.ARENA_CHROME;
    if (exe) runtime.chrome = snapshot(dirname(exe), [basename(exe)]);
    // Do not reuse another invocation's local browser state after an interrupted run.
    const attempt = randomUUID();
    const folder = join(out, 'tmp', attempt);
    const filesRoot = join(out, 'files', attempt);
    for (const name of plan.arms) {
      const driver = drivers[name];
      started.push(driver);
      runtime.drivers[name] = await driver.start({ release, folder, files: filesRoot, headed: options.headed });
    }
    const manifest = makeManifest(config, runtime);
    const prior = options.compare ? readRun(options.compare, plan, manifest, true) : undefined;
    if (!existsSync(manifestFile)) save(manifestFile, manifest, 'wx');
    const { rows } = readRun(out, plan, manifest);
    const done = new Set(rows.map(r => r.key));
    const report = () => {
      const summary = summarize(plan, rows, prior?.rows);
      const identify = (m, records) => ({ fingerprint: m.fingerprint, count: records.length, evidence: digest(records) });
      const snapshot = identify(manifest, rows);
      const reference = prior && identify(prior.manifest, prior.rows);
      save(join(out, 'summary.json'), { ...snapshot, reference, ...summary });
      writeFileSync(join(out, 'report.md'), markdown(summary, manifest, reference, snapshot));
    };
    try {
      for (const phase of ['baseline', 'followUp', 'holdout']) {
        for (const job of phaseJobs(plan, phase, rows)) {
          if (done.has(job.key)) continue;
          const scenario = plan.cells.get(job.cell).fixture;
          const startedAt = new Date().toISOString();
          const result = await play({ ...scenario, trace: true }, drivers[job.arm], job.seed,
            join(filesRoot, job.key.slice(0, 24)), job.arm);
          const row = { ...result, ...job, startedAt, attempt, fingerprint: manifest.fingerprint };
          appendFileSync(resultsFile, JSON.stringify(row) + '\n', { flush: true });
          rows.push(row);
          console.log([phase, job.scenario, job.arm, job.seed, row.ok ? 'ok' : row.failure ?? 'checks'].join(' '));
        }
      }
    } finally { report(); }
    return { failed: rows.filter(r => !r.ok).length, total: rows.length };
  } finally {
    try { await Promise.all(started.map(driver => driver.stop())); }
    finally { mutex.close(); }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: {
      plan: { type: 'string' }, out: { type: 'string' }, release: { type: 'string' }, compare: { type: 'string' },
      preview: { type: 'boolean' }, headed: { type: 'boolean', default: false },
    } });
    const result = await run(values);
    if (result.failed) process.exitCode = 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
