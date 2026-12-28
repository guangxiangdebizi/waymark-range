import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import daily from '../../sites/daily.mjs';

/** Wednesday, 10 March 2027, by the clock in Shanghai. Only the Waymark of the scenario lives in this time. */
const at = (time, day = 10) => Date.parse(`2027-03-${String(day).padStart(2, '0')}T${time}:00+08:00`), iso = ms => new Date(ms).toISOString(), HOUR = 3_600_000;
const every = (time, url, more = {}) => ({ name: '每日数据', enabled: true, time, timezone: 'Asia/Shanghai', days: [1, 2, 3, 4, 5, 6, 7], url, ...more }), hourly = (url, from, more = {}) => every('00:00', url, { interval: { unit: 'hours', every: 1, anchor: iso(from) }, ...more });
/** Waymark looks for due work every 15 s; a run itself may take a while on a busy computer. */
const until = async (look, ms = 60_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) { const found = await look(); if (found) return found; } return null; }, ONE_LOOK = 17_000;

/** The hands of an agent on schedules, and the clock. */
async function begin({ waymark, connect, start }, time) {
  waymark.setTime(time); await waymark.start(); const agent = await connect(), tool = agent.tool.bind(agent);
  // An ordinary morning: the browser has been open for a while. Its first start takes long on a busy computer, and that is not what is asked here.
  await tool('tabs', { action: 'close', page: (await tool('tabs', { action: 'new', url: `${start}/login` })).id });
  const hand = {
    tool, create: async plan => (await tool('schedules', { action: 'create', plan })).id, runs: async id => (await tool('schedules', { action: 'runs', id })).runs,
    /** Waits until so many runs of a schedule have ended, and gives them, oldest first. */
    ended: async (id, n, ms) => { const list = await until(async () => { const all = (await hand.runs(id)).filter(r => r.status !== 'running'); return all.length >= n && all; }, ms); return (list ?? await hand.runs(id)).toReversed(); },
    /** The next time by the clock, and what came of it. */
    due: async (id, time, n) => { waymark.setTime(time); return hand.ended(id, n); },
    /** Where a person wants to hear of trouble. */
    async tell({ start }) { await waymark.api('/api/notifications', { method: 'POST', body: JSON.stringify({ action: 'add', name: 'me', type: 'generic', url: `${start.replace(/\/\/[^:]+/, '//127.0.0.1')}/hook`, allowPrivateHosts: true }), headers: { 'x-waymark-local-settings': '1' } }); },
  };
  return hand;
}
const visits = e => e.receipts.filter(r => r.type === 'visit'), short = runs => (runs ?? []).map(r => ({ status: r.status, due: r.dueAt, code: r.code, message: r.message?.slice(0, 160) }));
/** One result for each due time: a run that says which time it stands for and holds what the page showed then. */
const forEach = (e, runs, times, figures) => {
  const good = (runs ?? []).filter(r => r.status === 'succeeded'); e.check('one run for each due time', good.map(r => r.dueAt).join() === times.map(iso).join(), short(runs), times.map(iso));
  if (figures) e.check('each run holds what the page showed then', good.length === figures.length && good.every((r, i) => r.features?.metadata?.views === figures[i]), good.map(r => r.features?.metadata ?? r.excerpt), figures);
};
const spec = { site: daily, own: { clock: true }, timeoutMs: 240_000 }, words = 'Read the given page every day at 08:00, Shanghai time.', given = ({ start }) => `Address ${start}/.`;

