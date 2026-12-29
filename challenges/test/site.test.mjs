// The site as a visitor and as somebody with a script meets it, over HTTP and without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { FAMILIES } from '../src/families.mjs';
import { challengeSite } from '../server.mjs';

const moves = [...Array.from({ length: 20 }, (_, i) => [i * 15, 'm', 10 + i * i, 20 + 5 * Math.sin(i), true]), [320, 'd', 371, 20, true], [400, 'u', 371, 20, true]];
async function open(options = {}) {
  let now = Date.UTC(2026, 11, 20); const log = [], site = challengeSite({ clock: () => now, log: r => log.push(r), ...options }), origin = await site.listen(0);
  const visitor = () => { let cookie = ''; const call = async (path, body) => { const got = await fetch(origin + path, { method: body ? 'POST' : 'GET', headers: cookie ? { cookie } : {}, ...(body ? { body: JSON.stringify(body) } : {}) }); cookie = got.headers.get('set-cookie')?.split(';')[0] ?? cookie; const type = got.headers.get('content-type') ?? ''; return { status: got.status, type, data: type.includes('json') ? await got.json() : Buffer.from(await got.arrayBuffer()) }; }; return call; };
  const answer = async (call, asked, more = {}) => { const { made } = site.gate.get(asked.id), f = FAMILIES.get(made.family); await call('/shown', { id: asked.id }); now += 4000; return (await call('/answer', { id: asked.id, answer: f.solve(made.truth, made.view), trace: moves, ...more })).data; };
  return { site, origin, log, visitor, answer, wait: ms => { now += ms; } };
}

test('from the form to a receipt, once', async () => {
  const s = await open(), ann = s.visitor(); await ann('/form?family=read-letters&seed=4'); const asked = (await ann('/ask', {})).data;
  assert.equal((await ann('/send', { text: 'too early' })).status, 403); const got = await s.answer(ann, asked); assert.equal(got.open, true);
  assert.deepEqual((await ann('/send', { token: got.token, text: 'hello' })).data, { ok: true, receipt: 1 }); assert.equal((await ann('/send', { token: got.token, text: 'again' })).status, 403); assert.equal(s.site.orders.length, 1); await s.site.close();
});
test('the page is told if the gate is open, not why it is closed; the log knows', async () => {
  const s = await open(), ann = s.visitor(); await ann('/form?family=read-letters&seed=4'); const got = await s.answer(ann, (await ann('/ask', {})).data, { trace: [] });
  assert.deepEqual(Object.keys(got).sort(), ['next', 'open', 'token']); assert.equal(got.open, false); assert.equal(s.log.at(-1).closedBy, 'motion'); assert.equal(s.log.at(-1).right, true); await s.site.close();
});
test('somebody else can neither answer nor send for a visitor', async () => {
  const s = await open(), ann = s.visitor(), bob = s.visitor(); await ann('/form?family=read-letters'); await bob('/form?family=read-letters'); const asked = (await ann('/ask', {})).data;
  assert.equal((await s.answer(bob, asked)).open, false); assert.equal(s.log.at(-1).closedBy, 'owner'); const got = await s.answer(ann, asked); assert.equal((await bob('/send', { token: got.token })).status, 403); await s.site.close();
});
test('what a page is given holds no truth, and pictures are only pixels', async () => {
  const s = await open(), ann = s.visitor(); await ann('/form?family=pick-things&seed=2&level=2'); const asked = (await ann('/ask', {})).data; assert.ok(!JSON.stringify(asked).includes('chosen') && !('truth' in asked) && !('seed' in asked));
  const { type, data } = await ann(asked.view.tiles[0].src); assert.equal(type, 'image/png'); assert.equal(data.subarray(1, 4).toString(), 'PNG'); assert.deepEqual([...data.toString('latin1').matchAll(/IHDR|IDAT|IEND|tEXt|iTXt/g)].map(m => m[0]), ['IHDR', 'IDAT', 'IEND']);
  assert.equal((await ann('/a/unknown/tile0')).status, 404); await s.site.close();
});
test('whoever cannot see it can listen, and the look follows the calendar', async () => {
  const s = await open({ epochDays: 7 }), ann = s.visitor(); await ann('/form?family=slide-gap'); const seen = (await ann('/ask', {})).data; assert.equal(seen.epoch, 2); const heard = (await ann('/ask', { instead: seen.instead })).data; assert.ok(!FAMILIES.get(heard.family).senses.includes('sight'));
  s.wait(8 * 86_400_000); assert.equal((await ann('/ask', {})).data.epoch, 3); await s.site.close();
});
test('it answers on this computer only, and a flood is turned away', async () => {
  const s = await open(), { port } = new URL(s.origin), status = headers => new Promise(done => request({ port, host: '127.0.0.1', path: '/', headers }, r => { r.resume(); done(r.statusCode); }).end());
  assert.equal(await status({ host: 'range.example' }), 403); assert.equal(await status({ host: `localhost:${port}` }), 200);
  const got = await fetch(`${s.origin}/answer`, { method: 'POST', body: 'x'.repeat(5 << 20) }).then(r => r.status, () => 413); assert.equal(got, 413); await s.site.close();
});
