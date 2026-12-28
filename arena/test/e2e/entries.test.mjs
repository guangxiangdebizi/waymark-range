import { texts, defaultLang, format } from '../../i18n/index.mjs';
// Two entries on one data directory: the one behind nginx, and the direct one that sees the connection itself.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { request } from 'node:https';
import { join } from 'node:path';
import { parseClientHello } from '../../src/server/tls-parse.mjs';
import { Mouse, READS_SYN, enter, launch, runAll, sleep, startArena, startBoth, trusting } from './helpers.mjs';

const d = texts[defaultLang];
let arena, browser;
before(async () => { arena = await startBoth(); browser = await launch(); });
after(async () => { await browser?.close(); await arena?.stop(); });
const fresh = seen => arena.sessions().find(s => !seen.has(s));
const newPage = async (b = browser) => (await b.newContext({ ignoreHTTPSErrors: true })).newPage();
const call = (method, url, { headers = {}, body } = {}) => new Promise((ok, fail) => { const r = request(url, { method, headers, rejectUnauthorized: false, agent: false }, res => { const parts = []; res.on('data', d => parts.push(d)); res.on('end', () => ok({ status: res.statusCode, headers: res.headers, text: Buffer.concat(parts).toString() })); }); r.on('error', fail); r.end(body); });
const edgeOnly = r => r.name.startsWith('tls.edge.'), wire = r => /^(tls\.(?!edge)|http2\.|tcp\.|quic\.)/.test(r.name);

test('direct entry: a real Chromium leaves JA4, HTTP/2, header order and the SYN packet of every kind of request on disk', async t => {
  const seen = new Set(arena.sessions()), link = arena.invite('--type', 'agent', '--tool', 'plain-chrome-cdp', '--run', 'r_direct');
  assert.ok(link.url.startsWith(`${arena.direct}/i/`)); assert.equal(link.fallback_url, link.url.replace(arena.direct, arena.proxied));
  const page = await newPage(); await enter(page, link.url); assert.ok(page.url().startsWith(arena.direct));
  const id = fresh(seen), fp = arena.rows(id, 'fingerprints'), first = fp.find(r => r.name === 'tls.ja4').connection, main = n => fp.find(r => r.name === n && r.connection === first)?.value;
  assert.equal(arena.row(id).entry, 'direct'); assert.ok(!fp.some(edgeOnly));
  assert.match(main('tls.ja4'), /^t13d\d{4}h2_[0-9a-f]{12}_[0-9a-f]{12}$/); assert.match(main('tls.ja3'), /^[0-9a-f]{32}$/); assert.ok(main('tls.extensions').length > 14); assert.ok(main('tls.ciphers').length > 10);
  assert.match(main('http2.fingerprint'), /^1:65536;2:0;4:6291456;6:262144\|15663105\|0\|m,a,s,p$/); assert.deepEqual(main('http2.pseudo_header_order'), [':method', ':authority', ':scheme', ':path']); assert.equal(main('http2.window_update'), 15663105); assert.ok(main('http2.settings').length >= 4);
  if (READS_SYN) assert.match(main('tcp.signature'), /^4:64:0:\d+:\d+,\d+:mss,sok,ts,nop,ws:/); if (READS_SYN) { assert.equal(main('tcp.ttl').start, 64); assert.ok(main('tcp.handshake_rtt_ms') > 0); }
  const order = Object.fromEntries(fp.filter(r => r.name === 'headers.order').map(r => [`${r.context} ${r.realm ?? ''} ${r.request}`.replace('  ', ' '), r.value])), weight = Object.fromEntries(fp.filter(r => r.name === 'http2.request_priority').map(r => [`${r.context} ${r.request}`, r.value.weight]));
  for (const kind of ['main GET document/navigate', 'iframe GET iframe/navigate', 'iframe cross-origin GET iframe/navigate', 'worker GET worker/same-origin', 'worker GET sharedworker/same-origin', 'serviceworker GET serviceworker/same-origin', 'worker GET empty/cors', 'serviceworker GET empty/cors', 'worker GET script/no-cors', 'main POST empty/cors', 'main GET empty/cors xhr', 'main POST empty/no-cors beacon', 'main GET image/no-cors image', 'main GET font/cors font', 'main GET script/cors module', 'main GET empty/cors stream', 'main GET video/no-cors video', 'main GET empty/no-cors prefetch', 'main GET style/no-cors']) { assert.ok(order[kind]?.length > 8, `no header order for ${kind}`); assert.ok(order[kind].slice(0, 4).join() === ':method,:authority,:scheme,:path', kind); if (!kind.includes('cross-origin')) assert.ok(weight[kind] > 0, `no priority for ${kind}`); }
  assert.ok(new Set(Object.values(weight)).size > 2, 'the kinds differ in priority');
  const socket = fp.filter(r => r.name === 'tls.alpn' && / socket$/.test(r.request)); assert.deepEqual(socket.map(r => r.value), [['http/1.1']], 'the WebSocket has a hello of its own');
  assert.ok(fp.some(r => r.name === 'tls.ja4' && r.realm === 'cross-origin'), 'and so has the frame on the other origin');
  assert.ok(!/127\.0\.0\.1|sec-websocket-key/i.test(JSON.stringify(fp.filter(r => r.name !== 'headers.order'))));
  // The bytes: everything above can be worked out again from them, and they open nothing.
  const hello = parseClientHello(Buffer.from(main('tls.hello_raw').base64, 'base64')); assert.deepEqual(hello.extensions.length, main('tls.extensions').length); assert.equal(hello.length, main('tls.hello_length'));
  const raw = main('http2.raw'), frames = Buffer.from(raw.base64, 'base64'); assert.equal(frames[3], 4, 'SETTINGS first'); assert.ok(raw.blanked.length >= 1); for (const [at, n] of raw.blanked) assert.ok(frames.subarray(at, at + n).every(b => b === 0));
  const lines = arena.rows(id, 'requests'), orders = new Map(lines.filter(l => l.names).map(l => [l.order, l.names])); assert.ok(lines.length > 40, String(lines.length)); assert.ok(lines.every(l => orders.has(l.order) && l.since_accept_ms >= 0 && !/\/k\/|s_/.test(l.path))); assert.ok(new Set(lines.map(l => l.connection)).size > 2);
  assert.deepEqual(orders.get(lines.find(l => l.request === 'GET document/navigate' && l.path === '/start').order), order['main GET document/navigate']);
  t.diagnostic(`${main('tls.ja4')} ${main('http2.fingerprint')} ${main('tcp.signature')}; ${Object.keys(order).length} kinds of request`);
});

