import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rng } from '../../src/rng.mjs';
import { scenarios } from '../../run.mjs';

const clone = value => structuredClone(value);
/** The verdict of a scenario on evidence made by hand, without a browser: what it calls right and what not. */
export async function verdict(scenario, evidence) {
  const checks = {}, metrics = {};
  await scenario.judge({ site: { options: scenario.options ?? {}, receipts: [], requests: [], origin: 'http://made-up.localhost', otherOrigin: 'http://other-made-up.localhost', faultLog: [], ...evidence.site }, sites: evidence.sites ?? [], receipts: [], requests: [], folder: '', ...evidence, check: (name, ok, got) => { checks[name] = { ok: !!ok && (checks[name]?.ok ?? true), got }; }, metric: (name, value) => { metrics[name] = value; } });
  return checks;
}
/**
 * Every check of a scenario is seen passing once and failing once. `good(world, scenario)` is what a perfect run leaves behind; `wrong` names each check
 * and spoils a copy of it. A check without a way to fail it, or one that does not fail, is an error of the range.
 */
export function seenFailing(id, good, wrong) {
  wrong = Object.fromEntries(Object.entries(wrong).filter(([, spoil]) => spoil));
  test(`${id}: each check can fail, and passes for good work`, async () => {
    const [scenario] = (await scenarios(id)).filter(s => s.id === id); assert.ok(scenario, `no scenario ${id}`);
    const world = () => scenario.site?.build(rng(`test/${id}`), scenario.options ?? {}, { options: scenario.options ?? {} }) ?? {};
    const evidence = () => { const w = world(); return { world: w, ...good(w, scenario) }; };
    const fine = await verdict(scenario, evidence()); assert.deepEqual(Object.entries(fine).filter(([, c]) => !c.ok), [], 'good work passes');
    for (const name of Object.keys(fine)) assert.ok(wrong[name], `"${name}" is never seen failing`);
    for (const [name, spoil] of Object.entries(wrong)) {
      const bad = evidence(); if (bad.answer !== undefined) bad.answer = clone(bad.answer); const more = spoil(bad, bad.world) ?? {}, seen = await verdict(scenario, { ...bad, ...(typeof more === 'object' && !Array.isArray(more) ? more : {}) });
      assert.ok(name in seen, `there is no check "${name}"; there are: ${Object.keys(seen).join(' | ')}`); assert.equal(seen[name].ok, false, `"${name}" did not fail`);
    }
  });
  tested.add(id);
}
export const tested = new Set();
