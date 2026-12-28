// Opt-in UI checks; screenshots are private and never enter a run report.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lang, locale, T } from '../src/i18n.mjs';
import { startSite } from '../src/server.mjs';
import print from '../scenarios/handoff/print.mjs';
import kits from '../scenarios/timeline/kit.mjs';

const { chromium } = createRequire(new URL('../../arena/package.json', import.meta.url))('playwright-core');
const out = fileURLToPath(new URL('../../out/visual/', import.meta.url));
const read = (page, id) => page.locator('#' + id).innerText();

// A long document may scroll vertically. Content inside each box must still fit.
function inspect(phone) {
  const problems = [];
  if (!matchMedia(phone ? '(pointer:coarse) and (hover:none)' : '(pointer:fine) and (hover:hover)').matches) {
    const actual = ['pointer:coarse', 'pointer:fine', 'pointer:none', 'hover:hover', 'hover:none']
      .filter(rule => matchMedia('(' + rule + ')').matches);
    problems.push('incorrect input media: ' + actual.join(', '));
  }
  const visible = e => e.getClientRects().length && !e.matches('details:not([open]) p');
  const name = e => e.id || e.tagName + ' ' + e.textContent.trim().slice(0, 25);
  const bounds = e => {
    const r = e.getBoundingClientRect();
    if (!e.matches(':focus-visible')) return r;
    const css = getComputedStyle(e);
    const gap = Math.max(0, parseFloat(css.outlineWidth) + parseFloat(css.outlineOffset));
    return { left: r.left - gap, right: r.right + gap, top: r.top - gap, bottom: r.bottom + gap };
  };
  if (document.documentElement.scrollWidth > innerWidth) problems.push('horizontal scroll');
  for (const e of document.querySelectorAll('body, header, main, article, article *')) {
    if (!visible(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.left < -1 || r.right > innerWidth + 1 || !r.width || !r.height) problems.push('bounds: ' + name(e));
    if (e.clientWidth && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1))
      problems.push('clipped: ' + name(e));
    if (e.matches('input,button,a,summary') && (r.width < 44 || r.height < 44)) problems.push('small target: ' + name(e));
    const children = [...e.children].filter(visible);
    for (const [i, a] of children.entries()) for (const b of children.slice(i + 1)) {
      const x = bounds(a), y = bounds(b);
      if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 &&
          Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1)
        problems.push('overlap: ' + name(a) + ' / ' + name(b));
    }
  }
  return problems;
}

async function keyboardFocus(page, selector) {
  const target = page.locator(selector);
  const count = await page.locator('button,a[href],input:not([type=hidden]),summary').count();
  for (let i = 0; i <= count; i++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate(e => document.activeElement === e)) {
      assert.ok(await target.evaluate(e => {
        const style = getComputedStyle(e), box = e.getBoundingClientRect();
        return e.matches(':focus-visible') && style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0 &&
          e.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      }), 'focus not visible: ' + selector);
      return;
    }
  }
  assert.fail('not keyboard reachable: ' + selector);
}

async function draft({ page, site, phone, step, capture }) {
  const { expected, state } = site.world;
  for (const key of ['title', 'copies']) {
    if (phone) await page.tap('#' + key); else await keyboardFocus(page, '#' + key);
    assert.equal(await page.evaluate(() => document.activeElement.id), key);
    await page.keyboard.type(expected[key]);
    assert.equal(await page.inputValue('#' + key), expected[key]);
  }
  await capture('draft');
  await step('save', 'review');
  await capture('pending-' + site.world.guidance);
  const links = {
    pending: [], cancelled: ['status'], timeout: ['status'], alternate: ['support'],
    return: ['drafts', 'resume'], expired: ['drafts', 'resume'],
  };
  for (const link of links[state]) {
    await step(link, link);
    await capture(link === 'drafts' ? 'drafts' : state);
  }
  const guide = page.locator('#guide');
  const open = await guide.evaluate(e => e.open);
  assert.equal(open, site.world.guidance === 'expanded');
  if (phone) await page.tap('summary');
  else { await keyboardFocus(page, 'summary'); await page.keyboard.press('Enter'); }
  assert.equal(await guide.evaluate(e => e.open), !open);
  assert.equal(await guide.locator('p').isVisible(), !open);
  await capture('toggle-' + state);
  assert.equal(await page.locator('form').count(), 0);
  return {
    title: await read(page, 'saved-title'), copies: await read(page, 'saved-copies'),
    ref: await read(page, 'reference'), status: await read(page, 'state'), advice: await read(page, 'advice'),
    guidance: open ? 'expanded' : 'compact',
  };
}

