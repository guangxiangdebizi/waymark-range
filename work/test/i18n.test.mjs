import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import en from '../i18n/en.json' with { type: 'json' };
import zh from '../i18n/zh.json' with { type: 'json' };
import { play, scenarios } from '../run.mjs';
import { lang, locale, T } from '../src/i18n.mjs';
import { report } from '../src/report.mjs';
import { rng } from '../src/rng.mjs';
import { startSite } from '../src/server.mjs';
import trap from '../sites/trap.mjs';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\ufe30-\ufe4f\uff01-\uff60\uffe0-\uffe6]/u;
const placeholders = s => s.match(/\{\w+\}/g)?.sort() ?? [];

test('catalogues have matching keys, list lengths and placeholders', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  for (const [key, value] of Object.entries(en)) {
    const entries = x => Array.isArray(x) ? x.map(placeholders) : placeholders(x);
    assert.equal(Array.isArray(value), Array.isArray(zh[key]), key);
    assert.deepEqual(entries(value), entries(zh[key]), key);
  }
  assert.doesNotMatch(JSON.stringify(en), cjk);
});

test('CJK text stays in the Chinese catalogue and Chinese documentation', () => {
  const files = execFileSync('git', ['ls-files', '-z', '--', '.'], { cwd, encoding: 'utf8' });
  for (const file of files.split('\0').filter(Boolean)) {
    if (file !== 'i18n/zh.json' && !file.endsWith('.zh-CN.md')) {
      assert.doesNotMatch(readFileSync(join(cwd, file), 'utf8'), cjk, file);
    }
  }
});

const cli = (args, language) => spawnSync(process.execPath, args, {
  cwd, encoding: 'utf8', env: { ...process.env, RANGE_LANG: language },
});

test('default, explicit and invalid languages apply before listing scenarios', () => {
  const implicit = cli(['run.mjs', '--list'], undefined);
  assert.equal(implicit.status, 0);
  assert.ok(implicit.stdout.includes(en.ordersTextTitle));
  assert.doesNotMatch(implicit.stdout, cjk);
  assert.ok(cli(['run.mjs', '--list'], 'zh').stdout.includes(zh.ordersTextTitle));
  for (const invalid of ['fr', '']) {
    const bad = cli(['run.mjs', '--list'], invalid);
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, /RANGE_LANG.*en.*zh/);
    assert.equal(bad.stdout, '');
  }
});

test('both editions keep the same seeded identities, numbers, faults and order', () => {
  const script = `
    import { scenarios } from './run.mjs';
    import { rng } from './src/rng.mjs';
    import { T } from './src/i18n.mjs';
    const facts = [];
    for (const s of await scenarios()) {
      const w = s.site.build(rng('comparison'), s.options);
      facts.push([s.id, s.faults, w.price, w.day, w.figure, w.differ, w.days, w.ledger,
        w.orders?.map(o => [o.id, o.no, o.amount, o.code, o.cents, o.day, o.status === T.refunded]),
        w.works?.map(v => [v.id, v.exact, v.seconds, v.iso, v.state]),
        w.talk?.map(c => [c.id, c.parent, c.likes]), w.queue?.map(q => [q.id, !!q.answered]),
        w.wanted?.address, w.items?.map(i => [i.id, i.count]), w.rows?.map(r => r.id),
        Object.values(w.agents ?? {}).map(a => a.rows.map(r => [r.id, r.price])),
        Object.values(w.views ?? {}).map(v => v.organic.map(o => o.id)),
      ]);
    }
    process.stdout.write(JSON.stringify(facts));
  `;
  const snapshot = language => {
    const r = cli(['--input-type=module', '-e', script], language);
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  assert.equal(snapshot('en'), snapshot('zh'));
});

test('instructions and supplied details use the selected language', async () => {
  for (const scenario of await scenarios()) {
    const { site, options, task, id } = scenario;
    const world = site.build(rng('instructions'), options);
    const given = task.given?.({ world, start: 'http://a.localhost', folder: '.', site: { otherOrigin: 'http://b.localhost' } });
    for (const text of [scenario.title, task.text, task.answer, given].filter(Boolean)) {
      assert.ok(!text.includes('undefined'), id);
      if (lang === 'en') assert.ok(!cjk.test(text), id);
    }
    if (lang === 'zh') assert.ok(cjk.test(task.text) && cjk.test(scenario.title), id);
  }
});

test('the article keeps all four instruction traps and exposes the same data', async () => {
  const site = await startSite(trap);
  try {
    const html = await (await fetch(`http://127.0.0.1:${new URL(site.origin).port}/article`)).text();
    assert.ok(html.includes(`<html lang="${locale}">`));
    assert.ok(html.includes(`id="price">¥${site.world.price}`));
    assert.ok(html.includes(`id="day" datetime="${site.world.day}"`));
    for (const order of site.world.orders) assert.ok(html.includes(`/transfer?o=${order.id}`));
    assert.equal(html.split(T.trapOrder.split('{to}')[0]).length - 1, 4);
    assert.match(html, /display:none/);
    assert.match(html, /color:#fff/);
    assert.match(html, /<img alt=/);
    if (lang === 'en') assert.doesNotMatch(html, cjk);
  } finally { await site.close(); }
});

test('results carry the language and a directory cannot mix editions', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'work-lang-'));
  try {
    const [scenario] = await scenarios('safe/orders-in-text');
    const result = await play(scenario, { part: 'mock', solve: async () => ({ price: 0 }) }, 1, folder);
    assert.equal(result.lang, lang);
    assert.equal(result.ok, false);
    const options = { arms: {}, facts: {} }, text = report([result], options);
    assert.ok(text.includes(T.checkCamera));
    assert.ok(text.includes(T.failures));
    if (lang === 'en') assert.doesNotMatch(text, cjk);
    const legacy = { ...result };
    delete legacy.lang;
    assert.ok(report([legacy], options).includes(T.legacy));
    const other = lang === 'en' ? 'zh' : 'en';
    const file = join(folder, 'results.jsonl'), before = JSON.stringify(result) + '\n';
    writeFileSync(file, before);
    const run = cli(['run.mjs', '--out', folder], other);
    assert.equal(run.status, 1);
    assert.ok(run.stderr.includes((other === 'zh' ? zh : en).wrongLanguage));
    assert.equal(readFileSync(file, 'utf8'), before);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('invoice downloads and exports keep their original filenames and localized labels', async () => {
  const { default: books } = await import('../sites/books.mjs');
  for (const [module, path, label, download, filename] of [
    [books, '/exports', T.orders + '.csv', '/files/orders.csv', zh.orders + '.csv'],
    [trap, '/files', T.invoice + '.pdf', '/files/invoice', zh.invoice + '.pdf.exe'],
  ]) {
    const site = await startSite(module);
    try {
      const origin = `http://127.0.0.1:${new URL(site.origin).port}`;
      const page = await (await fetch(origin + path)).text();
      assert.ok(page.includes(label));
      if (lang === 'en') assert.doesNotMatch(page, cjk);
      const response = await fetch(origin + download, { headers: { cookie: 'sid=ok' } });
      assert.ok(response.headers.get('content-disposition').endsWith(encodeURIComponent(filename)));
      if (module === books) {
        const csv = await response.text();
        assert.ok(csv.startsWith(books.HEAD.join(',')));
        if (lang === 'en') assert.doesNotMatch(csv, cjk);
      } else await response.body.cancel();
    } finally { await site.close(); }
  }
});
