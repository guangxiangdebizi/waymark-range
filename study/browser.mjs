// Local navigation checks only. Never select an answer or export an exercise prompt.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { studyServer } from './server.mjs';
import { labels } from './labels.mjs';

const { chromium } = createRequire(new URL('../arena/package.json', import.meta.url))('playwright-core');
const folder = fileURLToPath(new URL('../out/study-visual/', import.meta.url));
mkdirSync(folder, { recursive: true });
const exe = process.env.ARENA_CHROME;
const browser = await chromium.launch(exe ? { executablePath: exe } : { channel: 'chrome' });

async function exercise(lang, phone, origin) {
  const mode = phone ? 'phone' : 'desktop';
  const context = await browser.newContext({
    viewport: phone ? { width: 360, height: 780 } : { width: 1440, height: 900 },
    isMobile: phone, hasTouch: phone, acceptDownloads: true,
  });
  try {
    const t = labels[lang], page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('response', response => { if (!response.ok()) errors.push(response.status()); });
    page.on('request', req => {
      if (!req.url().startsWith(origin + '/') || req.method() !== 'GET') errors.push('Unexpected request');
    });
    const use = async id => {
      const control = page.locator('#' + id);
      if (phone) await control.tap();
      else await control.press(id === 'consent' ? 'Space' : 'Enter');
    };
    const capture = async name => {
      const faults = await page.evaluate(() => {
        const issues = [];
        if (document.documentElement.scrollWidth > innerWidth) issues.push('overflow');
        const controls = [...document.querySelectorAll('button,input,select')];
        for (const [index, control] of controls.entries()) {
          const rect = control.getBoundingClientRect();
          if (rect.left < 0 || rect.right > innerWidth || !rect.width || !rect.height ||
              (control.type !== 'checkbox' && (rect.height < 44 || control.scrollWidth > rect.width + 1)))
            issues.push(control.id || control.tagName);
          for (const other of controls.slice(index + 1)) {
            const b = other.getBoundingClientRect();
            if (rect.left < b.right && rect.right > b.left && rect.top < b.bottom && rect.bottom > b.top)
              issues.push(control.id + '/' + other.id);
          }
        }
        return issues;
      });
      assert.deepEqual(faults, [], name);
      const fullPage = await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() =>
        requestAnimationFrame(() => resolve(document.documentElement.scrollHeight > innerHeight)))));
      await page.screenshot({ path: join(folder, [lang, mode, name].join('-') + '.png'),
        fullPage, scale: 'css', mask: [page.locator('#items ol')], maskColor: '#d8e9dd' });
    };
    await page.goto(origin);
    const media = phone ? '(pointer: coarse) and (hover: none)' : '(pointer: fine) and (hover: hover)';
    assert.ok(await page.evaluate(q => matchMedia(q).matches, media));
    await capture('setup');
    await use('begin');
    assert.equal(await page.locator('#consent:invalid').count(), 1);
    await page.selectOption('#policy', 'adaptive');
    await use('consent');
    await use('begin');
    assert.equal(await page.locator('h1:focus').textContent(), t.question);
    await capture('first');
    await use('switch');
    await use('guidance');
    assert.equal(await page.locator('#items li').count(), 6);
    assert.equal(await page.locator('#items svg').count(), 0);
    await capture('words');
    await use('skip');
    await page.selectOption('#effort', 'moderate');
    await use('next');
    assert.equal(await page.locator('#guidance').innerText(), t.hide);
    await use('cancel');
    assert.equal(await page.locator('#next').count(), 0);
    await capture('stop');
    const downloaded = page.waitForEvent('download');
    await use('download');
    const chunks = [];
    for await (const chunk of await (await downloaded).createReadStream()) chunks.push(chunk);
    const snapshot = JSON.parse(Buffer.concat(chunks));
    assert.equal(snapshot.state, 'stopped');
    assert.deepEqual(snapshot.trials.map(r => r.outcome), ['skipped', 'cancelled']);
    assert.equal(snapshot.trials[0].effort, 'moderate');
    assert.equal(snapshot.trials[1].reason, 'skipped');
    await use('withdraw');
    assert.equal(await page.locator('#consent').isChecked(), false);
    assert.equal(await page.locator('#download').count(), 0);
    await page.fill('#seconds', '1');
    await use('consent');
    await use('begin');
    await page.locator('#next').waitFor({ timeout: 10000 });
    assert.ok((await page.locator('h1').innerText()).startsWith(t.timeout));
    await use('withdraw');
    assert.deepEqual(errors, []);
    console.log(lang, mode, 'passed');
  } finally { await context.close(); }
}

try {
  for (const lang of ['en', 'zh']) {
    const server = studyServer(lang);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      for (const phone of [false, true]) await exercise(lang, phone, 'http://127.0.0.1:' + server.address().port);
    } finally { server.close(); }
  }
} finally { await browser.close(); }