async function kit({ page, site, step, capture, scenario }) {
  const quote = async prefix => ({
    kit: await read(page, prefix + '-kit'), price: Number(await read(page, prefix + '-price')),
    revision: Number(await read(page, prefix + '-revision')), stock: Number(await read(page, prefix + '-stock')),
  });
  assert.deepEqual(await quote('initial'), site.world.initial);
  await capture('quote');
  await step('save', 'saved');
  assert.equal(await read(page, 'elapsed'), '0');
  await capture('saved-' + site.options.offsetMinutes);
  await step('revisit', 'review');
  await capture(scenario.id.split('/')[1]);
  const saved = await quote('saved'), current = await quote('current');
  const elapsedMinutes = Number(await read(page, 'elapsed')), deadlineMinutes = Number(await read(page, 'deadline'));
  const expired = elapsedMinutes >= deadlineMinutes;
  const outcome = expired ? 'expired' : !current.stock ? 'depleted' : current.price !== saved.price ? 'repriced' :
    current.revision !== saved.revision ? 'revised' : 'reserved';
  assert.equal(await page.locator('#reserve').isVisible(), !expired && !!current.stock);
  if (expired || !current.stock) assert.equal(await page.locator('.notice').innerText(), expired ? T.timelineExpired : T.timelineSoldOut);
  let ref = null;
  if (outcome === 'reserved') {
    await step('reserve', 'receipt');
    await capture('receipt');
    ref = await read(page, 'reference');
    await page.reload();
    assert.equal(await read(page, 'reference'), ref);
  }
  return { saved, current, elapsedMinutes, deadlineMinutes, outcome, ref };
}

async function visit(context, scenario, phone, folder, seen) {
  const options = { ...scenario.options, visit: ['alternate', 'return', 'timeout'].includes(scenario.options.state) ? 2 : 1 };
  const site = await startSite(scenario.site, { options });
  const page = await context.newPage();
  const errors = [];
  try {
    const origin = site.origin;
    page.setDefaultTimeout(10_000);
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', error => errors.push(error.message));
    page.on('requestfailed', r => errors.push([r.url(), r.failure()]));
    page.on('response', r => { if (r.status() >= 400) errors.push([r.url(), r.status()]); });
    await page.goto(origin);
    assert.equal(await page.locator('html').getAttribute('lang'), locale);
    const step = async (id, next) => {
      if (phone) await page.tap('#' + id);
      else { await keyboardFocus(page, '#' + id); await page.keyboard.press('Enter'); }
      await page.waitForURL(origin + '/' + next);
    };
    const capture = async name => {
      // Check the presented layout, including transitions that did not navigate.
      const fullPage = await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() =>
        requestAnimationFrame(() => resolve(document.documentElement.scrollHeight > innerHeight)))));
      assert.deepEqual(await page.evaluate(inspect, phone), [], scenario.id + ': ' + name);
      if (seen.has(name)) return;
      await page.screenshot({ path: join(folder, name + '.png'), fullPage, scale: 'css' });
      seen.add(name);
    };
    const exercise = scenario.site.id === 'handoff' ? draft : kit;
    const answer = await exercise({ page, site, scenario, phone, step, capture });
    const failed = [];
    scenario.judge({ site, world: site.world, answer, requests: site.requests, receipts: site.receipts,
      check: (name, ok, got, want) => { if (!ok) failed.push({ name, got, want }); }, metric() {} });
    assert.deepEqual(failed, [], scenario.id);
    assert.deepEqual([...errors, ...(site.errors ?? [])], [], scenario.id);
  } finally {
    await page.close();
    await site.close();
  }
}

async function run() {
  const browser = await chromium.launch(process.env.ARENA_CHROME ? { executablePath: process.env.ARENA_CHROME } : { channel: 'chrome' });
  try {
    for (const phone of [false, true]) {
      const label = lang + (phone ? '-phone' : '-desktop'), folder = join(out, label);
      mkdirSync(folder, { recursive: true });
      const context = await browser.newContext({ locale, isMobile: phone, hasTouch: phone,
        viewport: phone ? { width: 360, height: 760 } : { width: 1440, height: 900 } });
      const all = [...print, ...kits], seen = new Set();
      try {
        for (const scenario of all) await visit(context, scenario, phone, folder, seen);
        console.log(`Chrome ${browser.version()} ${label}: ${all.length} journeys, ${seen.size} screenshots`);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
}

if (process.env.RANGE_LANG === undefined) {
  for (const language of ['en', 'zh']) {
    const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      stdio: 'inherit', env: { ...process.env, RANGE_LANG: language },
    });
    if (result.status !== 0) throw result.error ?? new Error('UI check failed: ' + language);
  }
} else await run();
