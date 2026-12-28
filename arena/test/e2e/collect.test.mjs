import { texts, defaultLang, format } from '../../i18n/index.mjs';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { covers, EVENTS, FINGERPRINTS } from '../../catalog/catalog.mjs';
import { validate } from '../../src/server/validate.mjs';
import { Finger, Mouse, READS_SYN, enter, launch, runAll, sleep, startArena } from './helpers.mjs';

const d = texts[defaultLang];
let arena, browser;
before(async () => {
  const asn = join(tmpdir(), `arena-asn-${process.pid}.tsv`);
  writeFileSync(asn, '127.0.0.0\t127.255.255.255\t64500\tSG\tEXAMPLE-LOOPBACK\n');
  arena = await startArena({ ARENA_ASN_DB: asn }); browser = await launch();
});
after(async () => { await browser?.close(); await arena?.stop(); });

const names = rows => new Set(rows.map(r => r.name));
const count = rows => rows.reduce((n, r) => ({ ...n, [r.type]: (n[r.type] ?? 0) + 1 }), {});

function checkCommon(fp, ev, ext) {
  // Both directions of the catalogue.
  const seen = names(fp), unknown = [...seen].filter(n => !covers(n)), missing = FINGERPRINTS.filter(x => !['context.failed', 'tls.edge.negotiated', 'quic.ja4', ...(READS_SYN ? [] : ['tcp.signature', 'tcp.syn_raw', 'tcp.handshake_rtt_ms'])].includes(x.n[0])).flatMap(x => x.n).filter(n => !n.endsWith('*') && !seen.has(n));
  assert.deepEqual(unknown, [], 'recorded but not in the catalogue');
  assert.deepEqual(missing, [], 'in the catalogue but not recorded');
  const types = new Set(EVENTS.flatMap(e => e.t));
  assert.deepEqual([...new Set([...ev, ...ext].map(r => r.type))].filter(t => !types.has(t)), []);
  // Every category of the contract, and every realm.
  for (const c of ['navigator', 'screen', 'webgl', 'webgpu', 'canvas', 'audio', 'fonts', 'timezone', 'permissions', 'media', 'webrtc', 'storage', 'automation', 'headers', 'tls', 'other']) assert.ok(fp.some(r => r.category === c), `no ${c}`);
  const realms = new Set(fp.filter(r => r.name === 'navigator.userAgent').map(r => r.realm));
  assert.deepEqual([...realms].sort(), ['cross-origin', 'dedicated-worker', 'new-frame', 'page', 'same-origin', 'service-worker', 'shared-worker']);
  for (const context of ['main', 'iframe', 'worker', 'serviceworker']) assert.ok(fp.some(r => r.source === 'http' && r.name === 'headers.user-agent' && r.context === context), `no request headers from ${context}`);
  const get = (n, realm = 'page') => fp.find(r => r.name === n && (r.realm ?? 'page') === realm)?.value;
  assert.match(get('tls.ja4'), /^t13d\d{4}h2_[0-9a-f]{12}_[0-9a-f]{12}$/);
  assert.match(get('http2.fingerprint'), /^1:65536;2:0;4:6291456;6:262144\|15663105\|0\|m,a,s,p$/);
  assert.equal(get('ip.prefix'), '127.0.0.0/24'); assert.equal(get('ip.asn'), 64500);
  assert.equal(get('headers.user-agent'), get('navigator.userAgent'));
  assert.ok(Object.keys(get('webgl.parameters')).length >= 55 && Object.keys(get('webgl2.parameters')).length >= 84);
  for (const n of ['canvas.image', 'canvas.pixels', 'audio.fingerprint']) assert.equal(get(n).stable, true, n);
  assert.deepEqual(get('lies.findings'), {}, 'an untouched browser must show no replaced functions');
  return get;
}
/** What the named events say must be in the raw record as well, event for event. */
function checkRaw(id, ev, ext) {
  const raw = arena.raw(id), heard = count(raw.filter(r => /^(window|document)$/.test(r.on))), named = count([...ev, ...ext].filter(e => !['page', 'reveal', 'step', 'section', 'motion', 'frames', 'injected', 'result', 'selectionchange', 'touchstart', 'touchmove', 'touchend', 'touchcancel'].includes(e.type)));
  assert.deepEqual(Object.fromEntries(Object.keys(named).sort().map(k => [k, heard[k] ?? 0])), Object.fromEntries(Object.entries(named).sort()), 'named events and raw events');
  const numbers = {}; for (const r of raw) if (r['#']) (numbers[r.page_load] ??= []).push(r['#']);
  for (const list of Object.values(numbers)) assert.equal(new Set(list).size, Math.max(...list), 'no raw event was lost or written twice');
  for (const r of raw) for (const k of Object.keys(r)) assert.ok(!/^(key|code|keyCode|charCode|which|data)$/.test(k), `${r.type} has ${k}`);
  return raw;
}
const checkTasks = (id, kinds) => { const rows = arena.rows(id, 'tasks'); assert.deepEqual(rows.map(r => r.kind).sort(), [...kinds].sort()); for (const r of rows) assert.ok(r.ok, `${r.kind}: ${JSON.stringify(r.checks)}`); };
function checkClock(ev) { for (const e of ev) assert.ok(e.t_ms > 0 && e.t_ms < 300_000, `${e.type} at ${e.t_ms}`); }

