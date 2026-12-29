// Runs visitors against the challenges and counts how far they got.
//   node run.mjs --list | --coverage
//   node run.mjs --check ...   exit code 1 if a right answer did not send its form, or a visit broke
//   node run.mjs --set out/set1 --answers set:out/set1/mymodel --motions curve,bank:people.json   the questions of a frozen set
//   node run.mjs --set out/set1 --answers "acts:node models/agent.mjs" --as mymodel --steps 20      an agent that sees and acts
//   node run.mjs --report --out out/run                                                        counts what a folder has, without a browser
//   node run.mjs [--families a,b] [--levels 1,3,5] [--seeds 3] [--epochs 0] [--answers solve,guess] [--motions curve] [--touch] [--lang en] [--out out/run] [--shots]
// --answers: solve = the right answer, guess = chance, command:<program> = a model of your own (one JSON line in, one out),
//   acts:<program> = an agent that gets pictures of the page and says one act a turn (src/agent.mjs), named by --as,
//   set:<folder>/<name> = what somebody answered to a frozen set (set.mjs)
// --motions: jump, straight, curve, or bank:<file> with recorded or generated movements.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';
import { FAMILIES, GROUPS, LEVELS, PARTS, partOf } from './src/families.mjs';
import { Hand, MOTIONS, act, fromBank } from './src/drive.mjs';
import { challengeSite } from './server.mjs';
import { rng } from './src/rng.mjs';
import { live } from './src/agent.mjs';
import { answers } from './src/answers.mjs';
import { coverage, report } from './src/report.mjs';
import { open as openSet, visits } from './src/set.mjs';

const { values: o } = parseArgs({ options: { families: { type: 'string' }, levels: { type: 'string', default: '1,2,3,4,5' }, seeds: { type: 'string', default: '1' }, epochs: { type: 'string', default: '0' }, answers: { type: 'string', default: 'solve' }, motions: { type: 'string', default: 'curve' }, touch: { type: 'boolean' }, lang: { type: 'string', default: process.env.RANGE_LANG ?? 'en' }, out: { type: 'string', default: 'out/run' }, shots: { type: 'boolean' }, headed: { type: 'boolean' }, parallel: { type: 'string', default: '1' }, needs: { type: 'string' }, set: { type: 'string' }, as: { type: 'string' }, steps: { type: 'string', default: '20' }, within: { type: 'string' }, report: { type: 'boolean' }, list: { type: 'boolean' }, coverage: { type: 'boolean' }, check: { type: 'boolean' } } });
if (o.list) { for (const g of GROUPS) for (const f of FAMILIES.values()) if (f.group === g) console.log(`${g.padEnd(10)}${f.id.padEnd(26)}${f.mode.padEnd(8)}${f.skills.join(', ')}`); process.exit(0); }
if (o.coverage) { console.log(coverage()); process.exit(0); }
if (o.report) { console.log(report(visits(resolve(o.out)))); process.exit(0); }

const ids = o.families ? o.families.split(',') : [...FAMILIES.keys()], unknown = ids.filter(i => !FAMILIES.has(i)); if (unknown.length) throw new RangeError(`No such family: ${unknown}`);
/** A bank goes by the name of its file: where it lies on this computer is nobody's business and changes. */
const called = m => (/^(bank|set):/.test(m) ? `${m.split(':')[0]}:${basename(m, '.json')}` : o.as && /^(command|acts):/.test(m) ? `${m.split(':')[0]}:${o.as}` : m), levels = o.levels.split(',').map(Number), epochs = o.epochs.split(',').map(Number), out = resolve(o.out), file = join(out, 'results.jsonl'); mkdirSync(out, { recursive: true });
const done = new Set(existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l).key) : []), jobs = [];
// Questions: every combination of the numbers given, or those of a frozen set, which brings its own language.
const asked = []; if (o.set) { const { manifest, items, key } = openSet(resolve(o.set)); o.lang = manifest.lang; for (const i of items) if (!o.families || ids.includes(i.family)) asked.push({ family: i.family, level: i.level, seed: key.get(i.id).seed, epoch: i.epoch }); }
else for (let seed = 1; seed <= Number(o.seeds); seed++) for (const epoch of epochs) for (const family of ids) for (const level of levels) asked.push({ family, level, seed, epoch });
for (const q of asked) for (const how of o.answers.split(',')) for (const motion of o.motions.split(',')) { const key = [q.family, q.level, q.seed, q.epoch, called(how), called(motion), o.touch ? 'touch' : 'mouse', o.lang].join('|'); if (!done.has(key)) jobs.push({ key, ...q, how: called(how), motion: called(motion) }); }
// One order for all, mixed by a seed: a computer that gets busy later must not meet one family only.
const order = rng(`order/${o.seeds}`).shuffle(jobs), { chromium } = createRequire(new URL('../arena/package.json', import.meta.url))('playwright-core');
const browser = await chromium.launch({ headless: !o.headed, ...(process.env.ARENA_CHROME ? { executablePath: process.env.ARENA_CHROME } : { channel: 'chrome' }) }), version = browser.version(), motions = Object.fromEntries(o.motions.split(',').map(m => [called(m), Array.from({ length: PARTS }, (_, part) => (m.startsWith('bank:') ? fromBank(m.slice(5), part) : MOTIONS[m]))]));
for (const [name, m] of Object.entries(motions)) if (!m[0]) throw new RangeError(`No such motion: ${name}`);
const say = Object.fromEntries(Object.entries(await answers(o.answers.split(','))).map(([k, v]) => [called(k), v]));

