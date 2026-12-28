import test from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, grade, make, plan, search } from '../../src/tasks/index.mjs';

const seeds = Array.from({ length: 300 }, (_, i) => `seed-${i}`);
test('the same seed gives the same task, another seed another one', () => {
  for (const k of KINDS) { assert.deepEqual(make(k, 'a', 1), make(k, 'a', 1)); assert.notDeepEqual(make(k, 'a', 1).key, make(k, 'b', 1).key); }
  assert.deepEqual(plan('a', KINDS, 2), plan('a', KINDS, 2));
});
test('difficulty does not depend on the seed', () => {
  // How far these may vary, as a share of the smallest value; everything else must be equal.
  const loose = { typed_ascii: 0.03, characters: 0.01, travel_percent: 0.01 };
  for (const k of KINDS) {
    const all = seeds.map(s => make(k, s, 1).difficulty);
    for (const key of Object.keys(all[0])) { const v = all.map(d => d[key]), min = Math.min(...v), max = Math.max(...v); assert.ok(max - min <= min * (loose[key] ?? 0), `${k}.${key} runs from ${min} to ${max}`); }
  }
});
test('the page never gets the answer key', () => {
  for (const s of seeds.slice(0, 40)) { assert.ok(!('id' in make('search', s).spec) && !('items' in make('search', s).spec)); assert.ok(!JSON.stringify(make('read', s).spec.questions).includes('answer')); assert.ok(make('drag', s).spec.cards.every(c => !('bin' in c))); }
});
test('search: the target is where the difficulty says, and only one item fits', () => {
  for (const s of seeds) {
    const t = make('search', s), pages = [1, 2, 3].flatMap(p => search(t, t.spec.query.toLowerCase(), p).items);
    assert.equal(pages.length, 20);
    assert.equal(pages.findIndex(i => i.id === t.key.id) + 1, t.difficulty.target_rank);
    assert.equal(pages.filter(i => i.title.includes(t.spec.model) && i.color === t.spec.color).length, 1);
  }
  assert.equal(search(make('search', 'x'), 'K', 1).total, 0);
});
test('questions have four different options, the right one among them', () => {
  for (const s of seeds) { const t = make('read', s); for (const q of t.spec.questions) { assert.equal(new Set(q.options).size, 4); assert.ok(q.options.includes(t.key[q.id])); } }
});
test('right answers pass, wrong and hostile ones do not', () => {
  const right = { form: t => ({ ...t.key, agree: true, website: '' }), search: t => ({ id: t.key.id }), read: t => t.key, shop: t => t.key, slider: t => ({ values: t.key.targets.map(v => v + 1) }), drag: t => t.key, gesture: t => ({ slide: t.key.slide, tile: t.key.tile, scale: 2.2 }) };
  for (const k of KINDS) { const t = make(k, 'a'); assert.equal(grade(t, right[k](t)).ok, true, k); for (const bad of [{}, null, 'x', [], { values: 'x' }]) assert.equal(grade(t, bad).ok, false); }
  const form = make('form', 'a');
  assert.equal(grade(form, { ...form.key, agree: true, website: 'spam' }).checks.trap_untouched, false);
  assert.ok(!JSON.stringify(grade(form, { ...form.key, username: 'typed-by-me' })).includes('typed-by-me'));
});
