import { seenFailing } from './judged.mjs';

const day = (time, d = 10) => new Date(Date.parse(`2027-03-${d}T${time}:00+08:00`)).toISOString(), ran = (dueAt, figure, more = {}) => ({ status: 'succeeded', dueAt, message: '167 chars', features: { metadata: { views: figure } }, ...more }), visit = figure => ({ type: 'visit', figure });
const each = { 'one run for each due time': e => { (e.answer.runs ?? e.answer.morning ?? e.answer).pop(); }, 'each run holds what the page showed then': e => { (e.answer.morning ?? e.answer)[0].features.metadata.views = 5; } };

seenFailing('cron/on-time', () => ({ receipts: [visit(100), visit(200)], answer: [ran(day('08:00'), 100), ran(day('08:00', 11), 200)] }), { ...each, 'the page was visited once for each': e => { e.receipts.push(visit(200)); } });
seenFailing('cron/missed-while-off', () => ({ receipts: [visit(100)], answer: { morning: [ran(day('08:00', 11), 100, { missed: 1 })], night: [{ status: 'interrupted', dueAt: day('01:00', 11), message: 'Missed window (>6h); skipped.' }], off: { minutes: 1540, missed: ['早上', '夜里'] } } }), {
  ...each, 'what is too late is left out, with the reason': e => { e.answer.night[0].message = ''; }, 'one visit in all': e => { e.receipts.push(visit(200)); }, 'it says how long it was off and which schedules missed their time': e => { e.answer.off = null; }, 'the first morning that was missed is named as missed': e => { delete e.answer.morning[0].missed; },
});
const rows = figures => ({ rows: figures.map((figure, i) => ({ part: i + 1, figure })) });
seenFailing('cron/longer-than-interval', w => { w.most = 1; return { receipts: [1, 2, 3, 4, 5, 6].map(visit), answer: { during: 1, runs: [ran(day('09:00'), 1, { result: rows([1, 2, 3]) }), ran(day('10:00'), 4, { result: rows([4, 5, 6]) })] } }; }, {
  'one run for each due time': each['one run for each due time'], 'only one was at work when the next hour came': (e, w) => { w.most = 2; }, 'each run holds what the pages showed then': e => { e.answer.runs[1].result.rows[0].figure = 1; },
});
const sites = w => Array.from({ length: 5 }, (_, i) => ({ world: { name: i ? `栏目 x${i}` : w.name, most: 1 }, receipts: Array.from({ length: i ? 1 : 2 }, () => visit(1)) }));
seenFailing('cron/several-at-once', w => ({ sites: sites(w), answer: [0, 1, 2, 3, 4, 0].map(i => [ran(day('08:00'), 1, { excerpt: { title: i ? `栏目 x${i}` : w.name } })]) }), {
  'one result for each schedule, for the time it was due': e => { e.answer[5] = []; }, 'each site was visited as often as asked': e => { e.sites[1].receipts.push(visit(2)); }, 'no site had two visits at once': e => { e.sites[0].world.most = 2; }, 'each result is of its own site': e => { e.answer[1] = e.answer[2]; },
});
const asked = { type: 'sent-to-sign-in' }, message = { type: 'message', text: 'x', events: [{ event: 'schedule_failed' }] };
seenFailing('cron/signed-out', () => ({ receipts: [visit(1), { type: 'ended' }, asked, message, { type: 'signed-in-again' }, visit(2)], answer: [ran(day('08:00'), 1), { status: 'failed', code: 'SITE_PUSHBACK', message: 'Schedule stopped: login_wall.' }, ...Array(4).fill({ status: 'skipped', code: 'SITE_PACED', message: 'skipped' }), ran(undefined, 2), ran(day('14:00'), 2)] }), {
  'it ran before, and runs again after the new sign-in': e => { e.answer.at(-1).status = 'skipped'; }, 'the first run without a sign-in says why': e => { e.answer[1] = { status: 'failed', message: 'failed' }; }, 'the person hears of it once': e => { e.receipts.push(message); }, 'the site is not asked every hour while nobody is signed in': e => { e.receipts.splice(2, 0, asked, asked, asked); }, 'every due time has a record': e => { e.answer.splice(3, 1); },
});
const change = views => ({ status: 'succeeded', change: { delta: { views } } });
seenFailing('cron/nothing-new', () => ({ receipts: [visit(100), visit(100), visit(130)], answer: [{ status: 'succeeded' }, change(0), change(30)] }), { 'three runs': e => { e.answer[0].status = 'failed'; }, 'the second says that nothing changed': e => { delete e.answer[1].change; }, 'the third says by how much': e => { e.answer[2] = change(0); } });
const bad = { status: 'failed', message: 'The site answered 502' }, marks = names => names.split(' ').map(type => ({ type }));
seenFailing('cron/one-report', () => ({ receipts: marks('up down message down up down message'), answer: [ran(day('08:00'), 1), bad, bad, ran(day('11:00'), 1), bad].map(r => ({ ...r })) }), { 'each run says whether it worked': e => { e.answer[1].status = 'succeeded'; }, 'a failed run says what the site answered': e => { e.answer[1].message = 'network'; }, 'one message for each time it broke': e => { e.receipts = marks('up down message down message up down message'); } });
const night = [new Date('2027-10-31T02:30:00+02:00').toISOString(), new Date('2027-11-01T02:30:00+01:00').toISOString()];
seenFailing('cron/clocks-change', () => ({ receipts: [visit(1), visit(2)], answer: [ran(night[0], 1), ran(night[1], 2)] }), { ...each, 'once in that night': e => { e.receipts.push(visit(3)); } });
