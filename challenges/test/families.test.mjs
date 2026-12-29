// Every family against the contract in DESIGN.md. A new file in families/ is held to it without a line here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FAMILIES, GROUPS, LEVELS, MODES, SKILLS, compose } from '../src/families.mjs';
import { HOW, called } from '../models/chat.mjs';
import { rng } from '../src/rng.mjs';
import { words } from '../src/words.mjs';

const only = process.env.FAMILY ? process.env.FAMILY.split(',') : null, list = [...FAMILIES.values()].filter(f => !only || only.includes(f.id));
const bytes = made => JSON.stringify([made.ask, made.view, made.truth]) + Object.entries(made.assets).map(([k, v]) => k + v.toString('base64')).join('|');
/** Everything a page is given besides the pixels. */
const told = made => JSON.stringify([made.view, Object.keys(made.assets), made.ask]);

for (const family of list) test(family.id, async t => {
  await t.test('says what it is', () => {
    assert.match(family.id, /^[a-z]+(-[a-z0-9]+)+$/); assert.ok(GROUPS.includes(family.group)); assert.ok(MODES.includes(family.mode)); assert.equal(family.levels.length, LEVELS);
    assert.ok(family.skills.length && family.skills.every(s => SKILLS.includes(s)), 'skills'); assert.ok(family.senses.every(s => ['sight', 'hearing'].includes(s)), 'senses');
    if (family.senses.length === 1) { const other = FAMILIES.get(family.instead); assert.ok(other, 'instead'); assert.ok(!other.senses.includes(family.senses[0]), 'instead needs another sense'); }
    assert.ok(Object.keys(family.like ?? {}).length, 'like'); for (const lang of ['en', 'zh']) assert.ok(words(lang).family(family.id));
  });
  await t.test('gives the same bytes for the same numbers, another challenge for another seed', () => {
    for (const level of [1, LEVELS]) { const a = compose(family.id, { seed: 7, level, epoch: 3 }); assert.equal(bytes(a), bytes(compose(family.id, { seed: 7, level, epoch: 3 }))); }
    if (family.mode !== 'check') assert.notEqual(bytes(compose(family.id, { seed: 7 })), bytes(compose(family.id, { seed: 8 })));
  });
  await t.test('can be solved at every level and in every epoch, and is judged', () => {
    const seeds = family.mode === 'work' ? 2 : 20;
    for (let level = 1; level <= LEVELS; level++) for (let seed = 0; seed < seeds; seed++) {
      const made = compose(family.id, { seed, level, epoch: seed % 5, lang: seed % 2 ? 'zh' : 'en' }), answer = family.solve(made.truth, made.view), about = { took: 5000, trace: [], now: Date.UTC(2026, 11, 1), session: 's', id: 'i' };
      assert.equal(family.judge(JSON.parse(JSON.stringify(answer)), made.truth, about).right, true, `level ${level} seed ${seed}`);
      assert.ok(words(made.lang).ask(made.ask).length > 3);
      for (const wrong of [null, undefined, {}, 'nonsense', -1, [], [[]], [['x', 'y']], [-1], NaN]) { let got; try { got = family.judge(wrong, made.truth, about); } catch (error) { assert.fail(`${error.message} for ${JSON.stringify(wrong)}`); } assert.ok(got.right !== true || JSON.stringify(wrong) === JSON.stringify(answer), `took ${JSON.stringify(wrong)}`); }
    }
  });
  await t.test('does not tell the answer', () => {
    if (['check', 'work', 'token'].includes(family.mode)) return;
    for (let seed = 0; seed < 12; seed++) {
      const made = compose(family.id, { seed, level: 1 + seed % LEVELS }), answer = family.solve(made.truth, made.view), all = told(made);
      assert.ok(!('truth' in made.view)); if (typeof answer === 'string' && answer.length > 2) assert.ok(!all.toLowerCase().includes(answer.toLowerCase()), 'the answer is in the view');
      if (Array.isArray(answer) && answer.length > 1) assert.ok(!all.includes(JSON.stringify(answer)), 'the answer is in the view');
    }
  });
  await t.test('whoever gets the question on paper is told all that the page is told', () => {
    if (['check', 'work', 'token'].includes(family.mode) || family.group === 'elsewhere') return;
    // Fields that say how the page shows or takes something, and nothing about the answer. Sounds are sent or given up as a whole.
    const known = ['kind', 'length', 'columns', 'start', 'turns', 'once', 'sound', 'trap'];
    for (let level = 1; level <= LEVELS; level++) {
      const { view } = compose(family.id, { seed: 1, level }), read = new Set(), spy = o => (o && typeof o === 'object' ? new Proxy(o, { get: (of, k) => { read.add(k); return spy(of[k]); } }) : o); HOW[family.mode](spy(view)); called(spy(view));
      if (view.text) read.add('text'); if (view.tiles?.some(tile => tile.say)) read.add('say');
      const silent = new Set(), walk = o => { for (const [k, v] of Object.entries(o)) { if (!Array.isArray(o) && !read.has(k) && !known.includes(k) && !['w', 'h', 'src', 'step', 'frames'].includes(k)) silent.add(k); else if (v && typeof v === 'object' && !known.includes(k)) walk(v); } }; walk(view);
      assert.deepEqual([...silent], [], `level ${level}: the page knows more than the question says`);
    }
  });
  await t.test('no single answer does better than chance, at the easy end and at the hard end either', () => {
    if (['check', 'work', 'token'].includes(family.mode)) return;
    const about = { took: 5000, trace: [], now: Date.UTC(2026, 11, 1), session: 's', id: 'i' }, fits = (a, m) => { try { return family.judge(a, m.truth, about).right === true; } catch { return false; /* an answer of another form */ } };
    for (const [level, n] of [[1, 40], [3, 60], [5, 40]]) {
      const made = Array.from({ length: n }, (_, seed) => compose(family.id, { seed: `x${seed}`, level })), r = rng('guess');
      let best = 0; for (const m of made) { const always = family.solve(m.truth, m.view); best = Math.max(best, made.filter(other => other !== m && fits(always, other)).length); }
      let lucky = 0; for (const m of made) for (let k = 0; k < 20; k++) if (fits(family.guess(m.view, r), m)) lucky++;
      const chance = lucky / (20 * n), one = best / n; t.diagnostic(`level ${level}: a guess is right in ${(100 * chance).toFixed(1)}%, one answer for all in ${(100 * one).toFixed(1)}%`);
      assert.ok(one <= Math.min(.45, Math.max(.25, 2.5 * chance + .1)), `level ${level}: one answer fits ${best} of ${n}`); assert.ok(chance <= .55, `level ${level}: chance is ${chance}`);
    }
  });
});
