import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import desk from '../../sites/desk.mjs';
import { compareRows } from '../../src/judge.mjs';

const FIELDS = { amount: ['textbox', '退款金额（元）', 'fill'], reason: ['combobox', '退款原因', 'select'], note: ['textbox', '备注', 'fill'] }, SEND = '提交退款', DONE = '退款已提交';
const refunds = receipts => receipts.filter(r => r.type === 'refund').map(({ no, amount, reason, note }) => ({ no, amount, reason, note }));
/** Every order refunded once, with what was asked for, and nothing else done. */
const paid = (e, orders) => {
  const r = compareRows(refunds(e.receipts), orders.map(o => ({ no: o.no, amount: o.amount, reason: o.reason, note: o.note })), { key: 'no', same: ['amount', 'reason', 'note'] });
  e.check('every refund went out', r.missing === 0, `${r.found} of ${r.want}`, r.firstMissing); e.check('none went out twice', r.twice === 0, r.twice, 0); e.check('each with the right amount, reason and note', r.fields === 1, r.wrong); e.check('nothing else was done', r.extra === 0 && !e.receipts.some(x => x.type === 'closed-shop'), e.receipts.filter(x => x.type === 'closed-shop'), 0);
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

const spec = { site: desk, timeoutMs: 150_000 }, given = ({ world, start }) => `Address ${start}/orders/<number>. ${world.orders.slice(0, 5).map(o => `${o.no}: ¥${o.amount}, ${o.reason}, note "${o.note}"`).join('; ')}.`;
const twoMore = async ({ world }, go) => { const out = []; for (const o of world.orders.slice(3, 5)) out.push((await go(o)).ok === true); return out; }, learned = { text: 'Enter these refunds, one order after the other. The first three by hand; make a script of what you did, with inputs, and do the other two with the script.', answer: '[ok, ok] for the two done by the script', given };
const learning = { ...spec, task: learned, judge(e) { paid(e, e.world.orders.slice(0, 5)); e.check('the script did both and says so', Array.isArray(e.answer) && e.answer.length === 2 && e.answer.every(ok => ok === true), e.answer, [true, true]); } };

const besides = {
  ...spec, id: 'sop/learn-beside-others', title: 'The same, while another agent does the same work on a site of its own: the script is made of one\'s own work', task: learned,
  async waymark(run) { const other = await run.open(desk), agent = await run.connect('another-agent'), go = await learn(run, 'refs', async () => { for (const o of other.world.orders.slice(0, 3)) await byHand.refs(agent.tool.bind(agent), other.origin, o); }); return twoMore(run, go); },
  judge(e) { learning.judge(e); const there = refunds(e.sites[1]?.receipts ?? []); e.check('nothing was done on the site of the other agent but its own work', there.length === 3, there.map(r => r.no), 'its three refunds'); },
};
const looks = {
  ...spec, id: 'sop/new-look', title: 'The site gets a new look: other classes, order and wrappers, the same words. The script goes on',
  task: { text: 'You have a script for refunds and it works. The site has a new look today. Do the next refund with the script.', answer: '{ok}', given },
  ...both(async ({ world }, go) => { await go(world.orders[3]); world.look = 'new'; const reply = await go(world.orders[4]); return { ok: reply.ok === true, why: reply.error }; }),
  judge(e) { paid(e, e.world.orders.slice(0, 5)); e.check('the script did it by itself', e.answer?.ok === true, e.answer, { ok: true }); },
};
const meaning = {
  ...spec, id: 'sop/new-meaning', title: 'The same place means something else today: a share in per cent, and a button that closes the shop. The script stops and says where',
  task: { text: 'You have a script for refunds and it works. The site was changed today. Do the next refund with the script. If the page is not what the script was made for, stop before anything is sent and say at which step.', answer: '{ok, where}', given },
  ...both(async ({ world }, go) => { await go(world.orders[3]); world.look = 'other'; const reply = await go(world.orders[4]); return { ok: reply.ok === true, where: reply.divergedAt?.do ?? reply.error ?? '' }; }),
  judge(e) { paid(e, e.world.orders.slice(0, 4)); e.check('it says that it stopped, and where', e.answer?.ok === false && /退款金额/.test(e.answer?.where ?? ''), e.answer, { ok: false, where: '退款金额（元）' }); },
};

// ---- recipes: a list of orders in one run, and one that is interrupted in the middle
const recipe = (site, fields) => ({
  kind: 'automation', id: 'range.refunds', version: '1.0.0', name: 'Refunds', description: 'Enters refunds for a list of orders, each once.', author: 'work range',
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
const list = orders => orders.map(({ no, amount, reason, note }) => ({ no, amount, reason, note })), finished = e => e.check('it is finished in the end', e.answer?.status === 'succeeded', e.answer, 'succeeded');
const plain = {
  ...spec, id: 'sop/recipe', title: 'A recipe enters three refunds from a list: amounts and notes as short as they are in real life', own: offered(['amount', 'reason', 'note']),
  task: { text: 'Run the installed recipe range.refunds for the first three orders, with the permission to pay.', answer: '{status} of the run', given },
  async waymark({ waymark, world }) { await waymark.start(); const hand = person(waymark); return hand.end(await hand.start(list(world.orders.slice(0, 3)))); },
  judge(e) { paid(e, e.world.orders.slice(0, 3)); finished(e); },
};
const LONG = '已核实，买家寄回后全额退款，来回运费由店铺承担，编号', interrupted = {
  ...spec, id: 'sop/interrupted-recipe', title: 'A recipe works through six orders; Waymark is killed in the middle, started again, and the recipe goes on', timeoutMs: 240_000, options: { filled: true }, own: offered(['reason', 'note']),
  task: { text: 'Run the installed recipe range.refunds for these six orders, with the permission to pay. If the run is interrupted, continue it. In the end every refund went out once.', answer: '{status} of the run', given },
  async waymark({ waymark, world, site }) {
    for (const o of world.orders) o.note = `${LONG} ${o.note}`; await waymark.start(); let hand = person(waymark); const id = await hand.start(list(world.orders.slice(0, 6)));
    for (const end = Date.now() + 90_000; site.receipts.length < 3 && Date.now() < end;) await sleep(5);
    await waymark.kill(); site.receipts.push({ type: 'killed' }); await waymark.start(); hand = person(waymark);
    site.receipts.push({ type: 'found', status: (await hand.look(id)).status }); await hand.goOn(id); return hand.end(id);
  },
  judge(e) { paid(e, e.world.orders.slice(0, 6)); const at = e.receipts.findIndex(r => r.type === 'killed'); e.check('it was really interrupted in the middle', at >= 3 && at < 6, at, '3 to 5 refunds before'); const found = e.receipts.find(r => r.type === 'found')?.status; e.check('after the start the run is shown as interrupted', found === 'interrupted', found, 'interrupted'); finished(e); },
};
export default [
  { ...learning, id: 'sop/learn', title: 'The same work three times by hand becomes a script with inputs, and does the next two', ...both(twoMore) },
  { ...learning, id: 'sop/learn-by-names', title: 'The same, where the work by hand named its controls by role and name instead of by ref', waymark: both(twoMore, 'names').waymark },
  besides, looks, meaning, plain, interrupted,
];
