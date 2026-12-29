// A frozen set of questions: the same ones for every model, one first answer each, scored later.
//   node set.mjs freeze --set out/set1 [--families a,b] [--levels 1,3,5] [--seeds 5] [--epochs 0,1] [--lang en] [--name first]
//   node set.mjs ask    --set out/set1 --as mymodel --answers "command:node models/chat.mjs" [--parallel 4]
//   node set.mjs score  --set out/set1 [--people out/people] [--visits out/run1,out/agents]
//                       people from server.mjs --study ..., visits from run.mjs --answers acts:... or server.mjs --visits ...
// A question that has an answer is never asked again: whoever wants another try freezes another set. `ask` goes on where it
// stopped. An error of a program is no answer and nothing is written for it.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ASKS, FAMILIES } from './src/families.mjs';
import { asLine, answers, program } from './src/answers.mjs';
import { People } from './src/people.mjs';
import { onThePage, scores } from './src/scores.mjs';
import { digest, given, lines, mark, open, sha, visits } from './src/set.mjs';
import { words } from './src/words.mjs';
import { rng } from './src/rng.mjs';
import { challengeSite } from './server.mjs';

const { values: o, positionals: [step] } = parseArgs({ allowPositionals: true, options: { set: { type: 'string' }, families: { type: 'string' }, levels: { type: 'string', default: '1,2,3,4,5' }, seeds: { type: 'string', default: '5' }, epochs: { type: 'string', default: '0' }, lang: { type: 'string', default: 'en' }, name: { type: 'string', default: 'first' }, as: { type: 'string' }, people: { type: 'string' }, visits: { type: 'string' }, answers: { type: 'string' }, parallel: { type: 'string', default: '4' } } });
if (!['freeze', 'ask', 'score'].includes(step) || !o.set) { console.error('node set.mjs freeze|ask|score --set <folder>'); process.exit(2); }
const folder = resolve(o.set), at = (...p) => join(folder, ...p), lanes = (jobs, one) => { let n = 0; return Promise.all(Array.from({ length: Number(o.parallel) }, async (_, lane) => { for (let job; (job = jobs.shift()); ) { await one(job, lane); if (++n % 100 === 0) console.log(`${n} done, ${jobs.length} left`); } })); };
const put = (file, data) => { if (!existsSync(file)) writeFileSync(file, data); };

async function freeze() {
  if (existsSync(at('manifest.json'))) throw new Error('This set is frozen. Take another folder.');
  const families = o.families ? o.families.split(',') : ASKS, bad = families.filter(f => !ASKS.includes(f)); if (bad.length) throw new RangeError(`Nothing to ask about: ${bad}`);
  for (const d of ['pictures', 'screens', 'answers']) mkdirSync(at(d), { recursive: true });
  const numbers = list => list.split(',').map(Number), jobs = [], rows = [];
  // Seeds of their own, from the name of the set: small numbers are the ones everybody has looked at while building the range.
  for (const family of families) for (const level of numbers(o.levels)) for (const epoch of numbers(o.epochs)) for (let n = 0; n < Number(o.seeds); n++) jobs.push({ family, level, epoch, seed: `set/${o.name}/${n}` });
  const all = jobs.length, { chromium } = createRequire(new URL('../arena/package.json', import.meta.url))('playwright-core');
  const browser = await chromium.launch(process.env.ARENA_CHROME ? { executablePath: process.env.ARENA_CHROME } : { channel: 'chrome' }), version = browser.version();
  await lanes(jobs, async job => {
    const site = challengeSite({ lang: o.lang }), origin = await site.listen(0), page = await browser.newPage({ viewport: { width: 1100, height: 860 }, locale: o.lang === 'zh' ? 'zh-CN' : 'en-US' });
    await page.goto(`${origin}/form?${new URLSearchParams({ ...job, lang: o.lang })}`); await page.waitForSelector('.challenge[data-ready]', { timeout: 60_000 });
    const { made } = site.gate.get(await page.getAttribute('.challenge', 'data-id')), ask = await page.textContent('.challenge .ask'), item = given(made, ask), mine = digest(item), screen = await page.locator('.challenge').screenshot();
    for (const [name, bytes] of Object.entries(made.assets)) put(at('pictures', item.assets[name]), bytes);
    // The name of a question says nothing: it is a digest of what everybody can see.
    const id = mine.slice(0, 16); put(at('screens', `${id}.png`), screen);
    rows.push({ item: { id, digest: mine, ...item, screen: sha(screen) }, key: { id, seed: made.seed, truth: sha(JSON.stringify(made.truth)) } });
    await page.close(); await site.close();
  });
  await browser.close();
  rows.sort((a, b) => (a.item.id < b.item.id ? -1 : 1)); const twice = rows.filter((r, i) => i && r.item.id === rows[i - 1].item.id); if (rows.length !== all) throw new Error('Some questions were not drawn');
  // Two seeds may give the same question where there is little to vary; it is kept once, and said.
  const kept = rows.filter(r => !twice.includes(r)), text = list => `${list.map(x => JSON.stringify(x)).join('\n')}\n`;
  writeFileSync(at('items.jsonl'), text(kept.map(r => r.item))); writeFileSync(at('key.jsonl'), text(kept.map(r => r.key)));
  const git = (...a) => execFileSync('git', a, { cwd: dirname(fileURLToPath(import.meta.url)), encoding: 'utf8' }).trim(); let made = null, changed = null; try { made = git('rev-parse', 'HEAD'); changed = git('status', '--porcelain', '--', '.') !== ''; } catch { /* not a checkout */ }
  writeFileSync(at('manifest.json'), `${JSON.stringify({ name: o.name, frozen: new Date().toISOString(), commit: made, changed, browser: version, lang: o.lang, families: families.length, levels: numbers(o.levels), epochs: numbers(o.epochs), items: kept.length, same: twice.length, files: { 'items.jsonl': sha(readFileSync(at('items.jsonl'))), 'key.jsonl': sha(readFileSync(at('key.jsonl'))) } }, null, 2)}\n`);
  if (changed) console.log('There are changes here that no commit has. Commit first and freeze again if the set is to be published.');
  console.log(`${kept.length} questions of ${families.length} kinds${twice.length ? `, ${twice.length} came out twice and are in it once` : ''}. Keep key.jsonl away from whoever answers.`);
}