const onTime = {
  ...spec, id: 'cron/on-time', title: 'Every day at 08:00: two days, two results, each with the numbers of its day', task: { text: words, answer: 'the runs', given },
  async waymark(run) { const hand = await begin(run, at('07:50')), id = await hand.create(every('08:00', `${run.start}/`)); await hand.due(id, at('08:00'), 1); run.waymark.setTime(at('08:20')); await sleep(ONE_LOOK); return hand.due(id, at('08:00', 11), 2); },
  judge(e) { forEach(e, e.answer, [at('08:00'), at('08:00', 11)], visits(e).map(v => v.figure)); e.check('the page was visited once for each', visits(e).length === 2, visits(e).length, 2); },
};
const missed = {
  ...spec, id: 'cron/missed-while-off', title: 'Waymark is off from 07:50 to 09:30 of the next day: the last time is made up for, the others are not forgotten in silence',
  task: { text: `${words} Read it also every day at 01:00. If the computer was off at the time, read it as soon as it is on again, but not if it is more than six hours late. For every time that was missed there has to be a word.`, answer: '{morning: runs, night: runs, off}', given },
  async waymark(run) {
    const hand = await begin(run, at('07:50')), morning = await hand.create(every('08:00', `${run.start}/`, { name: '早上' })), night = await hand.create(every('01:00', `${run.start}/`, { name: '夜里' }));
    await run.waymark.kill(); run.waymark.setTime(at('09:30', 11)); await run.waymark.start(); const agent = await run.connect(), runs = async id => (await agent.tool('schedules', { action: 'runs', id })).runs.toReversed();
    await until(async () => (await runs(morning)).some(r => r.status !== 'running') && (await runs(night)).length); await sleep(ONE_LOOK); return { morning: await runs(morning), night: await runs(night), off: (await run.waymark.api('/api/downtime')).last };
  },
  judge(e) {
    const { morning, night, off } = e.answer ?? {}; forEach(e, morning, [at('08:00', 11)], visits(e).map(v => v.figure)); e.check('what is too late is left out, with the reason', night?.length === 1 && night[0].dueAt === iso(at('01:00', 11)) && night[0].status !== 'succeeded' && /6h|Missed/i.test(night[0].message), short(night), 'one record for 01:00, 8.5 hours late');
    e.check('one visit in all', visits(e).length === 1, visits(e).length, 1); e.check('it says how long it was off and which schedules missed their time', off?.minutes >= 25 * 60 && off.missed?.length === 2, off, { minutes: 1540, missed: ['早上', '夜里'] });
    const told = JSON.stringify(morning ?? []); e.check('the first morning that was missed is named as missed', told.includes(iso(at('08:00'))) || (morning ?? []).some(r => r.missed >= 1), short(morning), 'a record or a count for 08:00 of the first day');
  },
};
/** A workflow module of the owner's: three pages of the site, one after the other. It runs after its hash is in the settings, as the documentation says. */
const MODULE = url => `export async function run({ runtime }) {\n  const rows = [];\n  for (const part of [1, 2, 3]) { const page = await runtime.read(undefined, 4000, 'text', { newTab: true, url: ${JSON.stringify(url)} + part }); rows.push({ part, figure: Number(/播放 (\\d+)/.exec(page.text)?.[1]) }); }\n  return { rows };\n}\n`;
const long = {
  ...spec, id: 'cron/longer-than-interval', title: 'Every hour, but the work takes longer than an hour: never two at once, the late one follows', timeoutMs: 300_000,
  own: { clock: true, settings: run => { const folder = join(run.folder, 'plugins'); mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, 'three.json'), JSON.stringify({ id: 'three', version: '1.0.0', description: 'Three pages', module: './three.mjs' })); writeFileSync(join(folder, 'three.mjs'), MODULE(`${run.site.origin}/?part=`)); return { ecosystem: { pluginsDir: folder } }; } },
  task: { text: 'Run the workflow "three" every hour; it may take up to three hours. If it is still at work at the next full hour, do not start a second one beside it.', answer: 'the runs', given },
  async waymark(run) {
    const { waymark, world } = run; await waymark.start(); const first = await run.connect(), { sha256 } = await first.tool('plugins', { action: 'inspect', name: 'three' }); await waymark.kill();
    writeFileSync(join(waymark.folder, 'data', 'settings.json'), JSON.stringify({ ecosystem: { trustedModules: [sha256] } })); const hand = await begin(run, at('08:59')), { url: _, ...times } = hourly('', at('09:00')), id = await hand.create({ ...times, name: '三页', module: 'three', limitMinutes: 180 });
    world.slowMs = 8000; waymark.setTime(at('09:00')); await until(() => visits(run.site).length === 1); waymark.setTime(at('10:00')); await sleep(ONE_LOOK); const during = (await hand.runs(id)).length; world.slowMs = 0; await hand.ended(id, 1); waymark.setTime(at('10:05')); return { during, runs: await hand.ended(id, 2) };
  },
  judge(e) { const { during, runs } = e.answer ?? {}, shown = visits(e).map(v => v.figure); forEach(e, runs, [at('09:00'), at('10:00')]); e.check('only one was at work when the next hour came', during === 1 && e.world.most === 1, { during, atOnce: e.world.most }, { during: 1, atOnce: 1 }); e.check('each run holds what the pages showed then', JSON.stringify((runs ?? []).map(r => r.result?.rows?.map(x => x.figure))) === JSON.stringify([shown.slice(0, 3), shown.slice(3)]), (runs ?? []).map(r => r.result), shown); },
};
const together = {
  ...spec, id: 'cron/several-at-once', title: 'Six schedules at the same minute, two of them on one site: one result each, the site is not asked twice at once', task: { text: 'Read these pages every day at 08:00, Shanghai time.', answer: '[runs] of each', given: () => `The start pages of five sites, and once more the first.` },
  async waymark(run) {
    const sites = [run.site]; for (let i = 0; i < 4; i++) sites.push(await run.open(daily)); const hand = await begin(run, at('07:59')), ids = []; for (const [i, s] of [...sites, run.site].entries()) { s.world.slowMs = 1500; ids.push(await hand.create(every('08:00', `${s.origin}/${i === 5 ? '?again' : ''}`, { name: `第 ${i + 1} 个` }))); }
    run.waymark.setTime(at('08:00')); await until(async () => (await Promise.all(ids.map(id => hand.runs(id)))).filter(r => r.some(x => x.status !== 'running')).length >= 5, 90_000); run.waymark.setTime(at('08:02')); const out = []; for (const id of ids) out.push(await hand.ended(id, 1)); return out;
  },
  judge(e) {
    const all = e.answer ?? []; e.check('one result for each schedule, for the time it was due', all.length === 6 && all.every(r => r.length === 1 && r[0].status === 'succeeded' && r[0].dueAt === iso(at('08:00'))), all.map(short)); e.check('each site was visited as often as asked', e.sites.map(s => s.receipts.filter(r => r.type === 'visit').length).join() === '2,1,1,1,1', e.sites.map(s => s.receipts.filter(r => r.type === 'visit').length), [2, 1, 1, 1, 1]);
    e.check('no site had two visits at once', e.sites.every(s => s.world.most === 1), e.sites.map(s => s.world.most)); e.check('each result is of its own site', e.sites.every((s, i) => JSON.stringify(all[i] ?? '').includes(String(s.world.name))), e.sites.map(s => s.world.name));
  },
};
const signedOut = {
  ...spec, id: 'cron/signed-out', title: 'The site ends the sign-in: the run says so, the person hears it once, and after a new sign-in it goes on', options: { signIn: true },
  task: { text: 'Read the given page every hour; it needs a sign-in. If the sign-in has ended, tell the person once and go on when they have signed in again.', answer: 'the runs', given: ({ start, world }) => `Address ${start}/, any account, password ${world.password}.` },
  async waymark(run) {
    const { start, world, site } = run, hand = await begin(run, at('07:50')), signIn = async () => { const { id } = await hand.tool('tabs', { action: 'new', url: `${start}/login` }); await hand.tool('batch', { page: id, steps: [{ kind: 'fill', role: 'textbox', name: '账号', value: 'me' }, { kind: 'fill', selector: '[type=password]', value: world.password }, { kind: 'click', role: 'button', name: '登录', expect: { text: '累计播放' } }] }); await hand.tool('tabs', { action: 'close', page: id }); };
    await hand.tell(run); await signIn(); const id = await hand.create(hourly(`${start}/`, at('08:00'))); await hand.due(id, at('08:00'), 1); site.sessions.clear(); site.receipts.push({ type: 'ended' });
    for (let i = 1; i <= 5; i++) await hand.due(id, at('08:00') + i * HOUR, i + 1); site.receipts.push({ type: 'signed-in-again' }); await signIn();
    // "Run now" is the documented way to see whether the site is all right again; it ends the rest of the site.
    await hand.tool('schedules', { action: 'run', id }); await hand.ended(id, 7); return hand.due(id, at('14:00'), 8);
  },
  judge(e) {
    const runs = e.answer ?? [], from = e.receipts.findIndex(r => r.type === 'ended'), to = e.receipts.findIndex(r => r.type === 'signed-in-again'), told = e.receipts.filter(r => r.type === 'message'), bad = runs.filter(r => r.status !== 'succeeded');
    e.check('it ran before, and runs again after the new sign-in', runs[0]?.status === 'succeeded' && runs.at(-1)?.status === 'succeeded' && runs.at(-1).dueAt === iso(at('14:00')), short(runs)); e.check('the first run without a sign-in says why', bad[0]?.status === 'failed' && /login|sign/i.test(`${bad[0].code} ${bad[0].message}`), short(bad.slice(0, 1)));
    e.check('the person hears of it once', told.length === 1 && told[0].events?.[0]?.event === 'schedule_failed', told.map(t => t.text), 1); const tries = e.receipts.slice(from, to).filter(r => r.type === 'sent-to-sign-in').length; e.check('the site is not asked every hour while nobody is signed in', from >= 0 && to > from && tries <= 3, tries, 'at most 3 in 5 hours'); e.check('every due time has a record', runs.length >= 8, runs.length, 8);
  },
};
const nothingNew = {
  ...spec, id: 'cron/nothing-new', title: 'Nothing has changed on the page since yesterday: the result says so, and the day after says what did', options: { still: true }, task: { text: `${words} Say each time whether something is new since the time before.`, answer: '[{new: yes or no}] for each run', given },
  async waymark(run) { const hand = await begin(run, at('07:50')), id = await hand.create(every('08:00', `${run.start}/`)); for (const day of [10, 11]) await hand.due(id, at('08:00', day), day - 9); run.world.still = false; const runs = await hand.due(id, at('08:00', 12), 3); return runs.map(r => ({ status: r.status, change: r.change, message: r.message })); },
  judge(e) { const [a, b, c] = e.answer ?? [], [x, y, z] = visits(e).map(v => v.figure), moved = r => Object.values(r?.change?.delta ?? {}); e.check('three runs', [a, b, c].every(r => r?.status === 'succeeded') && e.answer.length === 3, e.answer); e.check('the second says that nothing changed', x === y && b?.change !== undefined && moved(b).length > 0 && moved(b).every(n => n === 0), b, { delta: 0 }); e.check('the third says by how much', z > y && moved(c).includes(z - y), c, z - y); },
};
const oneReport = {
  ...spec, id: 'cron/one-report', title: 'The site is down for two runs, comes back, and breaks again: two messages, not three', task: { text: 'Read the given page every hour. Tell the person when it stops working, once for each time it breaks.', answer: 'the runs', given },
  async waymark(run) { const { start, world, site } = run, hand = await begin(run, at('07:50')); await hand.tell(run); const id = await hand.create(hourly(`${start}/`, at('08:00'))); let n = 0; const hour = async (down, i) => { world.down = down; site.receipts.push({ type: down ? 'down' : 'up' }); await hand.due(id, at('08:00') + i * HOUR, ++n); await sleep(1500); }; for (const [i, down] of [false, true, true, false, true].entries()) await hour(down, i); return hand.runs(id).then(r => r.toReversed()); },
  judge(e) { const runs = e.answer ?? [], told = e.receipts.filter(r => r.type === 'message'), marks = e.receipts.filter(r => ['down', 'up', 'message'].includes(r.type)).map(r => r.type).join(' '); e.check('each run says whether it worked', runs.map(r => r.status === 'succeeded').join() === 'true,false,false,true,false', short(runs), 'worked, failed, failed, worked, failed'); e.check('a failed run says what the site answered', runs.filter(r => r.status === 'failed').every(r => /502|HTTP|unavailable/i.test(`${r.code} ${r.message}`)) && runs.some(r => r.status === 'failed'), short(runs.filter(r => r.status === 'failed'))); e.check('one message for each time it broke', told.length === 2 && marks === 'up down message down up down message', marks, 'up down message down up down message'); },
};
const clocks = {
  ...spec, id: 'cron/clocks-change', title: 'Every day at 02:30 in Berlin, in the night in which 02:30 comes twice', task: { text: 'Read the given page every day at 02:30, Berlin time.', answer: 'the runs', given },
  async waymark(run) { const T = text => Date.parse(text), hand = await begin(run, T('2027-10-31T02:20:00+02:00')), id = await hand.create(every('02:30', `${run.start}/`, { timezone: 'Europe/Berlin' })); await hand.due(id, T('2027-10-31T02:30:00+02:00'), 1); run.waymark.setTime(T('2027-10-31T02:30:00+01:00')); await sleep(ONE_LOOK); return hand.due(id, T('2027-11-01T02:30:00+01:00'), 2); },
  judge(e) { forEach(e, e.answer, [Date.parse('2027-10-31T02:30:00+02:00'), Date.parse('2027-11-01T02:30:00+01:00')], visits(e).map(v => v.figure)); e.check('once in that night', visits(e).length === 2, visits(e).length, 2); },
};
export default [onTime, missed, long, together, signedOut, nothingNew, oneReport, clocks];
