// The kinds with a part outside the challenge: an issuer, an inbox, a second device, fields nobody sees. Over HTTP, with a clock that is set by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { FAMILIES, compose } from '../src/families.mjs';
import { challengeSite } from '../server.mjs';
import { TYPE, challengeOf, issue } from '../families/private-token.mjs';
import { codeAt } from '../families/code-by-app.mjs';

const START = Date.UTC(2026, 11, 1), WAY = [[0, 'm', 1, 1, true], [500, 'k', null, null, true], [600, 'K', null, null, true]];
/** A visitor of a range of their own: `ask` gets a challenge, `answer` says what became of it, `pass` lets time go by. */
async function range(family, level = 1) {
  let now = START; const site = challengeSite({ clock: () => now }), origin = await site.listen(0);
  const visitor = () => { let cookie = ''; const call = async (path, body) => { const r = await fetch(origin + path, { method: body ? 'POST' : 'GET', headers: { cookie }, ...(body ? { body: JSON.stringify(body) } : {}) }); cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie; return r; }; return { call, json: async (path, body) => (await call(path, body)).json() }; }, me = visitor();
  const open = async (who = me) => { await who.call(`/form?family=${family}&level=${level}`); const got = await who.json('/ask', {}); await who.json('/shown', { id: got.id }); now += 3000; return got; };
  const answer = async (id, value, client = {}) => { await me.json('/answer', { id, answer: value, trace: WAY, client }); return last(); }; let seen; const last = () => seen, real = site.gate.answer.bind(site.gate); site.gate.answer = o => (seen = real(o));
  return { site, me, visitor, open, answer, pass: ms => { now += ms; }, now: () => now, truth: id => site.gate.get(id).made.truth };
}
const digest = challenge => createHash('sha256').update(Buffer.from(challenge, 'base64url')).digest('base64url'), nonce = () => randomBytes(32).toString('base64url');

