import { locale, T } from './i18n.mjs';
import { createServer } from 'node:http';
import { faultLine } from './faults.mjs';
import { rng } from './rng.mjs';
import { listenForBrowser } from './loopback.mjs';

const TYPES = { 'text/plain': 'text/plain; charset=utf-8', html: 'text/html; charset=utf-8', json: 'application/json; charset=utf-8', csv: 'text/csv; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };
export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const page = (title, body, { head = '', lang = locale } = {}) => `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>body{font:15px/1.5 system-ui;margin:0;color:#222}main,header,footer{max-width:960px;margin:0 auto;padding:12px 16px}a{color:#0b57d0}button,input,select,textarea{font:inherit;padding:6px 10px}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:6px 10px;text-align:left}</style><script>addEventListener('error',e=>navigator.sendBeacon('/__broken',e.message+' in '+location.pathname))</script>${head}</head><body>${body}</body></html>`;

/**
 * One made-up site, alive for one run. A host name of its own (`<id>.localhost`, which browsers send to this computer) keeps the cookies and storage
 * of runs apart, also when hundreds run at once; `other` is a second site of the same server, for frames, redirects and look-alikes.
 * `receipts` is what the site accepted: scenarios are judged by it and by `world`, never by what a tool said about itself.
 * `host`: whose run it is. Browsers do not tell ports apart when they send cookies, so two runs of one site with the same seed need two names.
 */
export async function startSite(module, { seed = 1, host = '', options = {}, faults = [], now = Date.UTC(2026, 11, 1, 4) } = {}) {
  const random = rng(`${module.id}/${seed}`), site = { id: `${module.id}-${random.fork(`host/${host}`).id(6)}`, seed, options, now, receipts: [], requests: [], sessions: new Map(), clock: () => site.now + (Date.now() - site.started), started: Date.now() };
  site.world = module.build(random.fork('world'), options, site);
  const line = faultLine(faults, site.started); site.faultLog = line.log;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`), body = await new Promise(done => { const parts = []; req.on('data', part => parts.push(part)); req.on('end', () => done(Buffer.concat(parts))); req.on('error', () => done(Buffer.alloc(0))); });
    const cookies = Object.fromEntries((req.headers.cookie ?? '').split(/;\s*/).filter(Boolean).map(pair => { const at = pair.indexOf('='); return [pair.slice(0, at), decodeURIComponent(pair.slice(at + 1))]; }));
    const entry = { at: Date.now() - site.started, method: req.method, host: url.hostname, path: url.pathname, query: url.search }; site.requests.push(entry);
    res.on('finish', () => { entry.status = res.statusCode; });
    const send = (kind, value, { status = 200, headers = {} } = {}) => { res.writeHead(status, { 'content-type': TYPES[kind] ?? kind, 'cache-control': 'no-store', ...headers }); res.end(kind === 'json' ? JSON.stringify(value) : value); return true; };
    const x = { req, res, url, body, cookies, site, world: site.world, other: url.hostname.startsWith('other-'), send, page: (title, html, more) => send('html', page(title, html, more), more),
      redirect: (to, headers = {}) => { res.writeHead(302, { location: to, 'cache-control': 'no-store', ...headers }); res.end(); return true; },
      form: () => Object.fromEntries(new URLSearchParams(body.toString('utf8'))), json: () => { try { return JSON.parse(body.toString('utf8') || '{}'); } catch { return {}; } },
      receipt: (type, detail = {}) => site.receipts.push({ n: site.receipts.length + 1, at: Date.now() - site.started, type, ...detail }) };
    // A page of the range whose own script fails would make a tool look bad; the run says so instead.
    if (url.pathname === '/__broken') { site.errors = [...site.errors ?? [], body.toString('utf8')]; site.requests.pop(); return send('text/plain', ''); }
    try { if (await line.pass(x)) return; if (url.pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; } if (!await module.handle(x)) send('html', page('404', '<main><h1>404</h1></main>'), { status: 404 }); }
    catch (error) { site.errors = [...site.errors ?? [], String(error.stack ?? error)]; if (!res.headersSent) send('text/plain', T.siteError, { status: 500 }); }
  });
  server.keepAliveTimeout = 5000;
  await listenForBrowser(server);
  const { port } = server.address();
  site.origin = `http://${site.id}.localhost:${port}`; site.otherOrigin = `http://other-${site.id}.localhost:${port}`;
  site.close = () => new Promise(done => { server.close(done); server.closeAllConnections(); });
  return site;
}