async function one(job) {
  const log = [], site = challengeSite({ lang: o.lang, log: row => log.push(row), gate: { ...(o.needs ? { needs: o.needs.split(',') } : {}), ...(o.within || say[job.how].acts ? { answerWithin: 1000 * Number(o.within ?? 900) } : {}) } }), origin = await site.listen(0), errors = [];
  const context = await browser.newContext({ viewport: o.touch ? { width: 390, height: 844 } : { width: 1100, height: 860 }, hasTouch: Boolean(o.touch), isMobile: Boolean(o.touch), deviceScaleFactor: o.touch ? 2 : 1, locale: o.lang === 'zh' ? 'zh-CN' : 'en-US' }), page = await context.newPage(), row = { ...job, touch: Boolean(o.touch), lang: o.lang, browser: version, at: new Date().toISOString() };
  page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() === 'error' && !/403/.test(m.text())) errors.push(m.text()); });
  try {
    const r = rng(job.key), cdp = await context.newCDPSession(page), hand = new Hand(page, cdp, { motion: motions[job.motion][partOf(job.family)], rng: r, touch: Boolean(o.touch) });
    await page.goto(`${origin}/form?${new URLSearchParams({ family: job.family, level: job.level, seed: job.seed, epoch: job.epoch, lang: o.lang })}`); await page.waitForSelector('.challenge[data-ready]', { timeout: 30_000 });
    const id = await page.getAttribute('.challenge', 'data-id'), { made } = site.gate.get(id), shown = Date.now(), wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); // not innerWidth: on a phone that grows with a page that is too wide
    if (o.shots) { mkdirSync(join(out, 'shots'), { recursive: true }); await page.waitForTimeout(150); await page.locator('.challenge').screenshot({ path: join(out, 'shots', `${job.family}-${job.level}-${job.epoch}-${o.touch ? 'touch' : 'mouse'}-${o.lang}.png`) }); }
    if (wide > 0) errors.push(`the page is ${wide} px too wide`);
    const answered = () => log.find(l => l.type === 'answered' && l.id === id); let given = false;
    if (say[job.how].acts) {
      // Whoever asks for another challenge has not answered this one.
      const did = await live({ page, hand, say: say[job.how], steps: Number(o.steps), over: () => answered() || log.some(l => l.type === 'asked' && l.id !== id) }); Object.assign(row, { steps: did.steps, acts: did.acts, ended: did.ended === 'over' ? (answered() ? 'answered' : 'another') : did.ended }); given = Boolean(answered());
    } else {
      const answer = await say[job.how]({ made, family: FAMILIES.get(job.family), rng: r, page, ask: await page.textContent('.challenge .ask') }); row.thought = Date.now() - shown; given = answer !== null;
      if (given) { await act(hand, { mode: made.mode, view: made.view, answer }); await page.waitForSelector('.challenge[data-open]', { timeout: 60_000 }); }
    }
    // A form with no answer in it is not sent: that is a visitor who gave up, and it is counted as one.
    if (!given) row.gaveUp = true;
    else {
      const got = answered(); if (!got) throw new Error('No answer arrived');
      Object.assign(row, { open: got.open, right: got.right, closedBy: got.closedBy, layers: got.layers, off: got.off, took: got.took, motion: { name: job.motion, ...got.motion }, events: got.trace.length }); writeTrace(job, got);
      if (got.open) { await page.fill('input[name=text]', 'hello'); await page.click('form > button.go'); await page.waitForSelector('#said[data-ok]'); row.sent = site.orders.length === 1; } else row.sent = false;
    }
  } catch (error) { row.broken = String(error.message ?? error).slice(0, 600); }
  if (errors.length) row.errors = errors; const broke = log.filter(l => l.type === 'broken'); if (broke.length) row.broken = broke[0].error.slice(0, 600);
  await context.close().catch(() => {}); await site.close(); appendFileSync(file, `${JSON.stringify(row)}\n`); return row;
}
const writeTrace = (job, got) => appendFileSync(join(out, 'traces.jsonl'), `${JSON.stringify({ key: job.key, family: job.family, mode: FAMILIES.get(job.family).mode, level: job.level, seed: job.seed, epoch: job.epoch, part: partOf(job.family), motion: job.motion, how: job.how, touch: Boolean(o.touch), trace: got.trace })}\n`);

let n = 0; const lanes = Array.from({ length: Number(o.parallel) }, async () => { for (;;) { const job = order.shift(); if (!job) return; const row = await one(job); n++; if (row.broken || row.errors) console.log(`${job.key}: ${row.broken ?? row.errors}`); else if (n % 50 === 0) console.log(`${n} done, ${order.length} left`); } });
await Promise.all(lanes); await browser.close(); await say.close?.();
// --check: a right answer by a built-in hand that does not send the form is a fault of the range, and so is a page that breaks under anybody.
if (o.check) { const bad = readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(r => r.broken || r.errors || (r.how === 'solve' && !r.sent)); for (const r of bad) console.log(`${r.key}: ${r.broken ?? r.errors ?? r.closedBy}`); if (bad.length) process.exitCode = 1; }
const text = report(readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l))); writeFileSync(join(out, 'report.md'), text); console.log(text);
