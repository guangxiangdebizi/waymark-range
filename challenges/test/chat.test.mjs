import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { onTrack } from '../src/draw-b.mjs';
import { ASKS, FAMILIES, MODES, compose } from '../src/families.mjs';
import { program } from '../src/answers.mjs';
import { HOW, called, complete, frames, meant, question, read } from '../models/chat.mjs';

const row = (id, more = {}) => { const m = compose(id, { seed: 3, level: 2 }); return { id: 1, family: id, mode: m.mode, level: 2, ask: 'Do it.', view: m.view, assets: Object.fromEntries(Object.entries(m.assets).map(([k, v]) => [k, v.toString('base64')])), screenshot: 'iVBORw0KGgo=', truth: undefined, ...more, m }; };
test('every mode has its way to say an answer, and no question holds the truth', () => {
  assert.deepEqual(Object.keys(HOW).sort(), [...MODES].sort());
  for (const f of FAMILIES.values()) { const { m, ...r } = row(f.id), text = question(r).messages[0].content.filter(c => c.type === 'text').map(c => c.text).join('\n'); assert.ok(text.includes('{"answer"')); if (typeof m.truth.text === 'string' && m.truth.text.length > 2) assert.ok(!text.includes(m.truth.text), f.id); }
});
test('the answer is found behind any amount of talk', () => {
  for (const [said, want] of [['{"answer": "AB12"}', 'AB12'], ['I see {three} cats.\n```json\n{"answer": [0, 4]}\n```', [0, 4]], ['{"note": 1} so {"answer": {"x": 1}} done', { x: 1 }], ['{"answer": null}', null], ['no idea', null], ['', null], ['18', 18], [' "AB12"\n', 'AB12'], ['[0, 4]', [0, 4]], ['null', null], ['{"x": 1}', null], ['{"answer": [[1,2],[3,4]]} {', [[1, 2], [3, 4]]]]) assert.deepEqual(read(said), want, said);
});
test('as a program: a question in, an answer out, sounds given up, the key only in the header', async t => {
  const seen = [], server = createServer(async (req, res) => { let b = ''; for await (const c of req) b += c; seen.push({ auth: req.headers.authorization, body: JSON.parse(b) }); res.end(JSON.stringify({ model: 'stub', choices: [{ message: { content: 'Hm. {"answer": "XY"}' } }], usage: { total_tokens: 5 } })); }); server.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => server.close());
  const child = spawn(process.execPath, [fileURLToPath(new URL('../models/chat.mjs', import.meta.url))], { env: { ...process.env, MODEL_URL: `http://127.0.0.1:${server.address().port}/v1`, MODEL_NAME: 'stub', MODEL_KEY: 'k-1' } }); let out = ''; child.stdout.on('data', d => { out += d; });
  for (const [i, id] of ['read-letters', 'hear-count'].entries()) { const { m, ...r } = row(id, { id: i }); child.stdin.write(`${JSON.stringify(r)}\n`); } child.stdin.end(); await once(child, 'exit');
  assert.deepEqual(out.trim().split('\n').map(l => JSON.parse(l)).sort((a, b) => a.id - b.id), [{ id: 0, answer: 'XY' }, { id: 1, answer: null }]); assert.equal(seen.length, 1); assert.equal(seen[0].auth, 'Bearer k-1'); assert.ok(!JSON.stringify(seen[0].body).includes('k-1')); assert.equal(seen[0].body.messages[0].content.filter(c => c.type === 'image_url').length, 2);
});
test('every picture on the page is sent with its place, and films frame by frame', () => {
  for (const f of FAMILIES.values()) { const { m, ...r } = row(f.id), roles = called(m.view), pictures = Object.entries(m.assets).filter(([, b]) => b.subarray(0, 4).toString('latin1') !== 'RIFF').map(([n]) => n); assert.deepEqual([...roles.keys()].sort(), pictures.sort(), f.id); }
  const { m, ...r } = row('watch-letters'), film = m.view.picture, one = frames(r.assets[film.src], film); assert.equal(one.length, film.frames); assert.notEqual(one[0], one[1]);
  const head = Buffer.from(one[0], 'base64'); assert.deepEqual([head.readUInt32BE(16), head.readUInt32BE(20)], [2 * film.w, 2 * film.h]);
  const content = question(r).messages[0].content; assert.equal(content.filter(c => c.type === 'image_url').length, film.frames + 1); assert.ok(content.some(c => c.text?.includes(`a film of ${film.frames} pictures`))); assert.throws(() => frames(r.assets[film.src], { ...film, h: 7 }), /Not a sheet/);
  const { m: logic, ...asked } = row('text-logic'); assert.ok(question(asked).messages[0].content[0].text.includes(`Cell 0: ${logic.view.tiles[0].say}`));
});
test('what a model means is taken as that, and nothing else is made of it', () => {
  // Every right answer, said the way the question asks for it, is right again after the way back: rounding to a thousandth must not cost a point.
  const say = (m, a) => { const { w, h } = m.view.picture ?? m.view.back ?? { w: 1, h: 1 }, to = ([x, y]) => [Math.round(x / w * 1000), Math.round(y / h * 1000)]; return ['point', 'drag', 'trace'].includes(m.mode) ? a.map(to) : m.mode === 'react' ? a.map(([ms, ...p]) => [ms, ...to(p)]) : m.mode === 'slide' ? (m.view.back ? to(onTrack(m.view.track, a)) : m.view.turning ? Math.round(a * 360 * m.view.turning.turns) : Math.floor(a * m.view.frames.frames)) : a; };
  for (const id of ASKS) for (const level of [1, 5]) { const m = compose(id, { seed: 5, level }), f = FAMILIES.get(id), got = meant(m.mode, m.view, say(m, f.solve(m.truth, m.view))); assert.equal(f.judge(got, m.truth, { took: 5000, trace: [], now: Date.UTC(2026, 11, 1), session: 's', id: 'i' }).right, true, `${id} ${level}`); }
  const v = { picture: { w: 320, h: 200 } }; assert.deepEqual(meant('point', v, [500, 500]), [[160, 100]]); assert.deepEqual(meant('pick', {}, 0), [0]); assert.deepEqual(meant('pick', {}, ['1', 2]), [1, 2]); assert.equal(meant('type', {}, 12), '12'); assert.equal(meant('hold', {}, '1500'), 1500); assert.equal(meant('pick', {}, null), null);
  assert.equal(meant('pick', {}, 'the first'), 'the first'); assert.deepEqual(meant('point', v, [[1, 2, 3]]), [[1, 2, 3]]); assert.deepEqual(meant('react', v, [300, 500, 500]), [[300, 160, 100]]); assert.deepEqual(meant('swap', {}, [[0, 1], [3, 2]]), [0, 1, 3, 2]); assert.equal(meant('slide', { turning: { turns: 2 } }, '180'), .25); assert.equal(meant('slide', { frames: { frames: 4 } }, [1]), .375);
});
test('what a model said is found where the service puts it: a tool that was called, or a thought that came to its end', async t => {
  let n = 0; const thought = finish_reason => ({ message: { content: '', reasoning_content: 'So: {"answer": "K7"}' }, finish_reason });
  const server = createServer(async (req, res) => { for await (const c of req) void c; res.end(JSON.stringify({ choices: [n++ ? thought(n === 2 ? 'stop' : 'length') : { message: { content: null, tool_calls: [{ type: 'function', function: { name: 'computer_use', arguments: '{"action":"left_click","coordinate":[500,411]}' } }] }, finish_reason: 'tool_calls' }] })); }); server.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => server.close());
  const ask = async () => (await complete({ url: `http://127.0.0.1:${server.address().port}`, model: 'stub', options: {}, messages: [] })).said;
  assert.equal(await ask(), '<tool_call>{"name":"computer_use","arguments":{"action":"left_click","coordinate":[500,411]}}</tool_call>'); assert.equal(read(await ask()), 'K7', 'it never said where its thinking ends'); assert.equal(await ask(), '', 'cut off in the middle of a thought');
});
test('a service that fails is reported for that question only, and the next one is asked all the same', async t => {
  let n = 0; const server = createServer(async (req, res) => { for await (const c of req) void c; if (n++) return res.end(JSON.stringify({ choices: [{ message: { content: '{"answer": "OK"}' } }] })); res.writeHead(500); res.end('no'); }); server.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => server.close());
  Object.assign(process.env, { MODEL_URL: `http://127.0.0.1:${server.address().port}`, MODEL_NAME: 'stub' }); const p = program(`"${process.execPath}" "${fileURLToPath(new URL('../models/chat.mjs', import.meta.url))}"`), { m, id, ...r } = row('read-letters');
  await assert.rejects(p.ask(r), /answered 500/); assert.equal(await p.ask(r), 'OK'); p.close();
});
