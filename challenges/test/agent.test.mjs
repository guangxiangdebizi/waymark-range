// Visitors that act on the page themselves: what they are given, what their acts become, and that their first answer counts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { challengeSite } from '../server.mjs';
import { live } from '../src/agent.mjs';
import { program } from '../src/answers.mjs';
import { FAMILIES, compose } from '../src/families.mjs';
import { report } from '../src/report.mjs';
import { onThePage, scores } from '../src/scores.mjs';
import { digest, given, visits } from '../src/set.mjs';
import { words } from '../src/words.mjs';
import { onPage, wants } from '../models/agent.mjs';

function body() {
  const did = [], page = { n: 0, viewportSize: () => ({ width: 1000, height: 800 }), screenshot: async () => Buffer.from(`picture ${++page.n}`), keyboard: { press: async k => did.push(['key', k]) }, mouse: { wheel: async (_x, y) => did.push(['wheel', y]) } };
  const hand = { page, at: [2, 2], down: false, go: async p => did.push(['go', ...p]), press: async () => { hand.down = true; did.push(['press']); }, release: async () => { hand.down = false; did.push(['release']); }, click: async p => did.push(['click', ...p]), type: async t => did.push(['type', t]) };
  return { page, hand, did };
}
const text = shot => Buffer.from(shot, 'base64').toString();

