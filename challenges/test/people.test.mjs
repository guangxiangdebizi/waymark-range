import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CONSENT, People, summary } from '../src/people.mjs';
import { FAMILIES } from '../src/families.mjs';
import { challengeSite } from '../server.mjs';

const place = t => { const dir = mkdtempSync(join(tmpdir(), 'range-people-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; };
const yes = { consent: CONSENT };

test('nobody takes part without agreeing, and movements are kept only for who agreed to that', t => {
  const p = new People(place(t), { each: 3 }); assert.throws(() => p.join({}), /Consent/);
  const a = p.join(yes), b = p.join({ ...yes, traces: true }); for (const { who } of [a, b]) p.trial(who, 0, { outcome: 'answered', right: true, took: 10, trace: [[1, 'm', 1, 1, true]] });
  const rows = p.all().trials; assert.equal(rows.find(r => r.who === a.who).trace, undefined); assert.equal(rows.find(r => r.who === b.who).trace.length, 1);
});
test('the plan fills all cells evenly, and no kind comes twice for one person', t => {
  const families = [...FAMILIES.keys()].slice(0, 6), p = new People(place(t), { each: 5, families }), count = new Map();
  for (let i = 0; i < 36; i++) { const { plan } = p.join(yes); assert.equal(new Set(plan.map(x => x.family)).size, plan.length); for (const x of plan) { const k = `${x.family}/${x.level}`; count.set(k, (count.get(k) ?? 0) + 1); } }
  assert.equal(count.size, families.length * 5); const n = [...count.values()]; assert.ok(Math.max(...n) - Math.min(...n) <= 2, `${Math.min(...n)} to ${Math.max(...n)}`);
});
test('one answer for each challenge, effort afterwards, and skips stay in the denominator', t => {
  const p = new People(place(t), { each: 3 }), { who } = p.join(yes); p.trial(who, 0, { outcome: 'answered', right: true, took: 4000 }); assert.throws(() => p.trial(who, 0, { outcome: 'skipped' }), /open/); assert.throws(() => p.effort(who, 1, 3), /over/); assert.throws(() => p.effort(who, 0, 9), /1 to 5/);
  p.effort(who, 0, 2); p.trial(who, 1, { outcome: 'skipped' }); const s = summary(p.all()), shown = s.cells.filter(c => c.shown); assert.deepEqual([s.people, s.finished, shown.length, shown.reduce((n, c) => n + c.right, 0), shown.reduce((n, c) => n + c.skipped, 0)], [1, 0, 2, 1, 1]); assert.equal(shown.find(c => c.right).effort, 2);
});
test('withdrawing takes everything of one person out of the file and nothing of another', t => {
  const dir = place(t), p = new People(dir, { each: 2 }), a = p.join(yes), b = p.join(yes); p.trial(a.who, 0, { outcome: 'skipped' }); p.trial(b.who, 0, { outcome: 'skipped' }); assert.equal(p.withdraw(a.who), true); assert.equal(p.withdraw(a.who), false);
  const text = readFileSync(join(dir, 'people.jsonl'), 'utf8'); assert.ok(!text.includes(a.who) && text.includes(b.who)); assert.equal(p.all().withdrawn, 1); assert.equal(p.person(a.who), null);
});
test('over HTTP: agree, answer, say how it was, and the page is not told if it was right', async t => {
  let now = Date.UTC(2026, 11, 20); const site = challengeSite({ clock: () => now, study: { folder: place(t), each: 2, families: ['read-letters', 'pick-things'] } }), origin = await site.listen(0); t.after(() => site.close()); let cookie = '';
  const call = async (path, body) => { const got = await fetch(origin + path, { method: 'POST', headers: cookie ? { cookie } : {}, body: JSON.stringify(body) }); cookie = got.headers.get('set-cookie')?.split(';')[0] ?? cookie; return { status: got.status, data: await got.json() }; };
  assert.equal((await call('/study/join', { consent: 'no' })).status, 400); cookie = (await fetch(`${origin}/study`)).headers.get('set-cookie').split(';')[0];
  const { who } = (await call('/study/join', { consent: CONSENT })).data; for (let i = 0; i < 2; i++) { assert.equal((await call('/study/next', { who })).data.i, i); const q = (await call('/ask', { study: who })).data; assert.ok(q.id && !('seed' in q) && !('truth' in q)); await call('/shown', { id: q.id }); now += 5000; const got = await call('/answer', { id: q.id, answer: 'WRONG', trace: [] }); assert.deepEqual(got.data, { open: true, token: null, next: null }); assert.equal((await call('/study/effort', { who, i, effort: 3 })).status, 200); }
  assert.equal((await call('/study/next', { who })).data.done, true); assert.equal((await call('/ask', { study: who })).status, 409); assert.equal((await call('/study/next', { who: 'nobody' })).status, 404);
});