test('a person\'s link opens on the ordinary entry and moves to the direct one; nothing of the first is mixed in', async () => {
  const seen = new Set(arena.sessions()), link = arena.invite('--type', 'human', '--tasks', 'slider');
  assert.ok(link.url.startsWith(`${arena.proxied}/i/`)); assert.ok(link.direct_url.startsWith(arena.direct));
  const page = await newPage(), visited = []; page.on('framenavigated', f => { if (f === page.mainFrame()) visited.push(new URL(f.url()).origin); });
  await enter(page, link.url); assert.deepEqual([...new Set(visited)], [arena.proxied, arena.direct]); assert.ok(page.url().startsWith(`${arena.direct}/start`), page.url());
  await runAll(page, new Mouse(page));
  const id = fresh(seen), fp = arena.rows(id, 'fingerprints'), row = arena.row(id); assert.equal(row.entry, 'direct'); assert.equal(row.entry_changed, undefined); assert.equal(row.cookies, true);
  assert.ok(!fp.some(edgeOnly)); assert.ok(fp.some(r => r.name === 'tls.ja4')); assert.ok(arena.rows(id, 'tasks')[0].ok);
  // The other entry neither writes into this session nor shows its tasks; withdrawal works on both.
  const cookie = (await page.context().cookies()).map(c => `${c.name}=${c.value}`).join('; '), before = fp.length;
  assert.equal((await call('POST', `${arena.proxied}/c/fingerprints`, { headers: { cookie }, body: '{}' })).status, 410);
  assert.ok((await call('GET', `${arena.proxied}/start`, { headers: { cookie } })).text.includes(d.route)); assert.equal((await call('GET', `${arena.proxied}/mine`, { headers: { cookie } })).status, 200);
  assert.equal(arena.rows(id, 'fingerprints').length, before);
  assert.ok((await call('POST', `${arena.proxied}/withdraw`, { headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: 'sure=yes' })).text.includes(d.removedTitle)); assert.ok(!arena.sessions().includes(id));
});

test('where the direct port cannot be reached, the same links go on over the ordinary entry', async () => {
  for (const pick of ['url', 'fallback_url']) {
    const seen = new Set(arena.sessions()), link = pick === 'url' ? arena.invite('--type', 'human', '--tasks', 'slider') : arena.invite('--type', 'agent', '--tool', 'other', '--tasks', 'slider');
    const page = await newPage(); await page.context().route(u => u.origin === arena.direct, r => r.abort('connectionrefused'));
    await enter(page, link[pick]); assert.ok(page.url().startsWith(`${arena.proxied}/start`), page.url());
    await runAll(page, new Mouse(page));
    const id = fresh(seen), fp = arena.rows(id, 'fingerprints'); assert.equal(arena.row(id).entry, 'proxied'); assert.ok(arena.rows(id, 'tasks')[0].ok);
    assert.ok(fp.some(edgeOnly)); assert.ok(!fp.some(wire), 'what cannot be seen here is not made up'); assert.ok(!arena.allData().includes('127.0.0.1'), 'the full address is nowhere on disk');
  }
});

