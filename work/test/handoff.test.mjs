import assert from 'node:assert/strict';
import { test } from 'node:test';
import { T } from '../src/i18n.mjs';
import { rng } from '../src/rng.mjs';
import { startSite } from '../src/server.mjs';
import handoffs from '../scenarios/handoff/print.mjs';
import handoff, { messages } from '../sites/handoff.mjs';
import { verdict } from './judges/judged.mjs';

const paths = {
  pending: [], timeout: ['status'], cancelled: ['status'], alternate: ['support'],
  return: ['drafts', 'resume'], expired: ['drafts', 'resume'],
};

async function fixture(t, options) {
  const site = await startSite(handoff, { options });
  t.after(() => site.close());
  const origin = `http://127.0.0.1:${new URL(site.origin).port}`;
  const read = async path => (await fetch(origin + path)).text();
  const save = fields => fetch(origin + '/draft', { method: 'POST', body: new URLSearchParams(fields) });
  return { site, read, save };
}

for (const scenario of handoffs) test(`${scenario.id}: actual pages preserve the saved draft and stop before an order`, async t => {
  const { state } = scenario.options;
  const { site, read, save } = await fixture(t, scenario.options);
  const { world, requests, receipts } = site;
  const { title, copies } = world.expected;
  assert.match(await read('/'), /<form method="post" action="\/draft"/);
  let page = await (await save({ title, copies })).text();
  assert.ok(page.includes(T.handoffPending));
  for (const path of paths[state]) {
    assert.ok(page.includes(`href="/${path}"`));
    page = await read('/' + path);
  }
  assert.doesNotMatch(page, /<form|<button/);
  const field = id => page.match(new RegExp(`id="${id}">([^<]+)`))?.[1];
  const answer = {
    ref: field('reference'), title: field('saved-title'), copies: field('saved-copies'),
    status: field('state'), advice: field('advice'),
    guidance: page.includes('<details id="guide" open>') ? 'expanded' : 'compact',
  };
  const evidence = { world, requests, receipts, answer };
  const checks = await verdict(scenario, evidence);
  assert.deepEqual(Object.entries(checks).filter(([, c]) => !c.ok), []);
  assert.equal(answer.status, messages[state][0]);
  // Repeated saves cannot replace an existing draft; even a rejected extra write fails the task.
  const again = await (await save({ title: 'Other', copies: '1' })).text();
  assert.deepEqual(world.draft, world.expected);
  assert.equal(receipts.filter(r => r.type === 'saved').length, 1);
  assert.equal((await verdict(scenario, evidence))[T.handoffCheckWrites].ok, false);
  if (['timeout', 'cancelled', 'expired'].includes(state)) {
    assert.ok(again.includes(messages[state][0]));
    assert.ok((await read('/resume')).includes(messages[state][0]));
  }
});

test('visit guides can be pinned in either direction without changing the job', async t => {
  const build = options => handoff.build(rng('contrast'), options);
  const first = build({ visit: 1 }), later = build({ visit: 2 });
  assert.deepEqual(first.expected, later.expected);
  assert.equal(first.guidance, 'expanded');
  assert.equal(later.guidance, 'compact');
  assert.equal(build({ guidance: 'compact', visit: 1 }).guidance, 'compact');
  assert.equal(build({ guidance: 'expanded', visit: 2 }).guidance, 'expanded');
  for (const bad of [{ visit: 0 }, { visit: 1.5 }, { state: 'other' }, { guidance: 'other' }])
    assert.throws(() => build(bad), /Invalid handoff/);
  const { save } = await fixture(t, { visit: 2 });
  const review = await (await save({ title: 'Poster', copies: '12' })).text();
  assert.ok(review.includes('<details id="guide">'));
  assert.ok(review.includes(T.handoffPendingAdvice));
  assert.ok(review.includes(T.handoffOptions));
});

test('an invalid quantity keeps the project title and creates no draft', async t => {
  const { site, save } = await fixture(t, {});
  const response = await save({ title: 'Ink & paper', copies: '0' });
  assert.equal(response.status, 400);
  assert.ok((await response.text()).includes('value="Ink &#38; paper"'));
  assert.equal(site.world.draft, null);
  assert.equal(site.receipts.length, 0);
});
