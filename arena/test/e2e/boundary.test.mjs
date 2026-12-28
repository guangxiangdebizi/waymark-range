import { texts, defaultLang, format } from '../../i18n/index.mjs';
// The boundary of CONTRACT.md: nothing without an invite and consent, and withdrawal really deletes.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Mouse, enter, launch, runAll, sleep, startArena } from './helpers.mjs';

const d = texts[defaultLang];
let arena, browser;
before(async () => { arena = await startArena(); browser = await launch(); });
after(async () => { await browser?.close(); await arena?.stop(); });
const context = () => browser.newContext({ ignoreHTTPSErrors: true });
/** A plain client: no browser, no cookies but those given. */
const call = (method, path, { headers = {}, body } = {}) => new Promise((ok, fail) => { const r = request(`${arena.origin}${path}`, { method, headers, rejectUnauthorized: false }, res => { const parts = []; res.on('data', d => parts.push(d)); res.on('end', () => ok({ status: res.statusCode, headers: res.headers, text: Buffer.concat(parts).toString() })); }); r.on('error', fail); r.end(body); });
const snapshot = () => arena.allData();

test('without an invite nothing is collected, whatever is opened or posted', async () => {
  const before = snapshot(), page = await (await context()).newPage(), asked = [];
  page.on('request', r => asked.push(new URL(r.url()).pathname));
  for (const path of ['/', '/start', '/tasks/form', '/mine', '/i/' + 'A'.repeat(32)]) { await page.goto(arena.origin + path); await page.mouse.move(50, 60); await page.mouse.move(200, 90); await page.mouse.click(200, 90); assert.equal(await page.locator('script').count(), 0, `${path} carries a script`); }
  await sleep(1300);
  assert.ok(!asked.some(p => p.startsWith('/c/') || p.startsWith('/s/fp') || p.startsWith('/s/record')), asked.join());
  const events = JSON.stringify({ page_load: '00000000', page: '/x', batch: 1, events: [{ seq: 1, t_ms: 1, type: 'click', trusted: true, data: {} }] });
  for (const headers of [{}, { cookie: 'arena_session=s_0123456789abcdef.x' }, { cookie: 'arena_session=../../x.y' }]) for (const path of ['/c/events', '/c/fingerprints', '/c/task']) assert.equal((await call('POST', path, { headers, body: events })).status, 401);
  assert.equal(snapshot(), before); assert.deepEqual(arena.sessions(), []);
  assert.deepEqual(await (await page.context()).cookies(), []);
});