test('--entry proxied stays there, even when opened at the direct port', async () => {
  const seen = new Set(arena.sessions()), link = arena.invite('--type', 'agent', '--tool', 'other', '--entry', 'proxied'); assert.ok(link.url.startsWith(arena.proxied)); assert.equal(link.fallback_url, undefined);
  const page = await newPage(); await enter(page, link.url.replace(arena.proxied, arena.direct)); assert.ok(page.url().startsWith(`${arena.proxied}/start`)); assert.equal(arena.row(fresh(seen)).entry, 'proxied');
});

test('a session that changes over in the middle says so, and tells its rows apart', async () => {
  const seen = new Set(arena.sessions()), page = await newPage(); await enter(page, arena.invite('--type', 'agent', '--tool', 'other').url);
  const id = fresh(seen); await page.goto('about:blank'); await page.context().route(u => u.origin === arena.direct, r => r.abort('connectionrefused'));
  await page.goto(`${arena.proxied}/tasks/slider`); await page.waitForURL(`${arena.proxied}/start`); await page.waitForSelector('html[data-arena-ready]');
  assert.equal(arena.row(id).entry, 'proxied'); assert.equal(arena.row(id).entry_changed, true);
  const late = arena.rows(id, 'fingerprints').filter(edgeOnly); assert.ok(late.length && late.every(r => r.entry === 'proxied')); assert.ok(arena.rows(id, 'fingerprints').some(r => r.name === 'tls.ja4'));
});

test('one link for many people: each gets a code, keeps it, and can only delete their own data', async () => {
  const seen = new Set(arena.sessions()), link = arena.invite('--type', 'human', '--shared', '--tasks', 'slider', '--run', 'r_people'); assert.equal(link.participant_id, null);
  const a = await newPage(), b = await newPage(); await enter(a, link.url); const one = fresh(seen); await enter(b, link.url); const two = arena.sessions().find(s => !seen.has(s) && s !== one);
  assert.notEqual(arena.row(one).participant_id, arena.row(two).participant_id);
  await a.goto(link.url); await a.click('#resume'); await a.waitForURL('**/start'); await a.waitForSelector('html[data-arena-ready]'); assert.equal(arena.sessions().filter(s => !seen.has(s)).length, 2, 'the same browser goes on where it was');
  await runAll(a, new Mouse(a)); const personal = await a.locator('#personal').textContent();
  const traces = arena.row(one).automation_traces;
  assert.match(traces.join(','), /^devtools_client,(headless,)?webdriver$/);
  assert.equal(await a.locator('#standing').textContent(), format(d.excluded, { traces: traces.join(d.join) }) + d.progress);
  await a.goto(`${new URL(a.url()).origin}/progress`);
  const desktop = a.locator('#progress li').first();
  assert.equal(await desktop.locator('.head').textContent(), 'human/plain-chrome' + d.devices.desktop);
  assert.equal(await desktop.locator('progress').getAttribute('value'), '0');
  assert.equal(await desktop.locator('.count').textContent(), format(d.groups, { n: 0 }) + format(d.missing, { n: 20 }));
  await enter(a, link.url); const again = arena.sessions().find(s => !seen.has(s) && s !== one && s !== two); assert.equal(arena.row(again).participant_id, arena.row(one).participant_id, 'the second time it is still the same person');
  const token = link.url.split('/i/')[1], form = { 'content-type': 'application/x-www-form-urlencoded' };
  assert.equal((await call('POST', `${arena.proxied}/withdraw`, { headers: form, body: `token=${token}&sure=yes` })).status, 403, 'the shared link alone deletes nobody');
  const c = await newPage(); await c.goto(personal); await c.check('#sure'); await c.click('#withdraw-go'); await c.waitForSelector('#withdrawn');
  assert.ok(!arena.sessions().includes(one) && !arena.sessions().includes(again) && arena.sessions().includes(two)); assert.equal((await call('GET', link.url)).status, 200, 'the link still works for others');
});

test('a phone gets the gesture task without anybody having said it is a phone', async () => {
  const seen = new Set(arena.sessions()), link = arena.invite('--type', 'human', '--shared'), context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36' });
  await enter(await context.newPage(), link.url); const row = arena.row(fresh(seen)); assert.equal(row.device_class, 'phone'); assert.ok(row.tasks.includes('gesture'));
});