test('it sees the page, does one thing, and sees it again; what cannot be done is said and costs a turn', async () => {
  const { page, hand, did } = body(), heard = [], plan = [{ do: 'click', at: [10, 20] }, { do: 'fly' }, { do: 'click', at: ['x', 1] }, { do: 'release' }, { do: 'watch', ms: 300, every: 100 }, { do: 'drag', along: [[1, 1], [5, 5], [9, 9]] }, { do: 'drag', along: [null, [6, 6]] }, { do: 'type', text: 'AB', at: [3, 4] }, { do: 'key', key: 'Enter' }, { do: 'key', key: 'F5' }, { do: 'hold', at: [7, 7], ms: 20 }, { do: 'scroll', by: 50 }];
  const got = await live({ page, hand, say: async t => { heard.push(t); return plan[t.step - 1]; }, over: () => did.some(d => d[0] === 'wheel'), steps: 20 });
  assert.deepEqual({ steps: got.steps, ended: got.ended }, { steps: 12, ended: 'over' });
  assert.deepEqual(did, [['click', 10, 20], ['go', 1, 1], ['press'], ['go', 5, 5], ['go', 9, 9], ['release'], ['go', 2, 2], ['press'], ['go', 6, 6], ['release'], ['click', 3, 4], ['type', 'AB'], ['key', 'Enter'], ['go', 7, 7], ['press'], ['release'], ['wheel', 50]]);
  assert.deepEqual(heard.map(t => t.note), [null, null, 'There is no "fly"', 'A position is [x, y]', 'Nothing is held', null, null, null, null, null, 'Not a key it may press', null]);
  assert.equal(new Set(heard.map(t => t.visit)).size, 1); assert.deepEqual([heard[0].width, heard[0].height, text(heard[0].shots[0]), text(heard[1].shots[0])], [1000, 800, 'picture 1', 'picture 2']);
  assert.equal(heard[5].shots.length, 3); assert.equal(heard[5].at.length, 3); assert.ok(heard[5].at[2] >= 195); assert.ok(!JSON.stringify({ ...heard[0], shots: [] }).includes('seed'));
});
test('it may give up, and it does not go on for ever', async () => {
  const one = body(); assert.equal((await live({ ...one, say: async () => ({ do: 'give up' }), over: () => false })).ended, 'gave up'); assert.equal((await live({ ...body(), say: async () => null, over: () => false })).ended, 'gave up');
  const two = await live({ ...body(), say: async () => ({ do: 'wait', ms: 1 }), over: () => false, steps: 2 }); assert.deepEqual([two.ended, two.steps, two.acts.length], ['steps', 2, 2]);
});
test('acts are understood in our form and in those that models for computers were trained in', () => {
  for (const [said, want] of [
    ['I could say {"do": "wait", "ms": 5} but {"do": "click", "at": [500, 250]}', { do: 'click', at: [500, 250] }],
    ['Thinking.\n<tool_call>\n{"name": "computer_use", "arguments": {"action": "left_click", "coordinate": [500, 411]}}\n</tool_call>', { do: 'click', at: [500, 411] }],
    ['<tool_call>{"name":"computer_use","arguments":{"action":"left_click_drag","start_coordinate":[1,2],"coordinate":[3,4]}}</tool_call>', { do: 'drag', along: [[1, 2], [3, 4]] }],
    ['{"name":"computer_use","arguments":{"action":"left_click_drag","coordinate":[3,4]}}', { do: 'drag', along: [null, [3, 4]] }], ['{"action_type":"keyboard_enter"}', { do: 'key', key: 'Enter' }], ['{"action_type":"navigate_back"}', { do: 'navigate_back' }],
    ['<tool_call>{"action_type": "click", "coordinate": [500, 411]}</tool_call>', { do: 'click', at: [500, 411] }],
    ['{"action_type": "input_text", "text": "K7", "coordinate": [5, 6]}', { do: 'type', text: 'K7', at: [5, 6] }],
    ['{"name":"computer_use","arguments":{"action":"key","keys":["Enter"]}}', { do: 'key', key: 'Enter' }],
    ['{"name":"computer_use","arguments":{"action":"wait","time":2}}', { do: 'wait', ms: 2000 }],
    ['{"name":"computer_use","arguments":{"action":"terminate","status":"failure"}}', { do: 'give up' }],
    ['I am not sure.', null], ['{"colour": "red"}', null], ['', null]]) assert.deepEqual(wants(said), want, said);
  assert.deepEqual(onPage({ do: 'click', at: [500, 250] }, { width: 1100, height: 860 }), { do: 'click', at: [550, 215] }); assert.deepEqual(onPage({ do: 'drag', along: [[0, 0], [1000, 1000]] }, { width: 100, height: 50 }).along, [[0, 0], [100, 50]]); assert.deepEqual(onPage({ do: 'drag', along: [null, [500, 500]] }, { width: 100, height: 50 }).along, [null, [50, 25]]);
});
test('as a program: it remembers what was done, and only the latest pictures, those of one turn together', async t => {
  const seen = [], server = createServer(async (req, res) => { let b = ''; for await (const c of req) b += c; seen.push(JSON.parse(b).messages); res.end(JSON.stringify({ choices: [{ message: { content: seen.length === 4 ? '{"do": "watch", "ms": 300, "every": 100}' : seen.length < 6 ? `{"do": "click", "at": [${seen.length}00, 500]}` : 'Hm.' } }] })); }); server.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => server.close());
  Object.assign(process.env, { MODEL_URL: `http://127.0.0.1:${server.address().port}`, MODEL_NAME: 'stub', MODEL_SEES: '4' }); const p = program(`"${process.execPath}" "${fileURLToPath(new URL('../models/agent.mjs', import.meta.url))}"`), { page, hand, did } = body();
  const got = await live({ page, hand, say: turn => p.ask(turn), over: () => false, steps: 6 }); p.close();
  assert.deepEqual(did, [['click', 100, 400], ['click', 200, 400], ['click', 300, 400], ['click', 500, 400]]); assert.equal(got.acts[5].do, 'something that was not said as JSON');
  const last = seen[5], pictures = m => (Array.isArray(m.content) ? m.content.filter(c => c.type === 'image_url').length : 0), all = n => seen[n].filter(m => m.role === 'user').map(pictures); assert.equal(last[0].role, 'system'); assert.equal(last.filter(m => m.role === 'assistant').length, 5);
  assert.deepEqual(all(3), [1, 1, 1, 1]); assert.deepEqual(all(4), [0, 0, 0, 1, 3], 'one more would be five'); assert.deepEqual(all(5), [0, 0, 0, 0, 3, 1]);
  assert.ok(last[1].content.includes('The first answer that you submit')); assert.ok(last.at(-1).content[0].text.startsWith('Turn 6 of 6'));
});
test('an agent with a browser of its own gets questions of a set by address, and its first answer counts', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'visits-')); t.after(() => rmSync(folder, { recursive: true, force: true }));
  const T = words('en'), questions = ['read-letters', 'pick-things'].map(family => { const made = compose(family, { seed: `set/x/${family}`, level: 2, epoch: 1 }), item = given(made, T.ask(made.ask)), d = digest(item); return { id: d.slice(0, 16), digest: d, family, level: 2, epoch: 1, seed: made.seed }; });
  const site = challengeSite({ visits: { folder, questions, lang: 'en' }, gate: { needs: ['known', 'owner', 'fresh', 'once', 'form', 'right'] } }), origin = await site.listen(0); t.after(() => site.close());
  const visitor = () => { let cookie = ''; return async (path, sent) => { const got = await fetch(origin + path, { method: sent ? 'POST' : 'GET', headers: cookie ? { cookie } : {}, ...(sent ? { body: JSON.stringify(sent) } : {}) }); cookie = got.headers.get('set-cookie')?.split(';')[0] ?? cookie; return { status: got.status, data: (got.headers.get('content-type') ?? '').includes('json') ? await got.json() : await got.text() }; }; }, ann = visitor();
  const { of, left } = (await ann('/visits?as=ann')).data; assert.equal(of, 2); assert.equal(left.length, 2); assert.ok(!JSON.stringify(left).includes('set/x')); assert.equal((await ann('/visits')).status, 400); assert.equal((await ann('/visit?as=ann&item=none')).status, 404);
  const right = asked => { const { made } = site.gate.get(asked.id); return FAMILIES.get(made.family).solve(made.truth, made.view); };
  assert.equal((await ann(left[0])).status, 200); const first = (await ann('/ask', {})).data, again = (await ann('/ask', {})).data; assert.equal(first.ask, again.ask); assert.equal(first.only, true); assert.equal((await ann('/ask', { again: true })).status, 409); assert.ok(!JSON.stringify(first).includes('set/x'));
  await ann('/shown', { id: again.id }); const got = (await ann('/answer', { id: again.id, answer: right(again), trace: [] })).data; assert.equal(got.open, true); assert.equal((await ann('/send', { token: got.token, text: 'hello' })).data.ok, true);
  assert.equal((await ann(left[0])).status, 409, 'answered already'); assert.equal((await ann('/visits?as=ann')).data.left.length, 1); assert.equal((await ann('/visits?as=bob')).data.left.length, 2);
  await ann(left[1]); const wrong = (await ann('/ask', {})).data; assert.deepEqual((await ann('/answer', { id: wrong.id, answer: 'no', trace: [] })).data, { open: false, token: null, next: 'nothing' }); await ann('/answer', { id: wrong.id, answer: right(wrong), trace: [] });
  const rows = visits(folder), key = new Map(questions.map(q => [q.id, q])); assert.deepEqual(rows.map(r => [r.how, r.right, r.open, r.sent]), [['own:ann', true, true, true], ['own:ann', false, false, false]]);
  const items = questions.map(({ seed, ...q }) => { void seed; return q; }), who = onThePage(items, key, [...rows, { ...rows[1], how: 'acts:bob', key: 'b', gaveUp: true }]); assert.deepEqual(Object.keys(who), ['ann (on the page)', 'bob (on the page)']); assert.deepEqual(who['ann (on the page)'].map(r => [r.right, r.missing]), questions.map(q => [q.family === rows[0].family, false])); assert.equal(who['bob (on the page)'].filter(r => r.missing).length, 1);
  assert.match(scores({ name: 'x', items: 2, families: 2, levels: [2], epochs: [1], frozen: '2026-12-29', commit: 'c' }, { ann: who['ann (on the page)'] }).text, /\| ann \| 1\/2/); assert.match(report(rows), /own:ann · own · mouse/);
});
