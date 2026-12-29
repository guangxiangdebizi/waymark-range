import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { FAMILIES, MODES, compose } from '../src/families.mjs';
import { HOW, called, frames, question, read } from '../models/chat.mjs';

const row = (id, more = {}) => { const m = compose(id, { seed: 3, level: 2 }); return { id: 1, family: id, mode: m.mode, level: 2, ask: 'Do it.', view: m.view, assets: Object.fromEntries(Object.entries(m.assets).map(([k, v]) => [k, v.toString('base64')])), screenshot: 'iVBORw0KGgo=', truth: undefined, ...more, m }; };
test('every mode has its way to say an answer, and no question holds the truth', () => {
  assert.deepEqual(Object.keys(HOW).sort(), [...MODES].sort());
  for (const f of FAMILIES.values()) { const { m, ...r } = row(f.id), text = question(r).messages[0].content.filter(c => c.type === 'text').map(c => c.text).join('\n'); assert.ok(text.includes('{"answer"')); if (typeof m.truth.text === 'string' && m.truth.text.length > 2) assert.ok(!text.includes(m.truth.text), f.id); }
});
test('the answer is found behind any amount of talk', () => {
  for (const [said, want] of [['{"answer": "AB12"}', 'AB12'], ['I see {three} cats.\n```json\n{"answer": [0, 4]}\n```', [0, 4]], ['{"note": 1} so {"answer": {"x": 1}} done', { x: 1 }], ['{"answer": null}', null], ['no idea', null], ['', null], ['{"answer": [[1,2],[3,4]]} {', [[1, 2], [3, 4]]]]) assert.deepEqual(read(said), want, said);
});
test('as a program: a question in, an answer out, sounds given up, the key only in the header', async t => {
  const seen = [], server = createServer(async (req, res) => { let b = ''; for await (const c of req) b += c; seen.push({ auth: req.headers.authorization, body: JSON.parse(b) }); res.end(JSON.stringify({ model: 'stub', choices: [{ message: { content: 'Hm. {"answer": "XY"}' } }], usage: { total_tokens: 5 } })); }); server.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => server.close());
  const child = spawn(process.execPath, [fileURLToPath(new URL('../models/chat.mjs', import.meta.url))], { env: { ...process.env, MODEL_URL: `http://127.0.0.1:${server.address().port}/v1`, MODEL_NAME: 'stub', MODEL_KEY: 'k-1' } }); let out = ''; child.stdout.on('data', d => { out += d; });
  for (const [i, id] of ['read-letters', 'hear-count'].entries()) { const { m, ...r } = row(id, { id: i }); child.stdin.write(`${JSON.stringify(r)}\n`); } child.stdin.end(); await once(child, 'exit');
  assert.deepEqual(out.trim().split('\n').map(l => JSON.parse(l)), [{ id: 0, answer: 'XY' }, { id: 1, answer: null }]); assert.equal(seen.length, 1); assert.equal(seen[0].auth, 'Bearer k-1'); assert.ok(!JSON.stringify(seen[0].body).includes('k-1')); assert.equal(seen[0].body.messages[0].content.filter(c => c.type === 'image_url').length, 2);
});
test('every picture on the page is sent with its place, and films frame by frame', () => {
  for (const f of FAMILIES.values()) { const { m, ...r } = row(f.id), roles = called(m.view), pictures = Object.entries(m.assets).filter(([, b]) => b.subarray(0, 4).toString('latin1') !== 'RIFF').map(([n]) => n); assert.deepEqual([...roles.keys()].sort(), pictures.sort(), f.id); }
  const { m, ...r } = row('watch-letters'), film = m.view.picture, one = frames(r.assets[film.src], film); assert.equal(one.length, film.frames); assert.notEqual(one[0], one[1]);
  const head = Buffer.from(one[0], 'base64'); assert.deepEqual([head.readUInt32BE(16), head.readUInt32BE(20)], [film.w, film.h]);
  const content = question(r).messages[0].content; assert.equal(content.filter(c => c.type === 'image_url').length, film.frames + 1); assert.ok(content.some(c => c.text?.includes(`a film of ${film.frames} pictures`))); assert.throws(() => frames(r.assets[film.src], { ...film, h: 7 }), /Not a sheet/);
  const { m: logic, ...asked } = row('text-logic'); assert.ok(question(asked).messages[0].content[0].text.includes(`Cell 0: ${logic.view.tiles[0].say}`));
});
