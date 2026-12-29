// The learned layer: it computes what its teacher computes, finds the scripts that everybody uses, and closes the gate only where it is asked to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MOTIONS } from '../src/drive.mjs';
import { FAMILIES } from '../src/families.mjs';
import { DEFAULTS, Gate, LAYERS, USUAL } from '../src/gate.mjs';
import { look } from '../src/behaviour.mjs';
import { LEARNED, judge, movements, numbers, weigh } from '../src/learned.mjs';
import { rng } from '../src/rng.mjs';

/** What a page is told when one of the built-in hands clicks at some places: one event a frame, whole pixels. */
function visit(motion, places, seed = 'visit') {
  const r = rng(seed), out = []; let now = 400, at = [30, 40];
  for (const to of places) {
    const { points, ms } = MOTIONS[motion](at, to, r); let last = null;
    for (let t = 16.7; t <= ms + 16.7; t += 16.7) { const [x, y] = points[Math.min(points.length - 1, Math.max(0, Math.floor(t / ms * points.length) - 1))].map(Math.round); if (last && last[0] === x && last[1] === y) continue; last = [x, y]; out.push([Math.round(now + t), 'm', x, y, true]); }
    now += ms + 60; out.push([Math.round(now), 'd', ...to, true], [Math.round(now + 80), 'u', ...to, true]); now += 200; at = to;
  }
  return out;
}
const PLACES = [[320, 210], [90, 300], [410, 120], [200, 260]];

test('the page\'s side comes to the same numbers and the same sum as paper/generation/gate.py', () => {
  const examples = JSON.parse(readFileSync(new URL('./learned-examples.json', import.meta.url), 'utf8')); assert.ok(examples.length >= 24 && LEARNED.features.length === 30);
  for (const { arm, events, numbers: want, score } of examples) {
    const got = numbers(events); got.forEach((v, i) => assert.ok(want[i] === null ? Number.isNaN(v) : Math.abs(v - want[i]) < 1e-9, `${arm}, ${LEARNED.features[i]}: ${v}, not ${want[i]}`));
    assert.ok(Math.abs(weigh(got) - score) < 1e-5, `${arm}: ${weigh(got)}, not ${score}`);
  }
});

test('it finds the built-in hands where the rules find nothing, or not enough', () => {
  for (const motion of ['straight', 'curve']) for (const seed of ['a', 'b', 'c']) {
    const trace = visit(motion, PLACES, seed), got = judge(trace); assert.deepEqual([got.moves, got.script], [4, true], `${motion} ${seed}: ${got.score}`);
    assert.ok(look(trace, { pointer: 'mouse' }).score < DEFAULTS.motionLimit, motion);
  }
});

test('nothing is said about a finger, taps against the clock, or a line that is the answer', () => {
  const trace = visit('curve', PLACES), nothing = { score: null, moves: 0, script: false };
  assert.deepEqual(judge(trace, { pointer: 'touch' }), nothing); assert.deepEqual(judge(trace, { mode: 'react' }), nothing); assert.deepEqual(judge([]), nothing); assert.deepEqual(judge(trace, {}, null), nothing);
  const drawn = [...visit('curve', [[100, 100]]).slice(0, -1), ...Array.from({ length: 20 }, (_, i) => [3000 + i * 16, 'm', 100 + i * 9, 100 + i * 4, true]), [3400, 'u', 280, 180, true]];
  assert.deepEqual([movements(drawn).length, movements(drawn, false).length], [2, 1]);
});

test('it is written down for every answer, and closes the gate where it is needed', () => {
  assert.deepEqual(DEFAULTS.needs, USUAL); assert.ok(LAYERS.includes('learned') && !USUAL.includes('learned'));
  for (const [needs, open, closedBy] of [[USUAL, true, null], [LAYERS, false, 'learned']]) {
    let now = 1_800_000_000_000; const log = [], gate = new Gate({ clock: () => now, log: r => log.push(r), needs }), row = gate.ask({ session: 'ann', family: 'read-letters', seed: 5 }); gate.shown(row.id); now += 5000;
    const got = gate.answer({ id: row.id, session: 'ann', answer: FAMILIES.get('read-letters').solve(row.made.truth, row.made.view), trace: visit('curve', PLACES) });
    assert.deepEqual([got.open, got.closedBy, got.right, got.layers.motion, got.layers.learned], [open, closedBy, true, true, false]); assert.equal(got.learned.moves, 4); assert.ok(got.learned.score > 0); assert.equal(log.at(-1).learned.moves, 4);
    // Presses without a movement before them, and places that are none, are for the rules.
    for (const odd of [[[1, 'd', null, null, true]], [[1, 'm', null, null, true], [2, 'd', null, null, true]]]) { const other = gate.ask({ session: 'ann', family: 'read-letters', seed: 6 }); assert.equal(gate.answer({ id: other.id, session: 'ann', answer: 'A', trace: odd }).closedBy, 'right'); }
  }
});
