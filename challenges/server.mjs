// The challenge range as a site of its own on this computer: a gallery, one challenge at a time, and a form that needs a token.
//   node server.mjs [--port 9760] [--log out/challenges.jsonl] [--epoch-days 0] [--needs right,fresh,...] [--lang en]
//   node server.mjs --study out/people [--each 20] [--set out/set1] [--hosts name.example]   people take part at /study, on the
//     questions of a frozen set if there is one; `node people.mjs out/people` counts
//   node server.mjs --set out/set1 --visits out/agents [--within 900]    agents that have a browser of their own: /visits?as=<name>
//     lists the addresses of the questions that <name> has not answered; `node set.mjs score --set out/set1 --visits out/agents`
import { createServer } from 'node:http';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { FAMILIES, GROUPS, LEVELS, SKILLS } from './src/families.mjs';
import { Gate, LAYERS } from './src/gate.mjs';
import { PLANS, Route, epochAt } from './src/policy.mjs';
import { CONSENT, People } from './src/people.mjs';
import { digest, given, open as openSet, visits as visited } from './src/set.mjs';
import { words } from './src/words.mjs';

const here = file => readFileSync(new URL(file, import.meta.url)), TYPES = { png: 'image/png', wav: 'audio/wav' };
const STATIC = new Map([['/client.js', ['text/javascript', here('public/client.js')]], ['/style.css', ['text/css', here('public/style.css')]], ['/gallery.js', ['text/javascript', here('public/gallery.js')]], ['/study.js', ['text/javascript', here('public/study.js')]], ['/elsewhere.js', ['text/javascript', here('public/elsewhere.js')]]]);
/** Paths a family brings along: an issuer, an inbox, a second device. */
const OWN = new Map([...FAMILIES.values()].flatMap(f => Object.entries(f.routes ?? {})));
// An answer with its trace: minutes of movement are some hundred kilobytes. More than this is not an answer, and would fill the memory of the computer the range runs on.
const LARGEST = 4 << 20;

