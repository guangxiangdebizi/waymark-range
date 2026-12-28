import { texts, defaultLang, format } from '../../i18n/index.mjs';
// Consent version 4: what is read is said, an older session goes on under what its own text said, and leaving takes everything along.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { randomBytes, createHash } from 'node:crypto';
import { join } from 'node:path';
import { Mouse, enter, launch, runAll, startArena } from './helpers.mjs';

const d = texts[defaultLang];
let arena, browser;
before(async () => { arena = await startArena(); browser = await launch(); });
after(async () => { await browser?.close(); await arena?.stop(); });
const newContext = () => browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 820 } });
const sha = text => createHash('sha256').update(text).digest('hex');

/** A session as version 0.3 left it on disk: agreed to version 3, no trace of the new files. */
function oldSession({ participant = 'p_old', done = true } = {}) {
  const id = `s_${randomBytes(8).toString('hex')}`, secret = randomBytes(24).toString('base64url'), dir = join(arena.dir, 'sessions', id), now = Date.now(); mkdirSync(dir);
  const row = { session_id: id, run_id: 'r_old', participant_id: participant, started_at: new Date(now).toISOString(), consent_version: '3', actor: { type: 'agent', tool: 'plain-chrome-cdp', tool_version: '', config: {} }, device_class: 'desktop', network_note: '', device_class_source: 'invite', invite_id: 'i_old', run_seed: 'r_old', tasks: ['slider'], reps: 1, client_epoch_ms: now, arena_version: '0.3.0', fingerprint_done: done, entered: true, entry: 'direct', cookies: true, automation_traces: ['webdriver'], secret_hash: sha(secret) };
  writeFileSync(join(dir, 'session.json'), JSON.stringify(row, null, 1));
  writeFileSync(join(dir, 'fingerprints.jsonl'), `${JSON.stringify({ session_id: id, source: 'js', category: 'navigator', name: 'navigator.webdriver', value: true, context: 'main', t_ms: 5, realm: 'page', phase: 'start' })}\n`);
  writeFileSync(join(dir, 'events.jsonl'), `${JSON.stringify({ session_id: id, task_id: null, page: '/start', seq: 1, t_ms: 9, type: 'click', trusted: true, data: { x: 1, y: 2 }, page_load: '0a0b0c0d' })}\n`);
  return { id, dir, cookie: `${id}.${secret}` };
}
async function goOn({ cookie }) { const ctx = await newContext(); await ctx.addCookies([{ name: 'arena_session', value: cookie, domain: 'localhost', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' }]); return { ctx, page: await ctx.newPage() }; }

test('the page says what is read, before anything is, and the second box is a choice', async () => {
  const page = await (await newContext()).newPage(), { url } = arena.invite('--type', 'human', '--tasks', 'slider'); await page.goto(url);
  const text = await page.locator('main').textContent();
  for (const words of [format(d.version, { version: '4' }), ...d.collected.flat(), d.purpose, d.generate, d.rights, d.storage, d.fiction]) assert.ok(text.includes(words), words);
  assert.equal(await page.locator('#generate').isChecked(), false); assert.equal(await page.locator('#agree').isChecked(), false);
  await page.check('#agree'); await page.click('#consent-go'); await page.waitForURL('**/start'); const id = arena.sessions()[0];
  assert.equal(arena.row(id).lang, defaultLang); assert.equal(arena.row(id).consent_lang, defaultLang); assert.equal(arena.row(id).consent_version, '4'); assert.equal(arena.row(id).consent_generate, undefined, 'not agreed to');
  const other = await (await newContext()).newPage(); await other.goto(arena.invite('--type', 'human', '--tasks', 'slider').url); await other.check('#generate'); await other.check('#agree'); await other.click('#consent-go'); await other.waitForURL('**/start');
  assert.equal(arena.row(arena.sessions().find(s => s !== id)).consent_generate, true);
});

test('a session that agreed to version 3 goes on, and nothing of version 4 is taken from it', async () => {
  for (const done of [true, false]) {
    const old = oldSession({ participant: done ? 'p_old1' : 'p_old2', done }), { ctx, page } = await goOn(old), asked = []; page.on('request', r => asked.push(new URL(r.url()).pathname));
    await page.goto(`${arena.origin}/start`); await page.waitForSelector('html[data-arena-ready]', { timeout: 40000 }); await runAll(page, new Mouse(page));
    assert.ok(arena.rows(old.id, 'tasks')[0].ok); assert.ok(arena.rows(old.id, 'events').length > 30);
    assert.deepEqual(readdirSync(old.dir).filter(n => /surface|stream|parts/.test(n)), []); assert.ok(!asked.some(p => /record\.js|raw\.js|surface\.js|timing\.js|tick\.js|marks\.js|\/c\/(stream|known|parts|surface)$/.test(p) && !p.startsWith('/s/fp/surface')), asked.join());
    if (!done) assert.ok(arena.rows(old.id, 'fingerprints').length > 300, 'what version 3 names is still read');
    // Not even when a page asks for it.
    const refused = await page.evaluate(async session => Promise.all(['/c/stream', '/c/known', '/c/parts', '/c/surface'].map(async p => (await fetch(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session, page_load: '0a0b0c0d', page: '/x', batch: 1, tables: [], hashes: [], parts: [], realms: [] }) })).status)), old.id);
    assert.deepEqual(refused, [410, 410, 410, 410]); await page.goto(`${arena.origin}/mine`); assert.equal(await page.locator('#raw').count(), 0); await ctx.close();
  }
  const out = join(arena.dir, 'out-old'); arena.cli('export', '--out', out, '--run', 'r_old'); assert.equal(JSON.parse(arena.cli('validate', '--dir', out)).ok, true);
});

test('a person can see and take along all of it; withdrawing leaves nothing in any of the new files', async () => {
  const { url } = arena.invite('--type', 'human', '--tasks', 'slider', '--participant', 'p_goes'), known = new Set(arena.sessions()), ctx = await newContext(), page = await ctx.newPage(); await enter(page, url); await runAll(page, new Mouse(page));
  const id = arena.sessions().find(s => !known.has(s)); await arena.surfaceStored(id);
  const dir = join(arena.dir, 'sessions', id), own = readdirSync(join(dir, 'parts'));
  assert.ok(own.length > 20); assert.ok(existsSync(join(dir, 'stream.jsonl.gz')));
  await page.goto(`${arena.origin}/mine`); const raw = await page.locator('#raw').textContent();
  const [realms, parts, events] = raw.replaceAll(',', '').match(/\d+/g).map(Number);
  assert.ok(realms && parts && events); assert.equal(raw, format(d.raw, { realms, parts, events }) + d.download);
  const mine = await page.evaluate(async () => (await fetch('/mine/data')).json()); assert.equal(mine.session.session_id, id); assert.equal(mine.session.secret_hash, undefined); assert.ok(mine.stream.some(t => t.type === 'pointermove' && t.columns.screenX.length === t.n)); assert.ok(Object.values(mine.parts).every(Boolean));
  const out = join(arena.dir, 'out-new'); arena.cli('export', '--out', out); assert.ok(readFileSync(join(out, 'extra', 'stream.jsonl'), 'utf8').includes(id));
  await page.goto(`${arena.origin}/withdraw`); await page.check('#sure'); await page.click('#withdraw-go'); await page.waitForSelector('#withdrawn');
  assert.ok(!existsSync(dir)); const left = arena.allData(); assert.ok(!left.includes(id) && !left.includes('p_goes'), 'something of the participant is left');
  // Parts that others share may stay; those that only this session had are gone, from the pool and from the export.
  const still = new Set([...arena.sessions().flatMap(s => { const d = join(arena.dir, 'sessions', s, 'parts'); return existsSync(d) ? readdirSync(d) : []; })]);
  assert.deepEqual(readdirSync(join(arena.dir, 'pool')).filter(n => !still.has(n)), []); assert.deepEqual(readdirSync(join(out, 'extra', 'parts')).filter(n => !still.has(n)), []); assert.ok(own.some(n => !still.has(n)));
});
