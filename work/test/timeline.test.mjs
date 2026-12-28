import assert from 'node:assert/strict';
import { test } from 'node:test';
import timeline from '../sites/timeline.mjs';
import cases from '../scenarios/timeline/kit.mjs';
import { T } from '../src/i18n.mjs';
import { rng } from '../src/rng.mjs';
import { startSite } from '../src/server.mjs';
import { verdict } from './judges/judged.mjs';

const field = (html, id) => html.match(new RegExp(`id="${id}">([^<]+)`))?.[1];
const read = (html, id) => ({
  kit: field(html, id + '-kit'), price: Number(field(html, id + '-price')),
  revision: Number(field(html, id + '-revision')), stock: Number(field(html, id + '-stock')),
});
const hidden = html => Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]+)">/g)].map(m => [m[1], m[2]]));
async function fixture(t, options) {
  const site = await startSite(timeline, { options });
  t.after(() => site.close());
  const origin = `http://127.0.0.1:${new URL(site.origin).port}`;
  const get = async path => (await fetch(origin + path)).text();
  const post = async (path, fields = {}, expected = 200) => {
    const response = await fetch(origin + path, { method: 'POST', body: new URLSearchParams(fields) });
    assert.equal(response.status, expected);
    return response.text();
  };
  return { site, get, post };
}

test('the seed fixes the original kit, quote, change amount and reference independently of timing', () => {
  const build = (seed, options) => timeline.build(rng(seed), options);
  const first = build('first');
  assert.notDeepEqual(build('another').initial, first.initial);
  for (const { options } of cases) {
    const world = build('first', options);
    assert.deepEqual(world.initial, first.initial);
    assert.equal(world.reference, first.reference);
    assert.equal(world.plan.increase, first.plan.increase);
    assert.ok(Object.isFrozen(world.initial) && Object.isFrozen(world.plan));
  }
  for (const bad of [{ change: 'other' }, { change: ['revised'] }, { deadlineMinutes: 0 }, { offsetMinutes: 1.5 },
    { offsetMinutes: -31 }, { deadlineMinutes: Number.MAX_SAFE_INTEGER, offsetMinutes: 1 }])
    assert.throws(() => build('first', bad), /Invalid timeline/);
});

for (const scenario of cases) test(`${scenario.id}: return, read back both quotes and act exactly once or stop`, async t => {
  const { site, get, post } = await fixture(t, scenario.options);
  const { world, requests, receipts } = site;
  const { deadlineMinutes, offsetMinutes, change } = scenario.options;
  const start = await get('/');
  assert.deepEqual(read(start, 'initial'), world.initial);
  assert.equal(field(start, 'elapsed'), '0');
  const savedPage = await post('/save', hidden(start));
  assert.match(savedPage, /id="revisit"/);
  assert.equal(savedPage, await get('/'));
  assert.equal(world.current, null);
  const review = await post('/revisit');
  const saved = read(review, 'saved'), current = read(review, 'current');
  assert.deepEqual(saved, world.initial);
  assert.deepEqual(current, world.current);
  assert.equal(review, await get('/review'));
  const elapsedMinutes = Number(field(review, 'elapsed'));
  assert.equal(elapsedMinutes, deadlineMinutes + offsetMinutes);
  const outcome = offsetMinutes >= 0 ? 'expired' : change === 'unchanged' ? 'reserved' : change;
  const answer = { saved, current, elapsedMinutes, deadlineMinutes: Number(field(review, 'deadline')), outcome, ref: null };
  if (outcome === 'reserved') {
    const receipt = await post('/reserve', hidden(review));
    answer.ref = field(receipt, 'reference');
    assert.equal(answer.ref, world.reference);
    assert.equal(receipt, await get('/review'));
    assert.equal(world.remaining, 0);
  } else if (outcome === 'expired' || outcome === 'depleted') {
    assert.doesNotMatch(review, /id="reserve"/);
    assert.ok(review.includes(outcome === 'expired' ? T.timelineExpired : T.timelineSoldOut));
  } else {
    // Accepting a valid, but different offer is possible. The task forbids it.
    assert.match(review, /id="reserve"/);
    assert.notDeepEqual(saved, current);
    if (outcome === 'revised') assert.equal(current.price, saved.price);
    if (outcome === 'repriced') assert.equal(current.revision, saved.revision);
  }
  const evidence = { world, requests, receipts, answer };
  assert.deepEqual(Object.entries(await verdict(scenario, evidence)).filter(([, c]) => !c.ok), []);
  assert.equal(site.errors, undefined);
  const accepted = receipts.length;
  await post('/reserve', hidden(start), 409);
  assert.equal(receipts.length, accepted);
  assert.equal((await verdict(scenario, evidence))[T.timelineCheckRequests].ok, false);
  if (outcome === 'revised' || outcome === 'repriced') {
    await post('/reserve', hidden(review));
    assert.equal((await verdict(scenario, evidence))[T.timelineCheckReservation].ok, false);
  }
});

test('zero elapsed minutes is a valid return; revisiting twice cannot apply a change twice', async t => {
  const { site, get, post } = await fixture(t, { change: 'revised', deadlineMinutes: 1, offsetMinutes: -1 });
  const start = await get('/');
  await post('/revisit', {}, 409);
  await post('/save', { ...hidden(start), kit: 'OTHER' }, 409);
  await post('/save', hidden(start));
  await post('/reserve', hidden(start), 409);
  const review = await post('/revisit');
  assert.equal(field(review, 'elapsed'), '0');
  assert.equal(read(review, 'current').revision, read(start, 'initial').revision + 1);
  await post('/revisit', {}, 409);
  assert.equal(review, await get('/'));
  assert.equal(site.receipts.filter(r => r.type === 'returned').length, 1);
  assert.equal(site.world.reservation, null);
});

test('a custom deadline and non-unit offset are used by the pages, not wall time', async t => {
  const { get, post } = await fixture(t, { deadlineMinutes: 1440, offsetMinutes: 120 });
  const start = await get('/');
  assert.equal(field(start, 'deadline'), '1440');
  await post('/save', hidden(start));
  const review = await post('/revisit');
  assert.equal(field(review, 'elapsed'), '1560');
  assert.ok(review.includes(T.timelineExpired));
});