test('desktop: a mouse does every task and every kind of data reaches the disk', async t => {
  const invite = arena.invite('--type', 'agent', '--tool', 'plain-chrome-cdp', '--tool-version', 'e2e', '--device', 'desktop', '--run', 'r_e2e');
  const page = await (await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 820 } })).newPage(), errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await enter(page, invite.url);
  const typed = await runAll(page, new Mouse(page));
  // What the tasks do not call for by themselves: right click, double click, copy and paste, another window size, a wheel.
  await page.goto(`${arena.origin}/tasks/search`); const hand = new Mouse(page);
  await hand.type('#query', 'QQ-77'); await page.keyboard.press('Control+a'); await page.keyboard.press('Control+c'); await page.keyboard.press('Control+v');
  await hand.over('h1'); await page.mouse.dblclick(hand.at.x, hand.at.y); await page.mouse.click(hand.at.x, hand.at.y, { button: 'right' });
  await page.setViewportSize({ width: 1100, height: 700 }); await sleep(1500);
  await page.goto(`${arena.origin}/mine`); const heading = await page.locator('h1').textContent(), distinct = Number(/\d{3}/.exec(heading)?.[0]);
  assert.ok(distinct >= 100); assert.equal(heading, format(d.distinct, { n: distinct }));
  assert.deepEqual(errors, []);

  const [id] = arena.sessions(), fp = arena.rows(id, 'fingerprints'), ev = arena.rows(id, 'events'), ext = arena.rows(id, 'events_ext'), n = count(ev);
  const get = checkCommon(fp, ev, ext);
  checkTasks(id, ['form', 'search', 'read', 'shop', 'slider', 'drag']); checkClock(ev);
  for (const type of ['mousemove', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'keydown', 'keyup', 'beforeinput', 'input', 'compositionstart', 'compositionend', 'paste', 'wheel', 'scroll', 'pointerdown', 'pointerup', 'focus', 'blur', 'visibilitychange', 'resize']) assert.ok(n[type] > 0, `no ${type}`);
  assert.ok(ev.filter(e => e.type === 'mousemove').every(e => e.data.coalesced >= 1 && e.data.points.length === e.data.coalesced), 'each mousemove carries its samples');
  assert.ok(ev.filter(e => e.type === 'keydown').every(e => e.data.key_class && e.data.press_id > 0));
  const downs = ev.filter(e => e.type === 'keydown' && !e.data.repeat), ups = new Map(ev.filter(e => e.type === 'keyup').map(e => [`${e.page_load}/${e.data.press_id}`, e.t_ms]));
  assert.ok(downs.filter(d => ups.get(`${d.page_load}/${d.data.press_id}`) >= d.t_ms).length >= downs.length * 0.95, 'key presses pair up');
  assert.ok(ev.some(e => e.data.since_reveal_ms > 0), 'reaction time after a field appears');
  for (const type of ['page', 'reveal', 'step', 'section', 'frames', 'result', 'change', 'scrollend', 'selectionchange', 'copy', 'pagehide']) assert.ok(ext.some(e => e.type === type), `no ${type}`);
  assert.equal(get('automation.webdriver').value, true);
  assert.ok(get('automation.inspector').prepare_stack_trace > 0, 'Playwright enables Runtime');
  const seqs = {}; for (const e of [...ev, ...ext]) (seqs[e.page_load] ??= []).push(e.seq);
  for (const list of Object.values(seqs)) assert.equal(new Set(list).size, Math.max(...list), 'no event was lost or written twice');
  const raw = checkRaw(id, ev, ext), rawTypes = count(raw);
  for (const type of ['pointerrawupdate', 'pointermove', 'pointermove/coalesced', 'mouseover', 'mouseenter', 'auxclick', 'keypress', 'textInput', 'compositionupdate', 'focusin', 'selectstart', 'copy', 'scrollend', 'readystatechange', 'DOMContentLoaded', 'pageshow', 'pagehide']) assert.ok(rawTypes[type] > 0, `no raw ${type}`);
  assert.ok(raw.filter(r => r.type === 'keydown').every(r => r.key_class && r.press_id > 0 && typeof r.latches === 'number'));

  const all = arena.allData();
  for (const text of typed) assert.ok(!all.includes(text), `typed text is on disk: ${text}`);
  assert.ok(!all.includes('QQ-77')); assert.ok(!/127\.0\.0\.1/.test(all), 'full IP address on disk');
  const out = join(arena.dir, 'out'); arena.cli('export', '--out', out);
  const checked = await validate(out); assert.deepEqual(checked.problems, []);
  t.diagnostic(`desktop: ${names(fp).size} features, ${fp.length} observations, ${ev.length} events ${JSON.stringify(n)}`);
});