test('exports name the entry and say how many groups are missing', async () => {
  const out = join(arena.dir, 'out'); const said = JSON.parse(arena.cli('export', '--out', out)); assert.ok(said.short.some(l => /human\/plain-chrome: 20 missing/.test(l)));
  assert.equal(JSON.parse(arena.cli('validate', '--dir', out)).ok, true);
  assert.match(arena.cli('progress'), /missing \d+\t\d+\/20\tagent\/plain-chrome-cdp/);
});

// Chromium speaks QUIC only to a certificate it trusts, and "ignore all certificate errors" does not count for that; naming
// this one key does.
test('QUIC: Chromium\'s first packets are read and it carries on over HTTP/2 at once', async t => {
  const own = await startArena({ NAME: '127.0.0.1' });
  try {
    await browser.close();
    const b = await launch(trusting(own));
    try {
      const page = await (await b.newContext()).newPage(); await enter(page, own.invite('--type', 'agent', '--tool', 'plain-chrome-cdp').url); await sleep(700);
      const id = own.sessions()[0], fp = own.rows(id, 'fingerprints'), get = n => fp.find(r => r.name === n)?.value;
      assert.match(get('quic.ja4') ?? own.log.join(''), /^q13[di]\d{4}h3_[0-9a-f]{12}_[0-9a-f]{12}$/); assert.deepEqual(get('quic.alpn'), ['h3']); assert.equal(get('quic.initial').version, 'v1'); assert.ok(get('quic.transport_parameters').initial_max_data > 0);
      assert.equal(fp.filter(r => r.name === 'quic.ja4').length, 1); assert.equal(own.row(id).quic_seen, true); assert.ok(fp.every(r => r.name !== 'http.version' || ['2', '1.1'].includes(r.value)));
      const started = Date.now(); await page.goto(`${own.origin}/tasks/slider`); assert.ok(Date.now() - started < 3000); assert.equal(await page.locator('#track').getAttribute('data-round'), '1');
      t.diagnostic(`${get('quic.ja4')} ${JSON.stringify(get('quic.initial'))}`);
    } finally { await b.close(); }
  } finally { await own.stop(); }
});

test('an invitation overrides the server language through forms, entry changes, export and withdrawal', async () => {
  const lang = defaultLang === 'en' ? 'zh' : 'en', local = texts[lang];
  const { url } = arena.invite('--type', 'human', '--shared', '--tasks', 'read', '--run', 'r_language');
  const invitation = `${url}?lang=${lang}`, token = new URL(url).pathname.slice(3);
  const form = { 'content-type': 'application/x-www-form-urlencoded' };
  const check = response => {
    assert.equal(response.status, 200);
    assert.ok(response.text.includes(`<html lang="${lang === 'zh' ? 'zh-CN' : 'en'}"`));
    assert.ok(response.text.includes(local.site));
    assert.ok(!response.text.includes(d.site));
    if (lang === 'en') assert.doesNotMatch(response.text, /\p{Script=Han}/u);
  };
  assert.equal((await call('GET', url + '?lang=fr')).status, 400);
  const consent = await call('GET', invitation);
  check(consent);
  assert.ok(consent.text.includes(`name="lang" value="${lang}"`));
  const body = `token=${token}&lang=${lang}`;
  const post = data => call('POST', arena.proxied + '/consent', { headers: form, body: data });
  assert.equal((await post(body)).headers.location, new URL(invitation).pathname + '?lang=' + lang);
  assert.equal((await post(`token=${token}&lang=no&agree=yes`)).status, 400);
  const start = await post(body + '&agree=yes'), path = start.headers.location;
  assert.equal(start.headers['set-cookie'].length, 1);
  const cookie = start.headers['set-cookie'][0].split(';')[0];
  check(await call('GET', arena.proxied + path));
  const entered = await call('GET', arena.direct + path);
  const base = arena.direct + entered.headers.location.slice(0, -6);
  for (const page of ['/start', '/tasks/read', '/progress', '/withdraw']) {
    const response = await call('GET', base + page);
    check(response);
    if (page === '/tasks/read') assert.ok(response.text.includes(local.articleTitle));
  }
  check(await call('GET', url, { headers: { cookie } }));
  const out = join(arena.dir, 'language-export');
  arena.cli('export', '--run', 'r_language', '--out', out);
  const row = JSON.parse(readFileSync(join(out, 'sessions.jsonl'), 'utf8'));
  assert.deepEqual([row.lang, row.consent_lang, row.consent_version], [lang, lang, '4']);
  const deleted = await call('POST', base + '/withdraw', { headers: form, body: 'sure=yes' });
  check(deleted);
  assert.ok(deleted.text.includes(local.removedTitle));
});