export function challengeSite({ lang = 'en', log = () => {}, epochDays = 0, clock = Date.now, gate: settings = {}, study = null, visits = null, hosts = [] } = {}) {
  const gate = new Gate({ clock, log, ...settings }), visitors = new Map(), orders = [];
  // People are asked one question at a time, answer once, and are never turned away for how they moved: that is what is measured.
  const people = study && new People(study.folder, { ...study, clock }), asked = new Map(), calm = study && new Gate({ clock, log: () => {}, needs: ['known', 'owner', 'fresh', 'once', 'form', 'right'], tries: 1 });
  // Agents with a browser of their own, on the questions of a set. An address names a question by its digest: the seed would be the key.
  const NAME = /^[\w.-]{1,60}$/, questions = new Map(visits?.questions.map(q => [q.id, q])), open = new Map(), place = (as, q) => [q.family, q.level, q.seed, q.epoch, `own:${as}`, visits.lang].join('|');
  if (visits) mkdirSync(visits.folder, { recursive: true });
  const write = row => { open.set(row.key, row); appendFileSync(join(visits.folder, 'results.jsonl'), `${JSON.stringify(row)}\n`); }, been = as => new Set(visited(visits.folder).filter(r => r.how === `own:${as}`).map(r => r.key));
  const page = (T, title, main, script) => `<!doctype html><html lang="${T.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/style.css"></head><body>${main}<script type="module" src="${script}"></script></body></html>`;
  const publicView = (row, T) => {
    const { made } = row, src = o => (o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, k === 'src' ? `/a/${row.id}/${v}` : src(v)])) : Array.isArray(o) ? o.map(src) : o), family = FAMILIES.get(made.family);
    return { id: row.id, family: made.family, mode: made.mode, level: made.level, epoch: made.epoch, ask: T.ask(made.ask), view: src(made.view), until: row.until - clock(), instead: family.instead, insteadSenses: FAMILIES.get(family.instead)?.senses ?? [], senses: family.senses };
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://range'), send = (status, type, body, headers = {}) => { res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; frame-ancestors 'none'", 'x-content-type-options': 'nosniff', ...headers }); res.end(body); }, json = (value, status = 200) => send(status, 'application/json', JSON.stringify(value));
    if (!/^(127\.0\.0\.1|localhost|[\w-]+\.localhost)(:\d+)?$/.test(req.headers.host ?? '') && !hosts.includes(req.headers.host)) return send(403, 'text/plain', 'This range answers on this computer only.');
    const cookie = /(?:^|; )visitor=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1], visitor = cookie ?? randomBytes(12).toString('base64url'), fresh = cookie ? {} : { 'set-cookie': `visitor=${visitor}; Path=/; HttpOnly; SameSite=Strict` };
    const T = words(url.searchParams.get('lang') ?? visitors.get(visitor)?.lang ?? lang);
    try {
      let body = {};
      if (req.method === 'POST') { let size = 0; const parts = []; for await (const part of req) { size += part.length; if (size > LARGEST) return json({ error: 'too large' }, 413); parts.push(part); } body = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); }
      const path = url.pathname;
      if (STATIC.has(path)) { const [type, bytes] = STATIC.get(path); return send(200, type, bytes); }
      if (path.startsWith('/a/')) { const [, , id, name] = path.split('/'), asset = (gate.get(id) ?? calm?.get(id))?.made.assets[name]; if (!asset) return send(404, 'text/plain', 'gone'); const kind = asset.subarray(0, 4).toString('latin1') === 'RIFF' ? 'wav' : 'png'; res.writeHead(200, { 'content-type': TYPES[kind], 'content-length': asset.length, 'cache-control': 'no-store' }); return res.end(asset); }
      if (path === '/') return send(200, 'text/html', page(T, T.title, `<main id="gallery" class="wide"></main>`, '/gallery.js'), fresh);
      if (path === '/list') return json({ words: T.page, groups: GROUPS.map(g => ({ id: g, name: T.group(g) })), levels: LEVELS, plans: Object.keys(PLANS), layers: LAYERS, skills: SKILLS, families: [...FAMILIES.values()].map(f => ({ id: f.id, name: T.family(f.id), group: f.group, mode: f.mode, skills: f.skills, senses: f.senses, instead: f.instead, like: f.like })) });
      if (people && path === '/study') return send(200, 'text/html', page(T, T.page['study.title'], '<main id="study"></main>', '/study.js'), fresh);
      if (people && path === '/study/join') { visitors.set(visitor, { lang: T.id }); return json({ who: people.join({ ...body, consent: body.consent }).who }); }
      if (people && path.startsWith('/study/')) {
        const p = people.person(body.who); if (!p) return json({ error: 'nobody by that code' }, 404);
        if (path === '/study/next') { const i = p.plan.findIndex((_, n) => !p.done.some(d => d.i === n)); return json(i < 0 ? { done: true } : { i, of: p.plan.length }); }
        if (path === '/study/skip') { people.trial(body.who, body.i, { outcome: 'skipped' }); return json({}); }
        if (path === '/study/effort') { people.effort(body.who, body.i, body.effort); return json({}); }
        if (path === '/study/withdraw') { people.withdraw(body.who); return json({}); }
      }
      if (people && path === '/ask' && body.study) {
        const p = people.person(body.study), i = p?.plan.findIndex((_, n) => !p.done.some(d => d.i === n)) ?? -1; if (i < 0) return json({ error: 'nothing left' }, 409);
        const { id: item, digest: want, ...q } = p.plan[i], row = calm.ask({ session: visitor, epoch: p.epoch, ...q, lang: p.lang });
        if (item && digest(given(row.made, words(p.lang).ask(row.made.ask))) !== want) throw new Error(`${q.family} has changed since the set was frozen`);
        asked.set(row.id, { who: body.study, i }); return json({ words: words(p.lang).page, ...publicView(row, words(p.lang)) });
      }
      if (people && asked.has(body.id) && path === '/shown') { calm.shown(body.id); return json({}); }
      if (people && asked.has(body.id) && path === '/answer') { const of = asked.get(body.id), got = calm.answer({ ...body, session: visitor }); asked.delete(body.id); people.trial(of.who, of.i, { outcome: got.layers.fresh === false ? 'late' : 'answered', right: got.right, off: got.off, took: got.took, pointer: body.pointer, trace: body.trace }); return json({ open: true, token: null, next: null }); }
      if (visits && ['/visits', '/visit'].includes(path)) {
        const as = url.searchParams.get('as') ?? ''; if (!NAME.test(as)) return json({ error: 'say who comes: ?as=<name>' }, 400); const done = been(as);
        if (path === '/visits') { const left = visits.questions.filter(q => !done.has(place(as, q))); return json({ of: visits.questions.length, left: left.map(q => `/visit?as=${as}&item=${q.id}`) }); }
        const q = questions.get(url.searchParams.get('item')); if (!q) return json({ error: 'no such question' }, 404); if (done.has(place(as, q))) return json({ error: 'answered already: the first answer counts' }, 409);
        visitors.set(visitor, { lang: visits.lang, route: new Route({ family: q.family, level: q.level, seed: q.seed }), seed: q.seed, epoch: q.epoch, n: 0, own: { as, q, agent: req.headers['user-agent'] ?? null } }); return send(200, 'text/html', page(words(visits.lang), words(visits.lang).page.formTitle, `<main id="form"></main>`, '/client.js'), fresh);
      }
      // One form, one gate, one thing that gets done. ?family=&level=&seed=&epoch=&plan=
      if (path === '/form') { visitors.set(visitor, { lang: T.id, route: new Route({ plan: url.searchParams.get('plan') ?? 'fixed', family: url.searchParams.get('family') ?? 'read-letters', level: Number(url.searchParams.get('level') ?? 1), seed: url.searchParams.get('seed') ?? visitor }), seed: url.searchParams.get('seed'), epoch: url.searchParams.get('epoch'), n: 0 }); return send(200, 'text/html', page(T, T.page.formTitle, `<main id="form"></main>`, '/client.js'), fresh); }
      if (path === '/ask') {
        const v = visitors.get(visitor); if (!v) return json({ error: 'start again' }, 409);
        if (v.own) { // The same question however often the page is loaded, until it is answered. Another one is another address.
          const { as, q } = v.own; if (been(as).has(place(as, q))) return json({ error: 'answered already' }, 409); if (body.again || body.instead) return json({ error: 'this visit has one question' }, 409);
          const row = gate.ask({ session: visitor, action: 'send', family: q.family, level: q.level, seed: q.seed, epoch: q.epoch, lang: T.id }); if (digest(given(row.made, T.ask(row.made.ask))) !== q.digest) throw new Error(`${q.family} has changed since the set was frozen`);
          v.asked = row.id; return json({ words: T.page, ...publicView(row, T), only: true });
        }
        const wanted = body.instead && FAMILIES.has(body.instead) ? { family: body.instead, level: v.route.now?.level ?? 1 } : body.again && v.route.now ? v.route.now : v.route.next(); if (body.instead) v.route.now = wanted;
        const row = gate.ask({ session: visitor, action: body.action ?? 'send', ...wanted, seed: v.seed === null ? undefined : `${v.seed}${v.n ? `/${v.n}` : ''}`, epoch: v.epoch === null ? epochAt(clock(), epochDays) : Number(v.epoch), lang: T.id, after: body.instead ? 'other sense' : v.n ? 'closed gate' : null }); v.n++;
        return json({ words: T.page, ...publicView(row, T) });
      }
      if (path === '/shown') { gate.shown(body.id); return json({}); }
      if (path === '/answer') {
        const v = visitors.get(visitor), first = v?.own && body.id === v.asked && !been(v.own.as).has(place(v.own.as, v.own.q)), result = gate.answer({ ...body, session: visitor }); v?.route.done(result.open);
        if (first) { const { as, q, agent } = v.own; write({ key: place(as, q), family: q.family, level: q.level, seed: q.seed, epoch: q.epoch, how: `own:${as}`, touch: body.pointer === 'touch', lang: visits.lang, browser: agent, at: new Date(clock()).toISOString(), open: result.open, right: result.right, closedBy: result.closedBy, layers: result.layers, off: result.off, took: result.took, motion: { name: 'own', ...result.motion }, events: body.trace?.length ?? 0, sent: false }); }
        return json({ open: result.open, token: result.token, next: v?.own ? 'nothing' : result.next });
      }
      if (path === '/send') { const got = gate.redeem({ token: body.token, session: visitor, action: 'send' }); if (got.ok) { const v = visitors.get(visitor), row = v?.own && open.get(place(v.own.as, v.own.q)); if (row?.open) write({ ...row, sent: true }); orders.push({ at: clock(), text: String(body.text ?? '') }); return json({ ok: true, receipt: orders.length }); } return json({ ok: false }, 403); }
      // A path of a family gives a value as JSON, or the name and script of a page.
      if (OWN.has(path)) { const got = await OWN.get(path)({ method: req.method, body, now: clock(), T, rows: gate.of(visitor) }); return got.script ? send(200, 'text/html', page(T, T.page[`${got.page}Title`], `<main id="${got.page}"></main>`, got.script)) : json(got.value, got.status); }
      return send(404, 'text/plain', 'not here');
    } catch (error) { if (error instanceof RangeError) return json({ error: error.message }, 400); log({ type: 'broken', at: clock(), path: url.pathname, error: String(error.stack ?? error) }); return json({ error: 'broken' }, 500); }
  });
  return { server, gate, orders, listen: port => new Promise(done => server.listen(port, '127.0.0.1', () => done(`http://127.0.0.1:${server.address().port}`))), close: () => new Promise(done => { server.close(done); server.closeAllConnections(); }) };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { values: o } = parseArgs({ options: { port: { type: 'string', default: '9760' }, log: { type: 'string' }, 'epoch-days': { type: 'string', default: '0' }, needs: { type: 'string' }, lang: { type: 'string', default: process.env.RANGE_LANG ?? 'en' }, study: { type: 'string' }, each: { type: 'string', default: '20' }, set: { type: 'string' }, visits: { type: 'string' }, within: { type: 'string' }, hosts: { type: 'string' } } });
  if (o.visits && !o.set) throw new RangeError('--visits needs the questions of a --set');
  if (o.log) mkdirSync(dirname(resolve(o.log)), { recursive: true });
  const set = o.set ? openSet(resolve(o.set)) : null, questions = set?.items.map(({ id, digest, family, level, epoch }) => ({ id, digest, family, level, epoch, seed: set.key.get(id).seed })) ?? null; if (set) o.lang = set.manifest.lang;
  const site = challengeSite({ lang: o.lang, epochDays: Number(o['epoch-days']), study: o.study ? { folder: resolve(o.study), each: Number(o.each), questions, lang: set?.manifest.lang ?? null } : null, visits: o.visits ? { folder: resolve(o.visits), questions, lang: set.manifest.lang } : null, hosts: o.hosts?.split(',') ?? [], gate: { ...(o.needs ? { needs: o.needs.split(',') } : {}), ...(o.within || o.visits ? { answerWithin: 1000 * Number(o.within ?? 900) } : {}) }, log: o.log ? row => appendFileSync(o.log, `${JSON.stringify(row)}\n`) : undefined });
  console.log(await site.listen(Number(o.port)));
}