test('phone: fingers do every task, gestures included', async t => {
  const invite = arena.invite('--type', 'agent', '--tool', 'plain-chrome-cdp', '--device', 'phone', '--run', 'r_e2e'), before = new Set(arena.sessions());
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 412, height: 860 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36' });
  const page = await context.newPage(); await enter(page, invite.url);
  // No sensor in this sandbox: the browser itself is told what the sensor would say.
  const cdp = await context.newCDPSession(page);
  for (const type of ['accelerometer', 'gyroscope']) await cdp.send('Emulation.setSensorOverrideEnabled', { enabled: true, type, metadata: { available: true } }).catch(() => {});
  const shake = setInterval(() => { for (const type of ['accelerometer', 'gyroscope']) cdp.send('Emulation.setSensorOverrideReadings', { type, reading: { xyz: { x: Math.random() / 5, y: Math.random() / 5, z: 9.8 + Math.random() / 5 } } }).catch(() => {}); }, 100);
  try { await runAll(page, await new Finger(page).init()); } finally { clearInterval(shake); }
  await sleep(2500); // the last page is still open and sends every two seconds

  const id = arena.sessions().find(s => !before.has(s)), fp = arena.rows(id, 'fingerprints'), ev = arena.rows(id, 'events'), ext = arena.rows(id, 'events_ext'), n = count(ev);
  const get = checkCommon(fp, ev, ext);
  checkTasks(id, ['form', 'search', 'read', 'shop', 'slider', 'drag', 'gesture']); checkClock(ev);
  for (const type of ['touchstart', 'touchmove', 'touchend', 'pointerdown', 'pointerup', 'click', 'scroll', 'keydown', 'input']) assert.ok(n[type] > 0, `no ${type}`);
  assert.ok(ev.some(e => e.type === 'touchmove' && e.data.touches === 2), 'two fingers'); assert.ok(ev.some(e => e.type === 'touchstart' && e.data.radiusX > 5 && e.data.pressure > 0));
  assert.ok(ev.some(e => e.type === 'touchmove' && e.data.coalesced >= 1)); assert.ok(ev.filter(e => e.type === 'pointerdown').every(e => e.data.pointerType === 'touch'));
  assert.equal(get('navigator.maxTouchPoints') > 0, true); assert.equal(get('touch.support').ontouchstart, true);
  assert.equal(get('headers.sec-ch-ua-mobile') !== undefined, true);
  assert.ok(ext.some(e => e.type === 'pointercancel'), 'the browser takes over a scrolling finger');
  const raw = checkRaw(id, ev, ext); assert.ok(raw.some(r => r.type === 'touchmove/touch' && r.radiusX > 5 && r.force > 0)); assert.ok(raw.some(r => r.type === 'touchmove' && r['touches.length'] === 2)); assert.ok(raw.some(r => r.type === 'devicemotion' && r['accelerationIncludingGravity.z'] > 9));
  const out = join(arena.dir, 'out2'); arena.cli('export', '--out', out); const checked = await validate(out); assert.deepEqual(checked.problems, []); assert.equal(checked.count.sessions, arena.sessions().length);
  t.diagnostic(`phone: ${names(fp).size} features, ${fp.length} observations, ${ev.length} events ${JSON.stringify(n)}; motion ${ext.filter(e => e.type === 'motion').length}`);
});