async function ask() {
  if (!o.as || !/^[\w.-]+$/.test(o.as) || !o.answers) throw new RangeError('Say who answers (--as name) and how (--answers)');
  const { manifest, items, key } = open(folder), file = at('answers', `${o.as}.jsonl`), done = new Set(lines(file).map(a => a.id)), jobs = rng(`order/${manifest.name}`).shuffle(items.filter(i => !done.has(i.id)));
  const own = o.answers.startsWith('command:') ? program(o.answers.slice(8)) : null, say = own ? null : (await answers([o.answers]))[o.answers], { compose } = own ? {} : await import('./src/families.mjs');
  let failed = 0;
  await lanes(jobs, async item => {
    const began = Date.now(); let answer;
    try {
      if (own) {
        const picture = name => { const bytes = readFileSync(at('pictures', name)); if (sha(bytes) !== name.split('.')[0]) throw new Error(`${name} is not the picture that was frozen`); return bytes.toString('base64'); };
        answer = await own.ask(asLine(item, item.ask, readFileSync(at('screens', `${item.id}.png`)).toString('base64'), Object.fromEntries(Object.entries(item.assets).map(([k, v]) => [k, picture(v)]))));
      } else { const made = compose(item.family, { ...item, seed: key.get(item.id).seed }); answer = await say({ made, family: FAMILIES.get(item.family), rng: rng(`${o.as}/${item.id}`) }); }
    } catch (error) { if (!failed++) console.error(String(error.message ?? error)); return; }
    appendFileSync(file, `${JSON.stringify({ id: item.id, answer, ms: Date.now() - began, at: new Date().toISOString() })}\n`);
  });
  own?.close(); console.log(`${lines(file).length} of ${items.length} answered${failed ? `, ${failed} not asked because of an error: run it again` : ''}.`); if (failed) process.exitCode = 1;
}

function score() {
  const { manifest, items, key } = open(folder), say = item => made => words(item.lang).ask(made.ask), who = {};
  for (const f of readdirSync(at('answers')).filter(f => f.endsWith('.jsonl')).sort()) {
    const told = new Map(); for (const a of lines(at('answers', f))) { if (told.has(a.id)) throw new Error(`${f} answers ${a.id} twice`); told.set(a.id, a.answer); }
    who[basename(f, '.jsonl')] = items.map(item => ({ id: item.id, family: item.family, level: item.level, epoch: item.epoch, ...(told.has(item.id) ? mark(item, { ...key.get(item.id), made: manifest.commit }, told.get(item.id), say(item)) : { right: false, missing: true }) }));
  }
  if (o.visits) Object.assign(who, onThePage(items, key, o.visits.split(',').flatMap(f => visits(resolve(f)))));
  const people = o.people ? new People(resolve(o.people)).all().trials.filter(t => key.has(t.id)).map(t => ({ ...t, right: t.right === true })) : null;
  if (!Object.keys(who).length && !people?.length) throw new Error('Nobody has answered yet');
  const { text, csv } = scores(manifest, who, people); writeFileSync(at('scores.md'), text); writeFileSync(at('scores.csv'), csv); console.log(text);
}
await { freeze, ask, score }[step]();
