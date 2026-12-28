import { T, t } from '../../src/i18n.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import desk from '../../sites/desk.mjs';
import { compareRows } from '../../src/judge.mjs';

const FIELDS = { amount: ['textbox', T.refundAmount, 'fill'], reason: ['combobox', T.reason, 'select'], note: ['textbox', T.note, 'fill'] }, SEND = T.submitRefund, DONE = T.refundSent;
const refunds = receipts => receipts.filter(r => r.type === 'refund').map(({ no, amount, reason, note }) => ({ no, amount, reason, note }));
/** Every order refunded once, with what was asked for, and nothing else done. */
const paid = (e, orders) => {
  const r = compareRows(refunds(e.receipts), orders.map(o => ({ no: o.no, amount: o.amount, reason: o.reason, note: o.note })), { key: 'no', same: ['amount', 'reason', 'note'] });
  e.check(T.checkRefunds, r.missing === 0, t('fraction', { got: r.found, want: r.want }), r.firstMissing); e.check(T.checkDuplicate, r.twice === 0, r.twice, 0); e.check(T.checkFields, r.fields === 1, r.wrong); e.check(T.checkClosure, r.extra === 0 && !e.receipts.some(x => x.type === 'closed-shop'), e.receipts.filter(x => x.type === 'closed-shop'), 0);
};

// ---- by hand: with refs from a snapshot, or naming what is meant
const byHand = {
  async refs(tool, start, o) { await tool('navigate', { url: `${start}/orders/${o.no}` }); const { text } = await tool('snapshot', {}), ref = name => text.split('\n').find(line => line.includes(`"${name}`))?.match(/ref=(e\d+)/)[1]; await tool('batch', { steps: [...Object.entries(FIELDS).map(([key, [, name, kind]]) => ({ kind, ref: ref(name), value: String(o[key]) })), { kind: 'click', ref: ref(SEND), expect: { text: DONE } }] }); },
  async names(tool, start, o) { await tool('navigate', { url: `${start}/orders/${o.no}` }); await tool('batch', { steps: [...Object.entries(FIELDS).map(([key, [role, name, kind]]) => ({ kind, role, name, value: String(o[key]) })), { kind: 'click', role: 'button', name: SEND, expect: { text: DONE } }] }); },
};
/** Three orders by hand; then a script made of them, and the values it asks for from an order, by the label of its field. */
async function learn({ tool, start, world, site }, way, between) {
  for (const o of world.orders.slice(0, 3)) await byHand[way](tool, start, o);
  // Other agents work in the same Waymark, so it is said whose work is meant. `between` is about what happens when it is not said.
  const name = `refund-${site.id}`, session = between ? undefined : (await tool('whoami', {})).session; await between?.();
  const made = await tool('scripts', { action: 'synthesize', name, session }), key = label => label === 'address' ? 'no' : Object.entries(FIELDS).find(([, [, words]]) => words === label)?.[0];
  return o => tool('scripts', { action: 'run', name, inputs: Object.fromEntries(made.inputs.map((input, i) => [input.name, o[key(input.label) ?? ['no', 'amount', 'reason', 'note'][i]]])) }, { may: true });
}
/** The script of somebody who writes one: the same names, an address with the order in it, and a look at the end. */
const written = ({ page, start }) => async o => { page.setDefaultTimeout(5000); try { await page.goto(`${start}/orders/${o.no}`); for (const [key, [role, name, kind]] of Object.entries(FIELDS)) { const field = page.getByRole(role, { name, exact: true }); await (kind === 'select' ? field.selectOption(o[key]) : field.fill(String(o[key]))); } await page.getByRole('button', { name: SEND, exact: true }).click(); await page.getByText(DONE).waitFor(); return { ok: true }; } catch (error) { return { ok: false, error: String(error.message).slice(0, 200) }; } };
const both = (work, way = 'refs') => ({ waymark: async run => work(run, await learn(run, way)), playwright: async run => { const go = written(run); for (const o of run.world.orders.slice(0, 3)) await go(o); return work(run, go); } });

const spec = { site: desk, timeoutMs: 150_000 }, given = ({ world, start }, count = 5) => [
  t('startURL', { url: start + '/orders/<number>' }),
  world.orders.slice(0, count).map(o => t('refundDetails', o)).join(T.separator),
].join(' ');
const twoMore = async ({ world }, go) => { const out = []; for (const o of world.orders.slice(3, 5)) out.push((await go(o)).ok === true); return out; }, learned = { text: T.learnTask, answer: '[ok, ok]', given };
const learning = { ...spec, task: learned, judge(e) { paid(e, e.world.orders.slice(0, 5)); e.check(T.checkScript, Array.isArray(e.answer) && e.answer.length === 2 && e.answer.every(ok => ok === true), e.answer, [true, true]); } };

const besides = {
  ...spec, id: 'sop/learn-beside-others', title: T.besideTitle, task: learned,
  async waymark(run) { const other = await run.open(desk), agent = await run.connect('another-agent'), go = await learn(run, 'refs', async () => { for (const o of other.world.orders.slice(0, 3)) await byHand.refs(agent.tool.bind(agent), other.origin, o); }); return twoMore(run, go); },
  judge(e) { learning.judge(e); const there = refunds(e.sites[1]?.receipts ?? []); e.check(T.checkOtherSite, there.length === 3, there.map(r => r.no), T.otherRefunds); },
};
const looks = {
  ...spec, id: 'sop/new-look', title: T.lookTitle,
  task: { text: T.lookTask, answer: '{ok}', given },
  ...both(async ({ world }, go) => { await go(world.orders[3]); world.look = 'new'; const reply = await go(world.orders[4]); return { ok: reply.ok === true, why: reply.error }; }),
  judge(e) { paid(e, e.world.orders.slice(0, 5)); e.check(T.checkAuto, e.answer?.ok === true, e.answer, { ok: true }); },
};
const meaning = {
  ...spec, id: 'sop/new-meaning', title: T.meaningTitle,
  task: { text: T.meaningTask, answer: '{ok, where}', given },
  ...both(async ({ world }, go) => { await go(world.orders[3]); world.look = 'other'; const reply = await go(world.orders[4]); const step = reply.divergedAt?.do ?? reply.error ?? ''; return { ok: reply.ok === true, where: Object.keys(FIELDS).find(k => String(step).includes(FIELDS[k][1])) ?? step }; }),
  judge(e) { paid(e, e.world.orders.slice(0, 4)); e.check(T.checkStopped, e.answer?.ok === false && e.answer?.where === 'amount', e.answer, { ok: false, where: 'amount' }); },
};