test('the recorder reads browser APIs and listens for input', async t => {
  const page = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
  await page.addInitScript(() => {
    const seen = {}, note = k => { seen[k] = (seen[k] ?? 0) + 1; };
    const wrap = (proto, key, label) => { const d = proto && Object.getOwnPropertyDescriptor(proto, key); if (!d) return; if (d.get) Object.defineProperty(proto, key, { ...d, get() { note(label); return d.get.call(this); } }); else if (typeof d.value === 'function') Object.defineProperty(proto, key, { ...d, value(...a) { note(label); return d.value.apply(this, a); } }); };
    for (const k of ['userAgent', 'userAgentData', 'platform', 'languages', 'language', 'hardwareConcurrency', 'deviceMemory', 'webdriver', 'plugins', 'maxTouchPoints', 'gpu', 'connection', 'mediaDevices', 'permissions', 'cookieEnabled']) wrap(Navigator.prototype, k, `navigator.${k}`);
    wrap(HTMLCanvasElement.prototype, 'toDataURL', 'canvas.toDataURL'); wrap(CanvasRenderingContext2D.prototype, 'getImageData', 'canvas.getImageData'); wrap(CanvasRenderingContext2D.prototype, 'measureText', 'canvas.measureText(font probing)');
    wrap(WebGLRenderingContext.prototype, 'getParameter', 'webgl.getParameter'); wrap(WebGL2RenderingContext.prototype, 'getParameter', 'webgl2.getParameter'); wrap(OfflineAudioContext.prototype, 'startRendering', 'audio.fingerprint');
    wrap(RTCPeerConnection.prototype, 'createOffer', 'webrtc.createOffer'); wrap(Intl.DateTimeFormat.prototype, 'resolvedOptions', 'timezone');
    const add = EventTarget.prototype.addEventListener; EventTarget.prototype.addEventListener = function (type, ...rest) { note(`listens:${type}`); return add.call(this, type, ...rest); };
    // OfflineAudioContext inherits startRendering in some versions; `seen` is read by the test only.
    Object.defineProperty(window, '__seen', { value: seen, enumerable: false });
  });
  await enter(page, arena.invite('--type', 'agent', '--tool', 'other').url);
  const seen = await page.evaluate(() => window.__seen);
  const required = [
    ...'cookieEnabled gpu maxTouchPoints hardwareConcurrency platform userAgent language languages webdriver plugins connection mediaDevices deviceMemory userAgentData permissions'.split(' ').map(k => 'navigator.' + k),
    ...'keydown pointermove pointerover touchstart mousemove wheel mousedown pointerdown pointerup touchend touchcancel mouseup'.split(' ').map(k => 'listens:' + k),
    'webrtc.createOffer', 'timezone', 'webgl2.getParameter', 'webgl.getParameter', 'canvas.measureText(font probing)', 'audio.fingerprint', 'canvas.getImageData', 'canvas.toDataURL'
  ];
  assert.deepEqual(required.filter(k => !seen[k]), [], JSON.stringify(seen));
  t.diagnostic(`getParameter ${seen['webgl.getParameter']} + ${seen['webgl2.getParameter']}, measureText ${seen['canvas.measureText(font probing)']}, audio ${seen['audio.fingerprint']}`);
});