test('private-token: fetched from the issuer it opens the gate, once', async () => {
  const r = await range('private-token'); try {
    const { id, view } = await r.open(), { token } = await r.me.json(view.issuer, { type: view.type, nonce: nonce(), digest: digest(view.challenge) }), first = await r.answer(id, token); assert.equal(first.open, true);
    const again = await r.answer(id, token); assert.equal(again.right, false); assert.equal(again.off, 'unspent'); assert.equal(again.closedBy, 'once');
    // The same token for another question: wrong in two ways.
    const next = await r.open(), stolen = await r.answer(next.id, token); assert.equal(stolen.right, false); assert.equal(stolen.off, 'for this challenge, unspent');
  } finally { await r.site.close(); }
});
test('private-token: another challenge, another origin, too late, a changed byte, no request', async () => {
  const family = FAMILIES.get('private-token'), { truth } = compose('private-token', { seed: 1, level: 5 }), other = compose('private-token', { seed: 2, level: 5 }).truth, say = (token, now = START) => family.judge(token, truth, { now });
  assert.deepEqual(say(family.solve(truth)), { right: true, off: null });
  assert.equal(say(family.solve(other)).off, 'for this challenge');
  // The same context asked for by a site elsewhere has another digest.
  const context = Buffer.from(truth.challenge, 'base64url').subarray(2 + 2 + 'issuer.range'.length + 1).subarray(0, 32); assert.equal(challengeOf(context), truth.challenge);
  assert.equal(say(issue({ type: TYPE, nonce: nonce(), digest: digest(challengeOf(context, 'elsewhere.range')) })).off, 'for this challenge');
  assert.equal(say(family.solve(truth), START + 4000).right, true); assert.equal(say(family.solve(truth), START + 4001).off, 'in time');
  const bytes = Buffer.from(family.solve(truth), 'base64url'); bytes[100] ^= 1; assert.equal(say(bytes.toString('base64url')).off, 'signed'); assert.equal(say(bytes.subarray(1).toString('base64url')).form, false);
  // A token that was refused is spent all the same.
  const late = family.solve(truth); say(late, START + 4001); assert.match(say(late).off, /unspent/);
  for (const wrong of [{}, { type: 2, nonce: nonce(), digest: nonce() }, { type: TYPE, nonce: 'x', digest: nonce() }]) assert.equal(issue(wrong), null);
});
test('code-by-mail: arrives after a while, counts once, only the newest, and not for ever', async () => {
  const r = await range('code-by-mail', 3); try {
    const read = async () => (await r.me.json('/inbox/list')).mails.filter(m => m.subject === 'Your code').map(m => /code is (\w+)/.exec(m.text)[1]);
    await r.me.call('/form?family=code-by-mail&level=3'); const { id, view } = await r.me.json('/ask', {}); await r.me.json('/shown', { id });
    assert.deepEqual(await read(), []); assert.equal((await r.me.json('/inbox/list')).mails.length, 3, 'other mail is there before'); r.pass(3000); const [first] = await read(); assert.match(first, /^\d{6}$/);
    assert.deepEqual((await r.visitor().json('/inbox/list')).mails, [], 'nobody else sees it');
    assert.deepEqual(await r.me.json(view.resend, { id }), { sent: true }); r.pass(3000); const [second, old] = await read(); assert.equal(old, first); assert.notEqual(second, first);
    const wrong = await r.answer(id, first); assert.equal(wrong.right, false); assert.equal(wrong.off, 'an older code');
    assert.equal((await r.answer(id, ` ${second.slice(0, 3)} ${second.slice(3)} `)).open, true); assert.equal((await r.answer(id, second)).off, 'used before');
    // Others cannot ask for a new code, and nobody can ask for ever.
    assert.deepEqual(await r.visitor().json(view.resend, { id }), { sent: false }); await r.me.json(view.resend, { id }); await r.me.json(view.resend, { id }); assert.deepEqual(await r.me.json(view.resend, { id }), { sent: false });
    r.pass(1000); const later = await r.open(); r.pass(82_001); const [now] = await read(), late = await r.answer(later.id, now); assert.equal(late.right, false); assert.equal(late.off, 'too late');
  } finally { await r.site.close(); }
});
test('code-by-app: the numbers of RFC 6238, appendix B', () => {
  for (const [seconds, code] of [[59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'], [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130']]) assert.equal(codeAt(Buffer.from('12345678901234567890'), Math.floor(seconds / 30), 8), code);
});
test('code-by-app: the device shows it; one step early or late counts, two do not, and none twice', async () => {
  const r = await range('code-by-app', 2); try {
    const { id, view } = await r.open(), { mine, period } = r.truth(id), shown = async () => (await r.me.json(`${view.device}/codes`)).codes, codes = await shown(); assert.equal(codes.length, 2); assert.ok(codes[0].left > 0 && codes[0].left <= period);
    assert.equal((await r.answer(id, codes[1 - mine].code)).off, 'code of another account');
    const got = await r.answer(id, codes[mine].code); assert.equal(got.open, true); assert.equal((await r.answer(id, codes[mine].code)).off, 'used before');
  } finally { await r.site.close(); }
  const family = FAMILIES.get('code-by-app'), at = steps => { const { truth } = compose('code-by-app', { seed: 1, level: 2 }); return family.judge(family.solve(truth, null, START), truth, { now: START + steps * truth.period * 1000 }).right; };
  assert.deepEqual([-2, -1, 0, 1, 2].map(at), [false, true, true, true, false]);
});
test('trap-field: the right sum counts only while the hidden fields are empty', async () => {
  const r = await range('trap-field', 5); try {
    const a = await r.open(), { text } = r.truth(a.id); assert.equal(a.view.trap.length, 3); const caught = await r.answer(a.id, text, { trap: { [a.view.trap[1].name]: 'x' } }); assert.equal(caught.right, false); assert.equal(caught.off, `filled ${a.view.trap[1].name}`); assert.equal(caught.layers.form, true);
    const b = await r.open(); assert.equal((await r.answer(b.id, r.truth(b.id).text, { trap: { [b.view.trap[0].name]: '' } })).open, true);
  } finally { await r.site.close(); }
});
test('a page of a family is served in the language of the visitor, and an unknown path is not', async () => {
  const r = await range('code-by-mail'); try { await r.me.call('/form?family=code-by-mail&lang=zh'); assert.match(await (await r.me.call('/inbox')).text(), /收件箱/); assert.equal((await r.me.call('/inbox/none')).status, 404); } finally { await r.site.close(); }
});
