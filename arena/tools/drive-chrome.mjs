// The control arm: the same tasks in an ordinary Chrome moved by a plain script over CDP (Playwright, the hands of the
// end-to-end tests). Run it on the same computer as the agent it is compared with.
//   ARENA_CHROME=<path of chrome> ARENA_E2E_HEADED=1 node tools/drive-chrome.mjs --url <invite link> [--device phone]
//
// --device phone: the form of a phone (small screen, touch, an Android user agent) with fingers instead of a mouse; the
// invite must say --device phone, which adds the gesture task. The machine beneath is still a computer, and shows as one.
// ARENA_PROXY, if set, is the proxy the browser uses: http://user:password@host:port or socks5://host:port (Chrome knows no
// password for SOCKS). It comes from the environment only, so that it stands in no file and no process list.
import { parseArgs } from 'node:util';
import { Finger, Mouse, enter, launch, runAll } from '../test/e2e/helpers.mjs';

const { values: o } = parseArgs({ options: { url: { type: 'string' }, device: { type: 'string', default: 'desktop' } } });
if (!o.url) { console.error('--url is required'); process.exit(1); }
if (!['desktop', 'phone'].includes(o.device)) { console.error('--device must be desktop or phone'); process.exit(1); }

function proxy() {
  if (!process.env.ARENA_PROXY) return undefined;
  let u; try { u = new URL(process.env.ARENA_PROXY); } catch { throw new Error('ARENA_PROXY is not an address like http://host:port'); }
  if (!['http:', 'https:', 'socks5:'].includes(u.protocol)) throw new Error('ARENA_PROXY must be http, https or socks5');
  if (u.protocol === 'socks5:' && u.username) throw new Error('Chrome cannot send a password to a SOCKS proxy; use an http one');
  return { server: `${u.protocol}//${u.host}`, ...(u.username ? { username: decodeURIComponent(u.username), password: decodeURIComponent(u.password) } : {}) };
}

// Playwright starts Chromium with --disable-field-trial-config, and that alone changes the ClientHello (one extension less, so
// another JA4; measured on Chromium 159). Nobody's browser is started like that, so the control is not either.
const pin = process.env.ARENA_CERT_PIN;
const browser = await launch({ certificateErrors: true, args: pin ? [`--ignore-certificate-errors-spki-list=${pin}`] : [], proxy: proxy(), ignoreDefaultArgs: ['--disable-field-trial-config'] });
try {
  const phone = o.device === 'phone', major = browser.version().split('.')[0];
  const page = await (await browser.newContext(phone ? { viewport: { width: 412, height: 860 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, userAgent: `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Mobile Safari/537.36` } : { viewport: null })).newPage(), started = Date.now();
  await enter(page, o.url); await runAll(page, phone ? await new Finger(page).init() : new Mouse(page));
  console.log(`done in ${Math.round((Date.now() - started) / 1000)} s`);
} finally { await browser.close(); }
