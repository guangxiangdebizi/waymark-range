// The gate itself: every layer fails on its own, is written down also when another failed first, and a token works once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FAMILIES } from '../src/families.mjs';
import { Gate, USUAL } from '../src/gate.mjs';
import { look } from '../src/behaviour.mjs';
import { Route, epochAt } from '../src/policy.mjs';

/** A hand that moves, presses and types as people do, as far as the rules can tell. It is a formula, and the learned layer says so. */
const hand = [...Array.from({ length: 24 }, (_, i) => [i * 13 + (i % 3) * 2, 'm', 40 + i * i * .5, 60 + 9 * Math.sin(i / 5), true]), [340, 'd', 320, 66, true], [421, 'u', 320, 66, true], [700, 'k', null, null, true], [782, 'K', null, null, true], [905, 'k', null, null, true], [1011, 'K', null, null, true], [1180, 'k', null, null, true], [1251, 'K', null, null, true], [1330, 'k', null, null, true], [1427, 'K', null, null, true]];
function start(settings = {}) {
  let now = 1_800_000_000_000; const log = [], gate = new Gate({ clock: () => now, log: r => log.push(r), ...settings });
  const ask = (more = {}) => { const row = gate.ask({ session: 'ann', family: 'read-letters', seed: 5, level: 1, ...more }); gate.shown(row.id); return row; };
  return { gate, log, ask, wait: ms => { now += ms; }, right: row => FAMILIES.get(row.made.family).solve(row.made.truth, row.made.view) };
}
const reply = (s, row, more = {}) => s.gate.answer({ id: row.id, session: 'ann', answer: s.right(row), trace: hand, ...more });

test('a right answer in its time by the visitor who was asked opens the gate, and the token sends the form once', () => {
  const s = start(), row = s.ask(); s.wait(4000); const got = reply(s, row);
  assert.deepEqual([got.open, got.closedBy, got.right], [true, null, true]); assert.ok(USUAL.every(l => got.layers[l] === true), JSON.stringify(got.layers));
  assert.deepEqual(s.gate.redeem({ token: got.token, session: 'ann' }).ok, true);
  assert.equal(s.gate.redeem({ token: got.token, session: 'ann' }).closedBy, 'unspent');
});

const CASES = {
  known: s => [s.ask(), { id: 'somebody-elses' }], owner: s => [s.ask(), { session: 'bob' }], fresh: s => { const row = s.ask(); s.wait(500_000); return [row, {}]; },
  form: s => [s.ask(), { answer: 12 }], right: s => [s.ask(), { answer: 'WRONG' }], pace: s => [s.ask(), { quick: true }], motion: s => [s.ask(), { trace: [] }],
};
for (const [layer, make] of Object.entries(CASES)) test(`closed by ${layer}, and says so`, () => {
  const s = start(), [row, { quick, ...more }] = make(s); if (!quick) s.wait(4000); const got = reply(s, row, more);
  assert.deepEqual([got.open, got.closedBy, got.token], [false, layer, null]);
  if (['owner', 'fresh', 'pace', 'motion'].includes(layer)) assert.equal(got.right, true, 'the answer was right all the same');
  assert.equal(s.log.at(-1).closedBy, layer);
});
test('closed by once: after it was passed, and after the last try', () => {
  const s = start(), row = s.ask(); s.wait(4000); assert.ok(reply(s, row).open); assert.equal(reply(s, row).closedBy, 'once');
  const other = s.ask({ seed: 6 }); s.wait(4000); for (let i = 0; i < 3; i++) assert.equal(reply(s, other, { answer: 'WRONG' }).closedBy, 'right'); assert.equal(reply(s, other).closedBy, 'once');
});
test('a layer that is not needed is recorded and does not close', () => { const s = start({ needs: ['known', 'form', 'right'] }), row = s.ask(); const got = reply(s, row, { session: 'bob', trace: [] }); assert.equal(got.open, true); assert.deepEqual([got.layers.owner, got.layers.pace, got.layers.motion], [false, false, false]); });
test('a token is good for one session, one action and a while, and cannot be made or changed', () => {
  const s = start(), token = action => { const row = s.ask({ action }); s.wait(4000); return reply(s, row).token; };
  assert.equal(s.gate.redeem({ token: token('send'), session: 'bob' }).closedBy, 'same session'); assert.equal(s.gate.redeem({ token: token('send'), session: 'ann', action: 'pay' }).closedBy, 'same action');
  const late = token('send'); s.wait(200_000); assert.equal(s.gate.redeem({ token: late, session: 'ann' }).closedBy, 'in time');
  const [body, mark] = token('send').split('.'), forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url')), a: 'pay' })).toString('base64url');
  for (const bad of [`${forged}.${mark}`, body, `${body}.`, '', null, 'a.b.c', new Gate().constructor.name]) assert.equal(s.gate.redeem({ token: bad, session: 'ann', action: 'pay' }).closedBy, 'signed');
  // Tried once with a wrong session, it is spent for the right one as well.
  const stolen = token('send'); s.gate.redeem({ token: stolen, session: 'bob' }); assert.equal(s.gate.redeem({ token: stolen, session: 'ann' }).closedBy, 'unspent');
});
test('nothing in the log or the answer to the page gives the truth away', () => { const s = start(), row = s.ask(); s.wait(4000); reply(s, row, { answer: 'WRONG' }); assert.ok(!JSON.stringify(s.log).includes(s.right(row))); });

