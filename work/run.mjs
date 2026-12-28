import { lang, locale, T, t } from './src/i18n.mjs';
// node run.mjs [--arms waymark,playwright] [--only metadata,ops/publish] [--reps 1] [--seed 1] [--parallel 1] [--release <folder>] [--out <folder>] [--headed] [--list]
// Results are added to <out>/results.jsonl; the same command goes on where it was stopped. Exit code 1: something failed that no issue names.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { ARMS } from './src/arms.mjs';
import { report } from './src/report.mjs';
import { rng } from './src/rng.mjs';
import { startSite } from './src/server.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export async function scenarios(only = '') {
  const files = readdirSync(join(here, 'scenarios'), { recursive: true }).map(String).filter(f => f.endsWith('.mjs')).sort(), words = only.split(',').filter(Boolean), out = [];
  for (const file of files) for (const item of [(await import(pathToFileURL(join(here, 'scenarios', file)))).default].flat()) out.push({ ...item, job: item.id.split('/')[0], file: relative(here, join(here, 'scenarios', file)) });
  const twice = out.find((a, i) => out.findIndex(b => b.id === a.id) !== i); if (twice) throw new Error(t('duplicate', { id: twice.id }));
  return words.length ? out.filter(s => words.some(w => s.id === w || s.id.startsWith(`${w}/`) || s.id.startsWith(w))) : out;
}
/** One scenario, one arm, one seed: a new site, the work, the site's verdict. */
export async function play(scenario, arm, seed, folder, name = arm.part) {
  const more = [], site = scenario.site ? await startSite(scenario.site, { seed, host: `${scenario.id}/${name}`, options: scenario.options, faults: typeof scenario.faults === 'function' ? scenario.faults(rng(`faults/${seed}`)) : scenario.faults }) : { id: `none-${seed}`, world: {}, receipts: [], requests: [], close: async () => {} };
  mkdirSync(folder, { recursive: true });
  const used = {}, checks = [], metrics = {}, started = Date.now(), run = { site, world: site.world, start: site.origin, seed, folder, used, metric: (name, value) => { metrics[name] = value; },
    /** Another site beside the first, for work that goes to several. The judge gets all of them as `sites`. */
    open: async (module, set = {}) => { const next = await startSite(module, { seed: `${seed}/${more.length + 2}`, host: `${scenario.id}/${name}`, ...set }); more.push(next); return next; } };
  let answer, error, timer;
  try { answer = await Promise.race([arm.solve(scenario, run), new Promise((_, fail) => { timer = setTimeout(() => fail(new Error(t('timedOut', { seconds: (scenario.timeoutMs ?? 120_000) / 1000 }))), scenario.timeoutMs ?? 120_000); })]); } catch (e) { error = String(e.message ?? e).slice(0, 600); } finally { clearTimeout(timer); }
  const ms = Date.now() - started, check = (name, ok, got, want) => checks.push({ name, ok: !!ok, got, want });
  try { await scenario.judge({ site, sites: [site, ...more], world: site.world, receipts: site.receipts, requests: site.requests, answer, error, check, metric: (name, value) => { metrics[name] = value; }, folder }); } catch (e) { check(T.judgeOK, false, String(e.message ?? e)); }
  for (const one of [site, ...more]) { if (one.errors?.length) check(T.siteOK, false, one.errors[0].slice(0, 300)); await one.close(); }
  const evidence = scenario.trace ? {
    events: site.receipts.map(({ type, at }) => ({ type, at })),
    failure: site.errors?.length ? 'site' : error !== undefined ? 'driver'
      : checks.some(c => c.name === T.judgeOK && !c.ok) ? 'judge' : null,
  } : {};
  return { lang, scenario: scenario.id, job: scenario.job, arm: name, seed, ok: error === undefined && checks.length > 0 && checks.every(c => c.ok), ms, checks, metrics: { ...metrics, requests: site.requests.length }, used, ...evidence, ...(error !== undefined ? { error } : {}), ...(site.faultLog?.length ? { faults: site.faultLog.length } : {}), ...(scenario.known ? { known: scenario.known } : {}) };
}
async function main() {
  const { values: o } = parseArgs({ options: { arms: { type: 'string', default: 'waymark' }, only: { type: 'string', default: '' }, reps: { type: 'string', default: '1' }, seed: { type: 'string', default: '1' }, parallel: { type: 'string', default: '1' }, release: { type: 'string', default: process.env.WAYMARK_RELEASE ?? '' }, out: { type: 'string', default: join(here, '..', 'out', 'work-latest') }, headed: { type: 'boolean', default: false }, list: { type: 'boolean', default: false } } });
  const all = await scenarios(o.only), arms = o.arms.split(',');
  if (o.list) { for (const s of all) console.log(`${s.id.padEnd(34)} ${[...new Set(Object.values(ARMS).filter(a => s[a.part]).map(a => a.part))].join('+').padEnd(20)} ${s.title}`); return; }
  if (!all.length) throw new Error(T.noMatch); for (const name of arms) if (!ARMS[name]) throw new Error(t('unknownArm', { name, list: Object.keys(ARMS).join(T.comma) }));
  const out = resolve(o.out), file = join(out, 'results.jsonl'); mkdirSync(out, { recursive: true });
  const before = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
  // Results from the original Chinese sites predate the language field.
  if (before.some(r => (r.lang ?? 'zh') !== lang)) throw new Error(T.wrongLanguage);
  const done = new Set(before.map(r => `${r.scenario}|${r.arm}|${r.seed}`)), facts = { computer: `${os.cpus()[0].model.trim()}${T.comma}${Math.round(os.totalmem() / 2 ** 30)} GB${T.comma}${os.type()} ${os.release()}`, date: new Date().toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) };
  const todo = rng(`order/${o.seed}`).shuffle(Array.from({ length: Number(o.reps) }, (_, i) => Number(o.seed) + i).flatMap(seed => all.flatMap(s => arms.filter(a => s[ARMS[a].part]).map(arm => ({ s, arm, seed }))))).filter(t => !done.has(`${t.s.id}|${t.arm}|${t.seed}`));
  const results = [...before];
  try {
    for (const name of arms) facts[name] = Object.values(await ARMS[name].start({ release: resolve(o.release || '.'), folder: join(out, 'tmp'), files: join(out, 'files'), headed: o.headed })).join(T.comma);
    const alone = todo.filter(t => t.s.alone), shared = todo.filter(t => !t.s.alone);
    const work = async queue => { for (let t; (t = queue.shift());) { const r = await play(t.s, ARMS[t.arm], t.seed, join(out, 'files', `${t.s.id.replace(/\W+/g, '-')}-${t.arm}-${t.seed}`), t.arm); results.push(r); appendFileSync(file, JSON.stringify(r) + '\n'); console.log(`${r.ok ? T.ok : T.fail} ${r.scenario} · ${r.arm} · ${T.seed} ${r.seed} · ${(r.ms / 1000).toFixed(1)} ${T.seconds}${r.ok ? '' : ` · ${r.error ? T.errorDetail : r.checks.filter(c => !c.ok).map(c => c.name).join(T.separator)}`}`); } };
    await Promise.all(Array.from({ length: Math.max(1, Number(o.parallel)) }, () => work(shared))); await work(alone);
  } finally { for (const name of arms) await ARMS[name].stop(); }
  writeFileSync(join(out, 'report.md'), report(results, { arms: ARMS, facts }));
  const bad = results.filter(r => !r.ok && !r.known); console.log('\n' + t('summary', { ok: results.filter(r => r.ok).length, total: results.length, path: join(out, 'report.md') })); process.exitCode = bad.length ? 1 : 0;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // What one run left behind after its time was over must not end the others.
  process.on('unhandledRejection', () => console.log(T.afterRun));
  try { await main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