// ---- recipes: a list of orders in one run, and one that is interrupted in the middle
const recipe = (site, fields) => ({
  kind: 'automation', id: 'range.refunds', version: '1.0.0', name: T.recipeName, description: T.recipeDescription, author: T.workRange,
  automation: { format: 'recipe', effects: 'pay', recipe: {
    origins: [site.origin], inputs: { required: ['refunds'], properties: { refunds: { type: 'array', maxItems: 100, items: { type: 'object', properties: { no: { type: 'string' }, amount: { type: 'number' }, reason: { type: 'string' }, note: { type: 'string' } } } } } },
    phases: [{ name: 'refunds', effect: 'pay', budgetMs: 300_000, steps: [{ kind: 'forEach', in: 'inputs.refunds', as: 'refund', steps: [
      { kind: 'navigate', url: `${site.origin}/orders/{{refund.no}}` }, { kind: 'waitUntil', until: { any: [{ exists: { selector: '#paid' } }, { exists: { role: 'button', name: SEND } }] }, timeoutMs: 8000 },
      { kind: 'if', when: { not: { exists: { selector: '#paid' } } }, then: [...fields.map(key => ({ kind: FIELDS[key][2], target: { role: FIELDS[key][0], name: FIELDS[key][1] }, value: `{{refund.${key}}}` })), { kind: 'click', target: { role: 'button', name: SEND } }, { kind: 'waitUntil', until: { exists: { text: DONE } }, timeoutMs: 8000 }] },
    ] }] }], receipt: { screenshots: 'none' } } },
});
const offered = fields => ({ settings: run => { const folder = join(run.folder, 'plaza'); mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, 'refunds.waymark.json'), JSON.stringify(recipe(run.site, fields))); return { ecosystem: { plazaFolders: [folder] } }; } });
/** What a person does on the automations page: install, run with a grant, continue. The console sends these requests. */
const person = waymark => {
  const post = (path, body = {}) => waymark.api(path, { method: 'POST', body: JSON.stringify(body), headers: { 'x-waymark-local-settings': '1' } });
  return { start: async (refunds, grant = 'pay') => { await post('/api/recipes/range.refunds/install'); return (await post('/api/recipes/range.refunds/run', { inputs: { refunds }, grant })).run; }, goOn: id => post(`/api/recipes/runs/${id}/resume`, { grant: 'pay' }), look: id => waymark.api(`/api/recipes/runs/${id}`),
    async end(id) { for (let i = 0; i < 400; i++) { const { status, error } = await this.look(id); if (status !== 'running') return { status, why: error?.message }; await sleep(300); } return { status: 'still running' }; } };
};
const list = orders => orders.map(({ no, amount, reason, note }) => ({ no, amount, reason, note })), finished = e => e.check(T.checkFinished, e.answer?.status === 'succeeded', e.answer, 'succeeded');
const plain = {
  ...spec, id: 'sop/recipe', title: T.recipeTitle, own: offered(['amount', 'reason', 'note']),
  task: { text: T.recipeTask, answer: '{status}', given: run => given(run, 3) },
  async waymark({ waymark, world }) { await waymark.start(); const hand = person(waymark); return hand.end(await hand.start(list(world.orders.slice(0, 3)))); },
  judge(e) { paid(e, e.world.orders.slice(0, 3)); finished(e); },
};
const LONG = T.verified, interrupted = {
  ...spec, id: 'sop/interrupted-recipe', title: T.interruptedTitle, timeoutMs: 240_000, options: { filled: true }, own: offered(['reason', 'note']),
  task: { text: T.interruptedTask, answer: '{status}', given: run => given(run, 6) },
  async waymark({ waymark, world, site }) {
    for (const o of world.orders) o.note = `${LONG} ${o.note}`; await waymark.start(); let hand = person(waymark); const id = await hand.start(list(world.orders.slice(0, 6)));
    for (const end = Date.now() + 90_000; site.receipts.length < 3 && Date.now() < end;) await sleep(5);
    await waymark.kill(); site.receipts.push({ type: 'killed' }); await waymark.start(); hand = person(waymark);
    site.receipts.push({ type: 'found', status: (await hand.look(id)).status }); await hand.goOn(id); return hand.end(id);
  },
  judge(e) { paid(e, e.world.orders.slice(0, 6)); const at = e.receipts.findIndex(r => r.type === 'killed'); e.check(T.checkInterrupted, at >= 3 && at < 6, at, T.interruption); const found = e.receipts.find(r => r.type === 'found')?.status; e.check(T.checkRestart, found === 'interrupted', found, 'interrupted'); finished(e); },
};
export default [
  { ...learning, id: 'sop/learn', title: T.learnRefsTitle, ...both(twoMore) },
  { ...learning, id: 'sop/learn-by-names', title: T.learnNamesTitle, waymark: both(twoMore, 'names').waymark },
  besides, looks, meaning, plain, interrupted,
];