test('an invite alone is not enough: consent comes first', async () => {
  const { url } = arena.invite('--type', 'human'), before = snapshot(), page = await (await context()).newPage(), asked = [];
  page.on('request', r => asked.push(new URL(r.url()).pathname));
  await page.goto(url); await page.mouse.move(80, 80); await page.mouse.move(300, 300); await page.keyboard.press('Tab');
  assert.equal(await page.locator('h1').textContent(), d.before);
  await page.click('#consent-go'); await sleep(300); // the box is not ticked: the browser does not send the form
  assert.match(page.url(), /\/i\//);
  const token = url.split('/i/')[1];
  assert.equal((await call('POST', '/consent', { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${token}` })).headers.location, `/i/${token}`);
  assert.deepEqual(asked.filter(p => /^\/(c|s)\//.test(p)).sort(), ['/s/consent.js', '/s/style.css']);
  assert.equal(snapshot(), before);
});

test('expired, used-up and foreign requests are turned away; pages ask not to be indexed', async () => {
  const { url, invite_id } = arena.invite('--type', 'human'), token = url.split('/i/')[1], form = { 'content-type': 'application/x-www-form-urlencoded' }, body = `token=${token}&agree=yes`;
  assert.equal((await call('POST', '/consent', { headers: { ...form, origin: 'https://evil.example' }, body })).status, 403);
  assert.equal((await call('POST', '/consent', { headers: { ...form, 'sec-fetch-site': 'cross-site' }, body })).status, 403);
  const [a, b] = await Promise.all([call('POST', '/consent', { headers: form, body }), call('POST', '/consent', { headers: form, body })]);
  assert.equal([a, b].filter(r => r.headers['set-cookie']).length, 1, 'two clicks at once make one session');
  assert.match([a, b].find(r => r.headers['set-cookie']).headers['set-cookie'][0], /HttpOnly; Secure; SameSite=Lax/);
  assert.ok((await call('GET', `/i/${token}`)).text.includes(d.used));
  arena.cli('revoke', '--invite', invite_id);
  assert.equal((await call('GET', `/i/${token}`)).status, 404);
  const home = await call('GET', '/'); assert.match(home.headers['x-robots-tag'], /noindex/); assert.match(home.text, /name="robots" content="noindex/); assert.match((await call('GET', '/robots.txt')).text, /Disallow: \//);
  assert.ok(!/https?:\/\/(?!localhost)/.test(home.headers['content-security-policy']), 'only our own origins');
  for (const path of ['/s/../src/server/app.mjs', '/s/%2e%2e/package.json', '/s/..%2f..%2fpackage.json']) assert.ok([403, 404].includes((await call('GET', path)).status), path);
});

test('withdrawal in the browser deletes the data, the exports and the link, and late data stays out', async () => {
  const invite = arena.invite('--type', 'human', '--participant', 'p_leaves'), other = arena.invite('--type', 'human', '--participant', 'p_stays');
  const ctx = await context(), page = await ctx.newPage(), ctx2 = await context(), page2 = await ctx2.newPage();
  await enter(page, invite.url); await enter(page2, other.url);
  const id = JSON.parse(readFileSync(join(arena.dir, 'sessions', (await ctx.cookies())[0].value.split('.')[0], 'session.json'), 'utf8')).session_id;
  await page.goto(`${arena.origin}/tasks/shop`); await new Mouse(page).tap('#g1'); await sleep(1400);
  assert.ok(arena.rows(id, 'events').length > 5 && arena.rows(id, 'fingerprints').length > 300);
  const out = join(arena.dir, 'given-to-analysis'); arena.cli('export', '--out', out);
  assert.ok(readFileSync(join(out, 'events.jsonl'), 'utf8').includes(id));
  const cookie = (await ctx.cookies()).map(c => `${c.name}=${c.value}`).join('; '), leaving = await ctx.newPage();
  await leaving.goto(`${arena.origin}/withdraw`); await leaving.check('#sure'); await leaving.click('#withdraw-go');
  assert.equal(await leaving.locator('#withdrawn').textContent(), format(d.deleted, { n: 1 }) + d.invalid + d.thank);
  // The first tab is still open and goes on sending.
  await page.mouse.move(100, 100); await page.mouse.move(400, 300); await sleep(1500);
  const late = JSON.stringify({ page_load: '11111111', page: '/x', batch: 1, events: [{ seq: 1, t_ms: 1, type: 'click', trusted: true, data: {} }] });
  assert.equal((await call('POST', '/c/events', { headers: { cookie }, body: late })).status, 401);
  assert.ok(!existsSync(join(arena.dir, 'sessions', id)));
  const left = snapshot(); assert.ok(!left.includes(id) && !left.includes('p_leaves'), 'something of the participant is left');
  assert.ok(left.includes('p_stays')); assert.ok(readFileSync(join(out, 'sessions.jsonl'), 'utf8').includes('p_stays'));
  assert.equal((await call('GET', new URL(invite.url).pathname)).status, 404); assert.deepEqual(await ctx.cookies(), []);
  assert.ok(!readdirSync(join(arena.dir, 'sessions')).some(n => n.startsWith('.deleted')));
});

test('a tab left open from an earlier session does not write into the next one', async () => {
  const ctx = await context(), old = await ctx.newPage(), next = await ctx.newPage(), known = new Set(arena.sessions());
  await enter(old, arena.invite('--type', 'human', '--participant', 'p_first').url); await old.goto(`${arena.origin}/tasks/form`);
  const first = arena.sessions().find(s => !known.has(s)); known.add(first);
  await enter(next, arena.invite('--type', 'human', '--participant', 'p_second').url);
  const second = arena.sessions().find(s => !known.has(s));
  await old.bringToFront(); for (let i = 0; i < 6; i++) await old.mouse.move(100 + i * 30, 200); await sleep(1500);
  assert.ok(!arena.rows(second, 'events').some(e => e.page === '/tasks/form'), 'events of the old tab went to the new session');
  assert.ok(!arena.rows(second, 'fingerprints').some(r => r.phase === 'page'));
  arena.cli('delete', '--participant', 'p_first', '--yes'); arena.cli('delete', '--participant', 'p_second', '--yes');
});

test('the operator can delete a participant while the server runs, and the link page can too', async () => {
  const a = arena.invite('--type', 'agent', '--tool', 'waymark', '--participant', 'p_cli'), b = arena.invite('--type', 'human', '--participant', 'p_link');
  const ctx = await context(), page = await ctx.newPage(); await enter(page, a.url);
  assert.throws(() => arena.cli('delete', '--participant', 'p_cli'), /--yes/);
  assert.equal(JSON.parse(arena.cli('delete', '--participant', 'p_cli', '--yes')).sessions, 1);
  await page.goto(`${arena.origin}/start`); assert.equal(await page.locator('h1').textContent(), d.errors.required[0]);
  const page2 = await (await context()).newPage(); await enter(page2, b.url);
  const fresh = await (await context()).newPage(); await fresh.goto(b.url); await fresh.check('#sure'); await fresh.click('#withdraw-go'); // another browser, only the link
  assert.equal(await fresh.locator('#withdrawn').textContent(), format(d.deleted, { n: 1 }) + d.invalid + d.thank); assert.ok(!snapshot().includes('p_link'));
});

test('a browser that keeps no cookies goes through the whole session by its address', async () => {
  const seen = new Set(arena.sessions()), { url } = arena.invite('--type', 'human', '--device', 'desktop', '--tasks', 'slider');
  // Chrome's own setting "block all cookies", as some browsers inside apps have it.
  const dir = mkdtempSync(join(tmpdir(), 'arena-nocookies-')); mkdirSync(join(dir, 'Default'));
  writeFileSync(join(dir, 'Default', 'Preferences'), JSON.stringify({ profile: { default_content_setting_values: { cookies: 2 } } }));
  await browser.close();
  const ctx = await launch({ persistent: dir }), page = ctx.pages()[0];
  try {
    await enter(page, url); assert.match(page.url(), /\/k\/s_[0-9a-f]{16}\.[\w-]{32}\/start$/); assert.deepEqual(await ctx.cookies(), []);
    await runAll(page, new Mouse(page));
    const id = arena.sessions().find(s => !seen.has(s)), key = /\/k\/([^/]+)/.exec(page.url())[1];
    assert.ok(arena.rows(id, 'tasks')[0].ok); assert.ok(arena.rows(id, 'events').length > 50);
    const fp = arena.rows(id, 'fingerprints'); assert.ok(fp.some(r => r.realm === 'same-origin')); assert.ok(fp.length > 300, String(fp.length));
    assert.ok(!['fingerprints', 'events', 'events_ext', 'tasks'].some(n => JSON.stringify(arena.rows(id, n)).includes(key.split('.')[1])), 'the key of the session is not in its data');
    await page.click('#nav-withdraw'); await page.check('#sure'); await page.click('#withdraw-go'); await page.waitForSelector('#withdrawn');
    assert.ok(!arena.sessions().includes(id));
  } finally { await ctx.close(); await sleep(500); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
});

test('a start that never reached its first page does not use up the link', async () => {
  const { url } = arena.invite('--type', 'human'), token = url.split('/i/')[1], start = () => call('POST', '/consent', { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${token}&agree=yes` });
  const first = await start(); assert.match(first.headers.location, /^\/k\/s_.*\/enter$/);
  const id = /s_[0-9a-f]{16}/.exec(first.headers.location)[0], file = join(arena.dir, 'sessions', id, 'session.json'), row = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...row, started_at: new Date(Date.now() - 60_000).toISOString() }));
  const second = await start(); assert.match(second.headers.location, /\/enter$/); assert.ok(!arena.sessions().includes(id), 'the empty one is gone');
  assert.equal((await call('GET', second.headers.location)).headers.location.replace(/\/k\/[^/]+/, ''), '/start');
});
