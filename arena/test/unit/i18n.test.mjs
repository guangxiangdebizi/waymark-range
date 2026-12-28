import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import { defaultLang, format, language, texts, visitLang } from '../../i18n/index.mjs';
import { ArenaApp } from '../../src/server/app.mjs';
import { loadConfig } from '../../src/server/config.mjs';
import { exportAll } from '../../src/server/export.mjs';
import { buildInvite } from '../../src/server/invites.mjs';
import { KINDS, make, plan } from '../../src/tasks/index.mjs';
import { controls } from '../../tools/task-controls.mjs';

const root = resolve(import.meta.dirname, '../..');
const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff01-\uff60\uffe0-\uffee]/u;
const placeholders = s => Array.from(s.matchAll(/\{(\w+)(?:\|[^}]+)?\}/g), m => m[1]).sort();

test('catalogues have identical keys, option counts and placeholders', () => {
  function check(en, zh, path) {
    if (typeof en === 'string') {
      assert.equal(typeof zh, 'string', path);
      assert.deepEqual(placeholders(en), placeholders(zh), path);
      assert.doesNotMatch(en, cjk, path);
      return;
    }
    assert.equal(Array.isArray(en), Array.isArray(zh), path);
    assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort(), path);
    for (const k of Object.keys(en)) check(en[k], zh[k], `${path}.${k}`);
  }
  check(texts.en, texts.zh, 'texts');
});

test('only the Chinese catalogue and Chinese documents contain CJK or full-width punctuation', () => {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.'], { cwd: root, encoding: 'utf8' });
  const bad = files.split('\0').filter(f => f && f !== 'i18n/zh.mjs' && !f.endsWith('.zh-CN.md') && cjk.test(readFileSync(resolve(root, f), 'utf8')));
  assert.deepEqual(bad, []);
});

test('language defaults, legacy visits, invalid settings and singular counts', () => {
  assert.equal(defaultLang, process.env.RANGE_LANG ?? 'en');
  assert.equal(visitLang(null), defaultLang);
  assert.equal(visitLang({ consent_version: '3' }), 'zh');
  for (const bad of ['', 'fr', 'EN', 'constructor']) assert.throws(() => language(bad), /RANGE_LANG must be en or zh/);
  assert.match(format(texts.en.intro, { count: 1, minutes: 5 }), /1 short task\./);
  assert.match(format(texts.en.intro, { count: 2, minutes: 5 }), /2 short tasks\./);
});

test('both editions draw the same choices and the drivers select the correct controls', () => {
  for (let i = 0; i < 300; i++) {
    const seed = `seed-${i}`;
    assert.deepEqual(plan(seed, KINDS, 2, 'en'), plan(seed, KINDS, 2, 'zh'));
    for (const kind of KINDS) {
      const choices = ['en', 'zh'].map(lang => {
        const { spec, key, difficulty } = make(kind, seed, 1, lang);
        const picks = controls(kind, spec, lang);
        switch (kind) {
          case 'read':
            assert.deepEqual(picks, spec.questions.map(q => `#${q.id}-${q.options.indexOf(key[q.id]) + 1}`));
            return picks;
          case 'form': return [difficulty, spec.revealDelays, spec.cities.indexOf(key.city), picks.planId, texts[lang].nicknames.indexOf(key.nickname)];
          case 'shop': return [difficulty, picks, spec.products.map(p => [p.price, texts[lang].products.indexOf(p.name)])];
          case 'search': return [difficulty, key.id, key.items.map(p => [p.id, p.price])];
          case 'slider': return spec;
          case 'drag':
            for (const { card, bin } of picks) assert.equal(spec.bins[Number(bin.at(-1)) - 1], key[card.slice(1)]);
            return picks;
          case 'gesture': return [difficulty, picks];
        }
      });
      assert.deepEqual(choices[0], choices[1], kind);
    }
  }
});

test('switching an unfinished shared visit keeps the original consent and flags the export', async t => {
  const dir = await mkdtemp(resolve(tmpdir(), 'arena-language-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const app = new ArenaApp({ ...loadConfig(), dataDir: dir });
  await app.store.init();
  const { token } = await app.store.addInvite(buildInvite({ type: 'human', shared: true, tasks: 'read' }));
  const request = async (path, { body, cookie, lang } = {}) => {
    let result;
    await app.handle({
      method: body ? 'POST' : 'GET', path, query: new URLSearchParams(lang ? { lang } : {}),
      readBody: async () => Buffer.from(body), entry: app.config.entries.direct ?? app.config.entries.proxied,
      headers: { cookie }, respond(status, headers, html) { result = { status, headers, html }; }
    });
    return result;
  };
  const consent = await request('/consent', { body: `token=${token}&lang=en&agree=yes` });
  const cookie = consent.headers['set-cookie'].split(';')[0];
  const switched = await request('/i/' + token, { cookie, lang: 'zh' });
  assert.ok(switched.html.includes(texts.zh.resume));
  assert.ok((await request('/i/' + token, { cookie })).html.includes(texts.zh.site));
  const out = resolve(dir, 'export');
  await exportAll(app.store, out);
  const row = JSON.parse(await readFile(resolve(out, 'sessions.jsonl'), 'utf8'));
  assert.deepEqual([row.lang, row.consent_lang, row.consent_version, row.lang_changed], ['zh', 'en', '4', true]);
});