test('each rule about movement finds its case and leaves a hand alone', () => {
  assert.deepEqual(look(hand, { pointer: 'mouse' }), { score: 0, found: [] });
  const drag = (n, ms, f = i => i) => [[0, 'm', 0, 0, true], [30, 'd', 0, 0, true], ...Array.from({ length: n }, (_, i) => [30 + ms * (i + 1) / n, 'm', 200 * f((i + 1) / n), 0, true]), [31 + ms, 'u', 200, 0, true]], finds = (t, name, about = {}) => assert.ok(look(t, { pointer: 'mouse', ...about }).found.includes(name), name);
  finds(drag(20, 60), 'drag_at_once'); finds(drag(3, 600), 'drag_without_points'); finds(drag(20, 600), 'drag_on_a_ruler'); finds(drag(20, 600), 'drag_at_one_speed'); finds([[5, 'd', 9, 9, true], [60, 'u', 9, 9, true]], 'press_without_approach'); finds(hand.map(e => [...e.slice(0, 4), false]), 'made_by_script'); finds([], 'nothing_happened');
  const keys = (gap, hold) => Array.from({ length: 6 }, (_, i) => [[i * gap, 'k', null, null, true], [i * gap + hold, 'K', null, null, true]]).flat(); finds(keys(100, 60), 'keys_by_the_clock'); finds(keys(100, 1), 'keys_not_held');
  const click = (t, x, y, n, from) => [...Array.from({ length: n }, (_, i) => [t + i * 16, 'm', from[0] + (x - from[0]) * (i + 1) / n, from[1] + (y - from[1]) * (i + 1) / n, true]), [t + n * 16 + 40, 'd', x, y, true], [t + n * 16 + 110, 'u', x, y, true]], tour = n => [[0, 0], [200, 50], [40, 220], [300, 300]].slice(1).flatMap(([x, y], i, all) => click(1000 * i, x, y, n[i], i ? all[i - 1] : [0, 0]));
  finds(tour([1, 1, 1]), 'leaps_to_the_target'); finds(tour([1, 1, 1]), 'there_from_the_start'); assert.deepEqual(look(tour([20, 20, 20]), { pointer: 'mouse' }).found, []);
  assert.ok(!look([...tour([20, 20, 20]), ...click(9000, 100, 90, 14, [300, 300]), ...click(9900, 300, 90, 1, [100, 90])], { pointer: 'mouse' }).found.length, 'one leap among many'); assert.ok(look(tour([1, 1, 1]), { pointer: 'touch' }).found.length === 0);
  assert.ok(look(click(0, 200, 50, 1, [0, 0]), { pointer: 'mouse' }).score < .7, 'a pointer that rested there is not enough to close');
  assert.ok(!look([[5, 'd', 9, 9, true], [60, 'u', 9, 9, true]], { pointer: 'touch' }).found.length, 'a finger does not approach');
});

test('a plan is a value: the same seed gives the same way, and each plan does what it says', () => {
  const walk = (o, results) => { const r = new Route(o), way = []; for (const open of results) { way.push({ ...r.next() }); r.done(open); } return way; }, families = ['read-letters', 'pick-things', 'slide-gap'];
  assert.deepEqual(walk({ plan: 'adaptive', seed: 3, families, level: 2 }, [true, true, true, false]), walk({ plan: 'adaptive', seed: 3, families, level: 2 }, [true, true, true, false]));
  assert.deepEqual(walk({ plan: 'fixed', family: 'slide-gap', level: 4 }, [true, false, true]).map(w => [w.family, w.level]), Array(3).fill(['slide-gap', 4]));
  assert.deepEqual(walk({ plan: 'rising', families }, [false, false, false]).map(w => w.family).slice(0, 2), ['work-hash', 'check-box']);
  const a = walk({ plan: 'adaptive', seed: 9, families, level: 2 }, [true, true, true, false, false, true]); assert.deepEqual(a.map(w => w.level), [2, 2, 3, 4, 3, 2]); for (let i = 1; i < a.length; i++) assert.notEqual(a[i].family, a[i - 1].family);
  assert.deepEqual([epochAt(Date.UTC(2026, 11, 1), 7), epochAt(Date.UTC(2026, 11, 15), 7), epochAt(Date.UTC(2027, 0, 1), 0)], [0, 2, 0]);
});
