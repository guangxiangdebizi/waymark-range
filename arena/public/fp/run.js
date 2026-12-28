// Runs the collectors and sends what they found. The full set runs once per session, the automation set on every page.
(() => {
  'use strict';
  const { page } = ArenaRecorder, { within } = ArenaEnv;
  const toRow = (item, clock, phase) => ({ category: item.category, name: item.name, value: item.value, context: item.context, realm: item.realm, phase, t_ms: clock + item.t - page.epoch });

  async function send(rows, done) {
    for (let i = 0; i < rows.length || (done && i === 0); i += 80) {
      const last = i + 80 >= rows.length;
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await fetch(`${page.base}/c/fingerprints`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session: page.session, items: rows.slice(i, i + 80), done: done && last }) }).catch(() => null);
        if (res && (res.status < 500 || res.status === 507)) break;
        await new Promise(r => setTimeout(r, 500));
      }
    }
  }

  /** The surface of one realm on its way to the server; a realm that does not answer is left out. */
  const surfaceRow = (context, realm, phase = 'start') => r => (r?.parts ? { context, realm, phase, t_ms: r.clock + r.t - page.epoch, parts: r.parts } : null);
  const later = (job, ms = 30000) => within(Promise.resolve().then(job), ms).catch(() => null);
  const failed = (context, realm, err) => ({ items: [{ category: 'other', name: 'context.failed', value: String(err?.message ?? err).slice(0, 160), context, realm, t: performance.now() }], clock: performance.timeOrigin });
  const isolate = (context, realm, job) => within(job(), 12000).catch(err => failed(context, realm, err));

  const viaFrame = (origin, realm, base = '', query = '') => new Promise((ok, no) => {
    const frame = document.createElement('iframe'); frame.dataset.arena = 'probe'; frame.title = ''; frame.style.cssText = 'position:absolute;left:-9999px;width:300px;height:150px';
    const hear = e => {
      if (e.source !== frame.contentWindow || e.origin !== origin) return;
      if (e.data?.arena === 'ready') frame.contentWindow.postMessage({ arena: 'collect', realm }, origin);
      else if (e.data?.arena === 'frame') ok({ ...e.data, surface: () => new Promise(done => { answered = done; frame.contentWindow.postMessage({ arena: 'surface' }, origin); }), close: () => { removeEventListener('message', hear); frame.remove(); } });
      else if (e.data?.arena === 'surface') answered?.(e.data);
    };
    let answered = null;
    addEventListener('message', hear);
    setTimeout(() => no(new Error('the frame did not answer')), 10000);
    frame.src = `${origin}${base}/frame${query}`; document.body.append(frame);
  });
  /**
   * An empty frame read in the same task that makes it. A page script that patches frames when they load comes too late
   * here; a script that a DevTools client adds to every new document does not (measured on Chromium 159).
   */
  async function newFrame() {
    const frame = document.createElement('iframe'); frame.dataset.arena = 'probe'; frame.style.display = 'none'; document.body.append(frame);
    const items = await ArenaEnv.collect(frame.contentWindow, 'iframe', 'new-frame', { quick: true });
    frame.remove();
    return { items, clock: performance.timeOrigin };
  }
  /** The surface of an empty frame, again in the task that makes it, and what its functions say about those of this page. */
  async function newFrameSurface() {
    const frame = document.createElement('iframe'); frame.dataset.arena = 'probe'; frame.style.display = 'none'; document.body.append(frame);
    const win = frame.contentWindow, at = () => ({ t: performance.now(), clock: performance.timeOrigin });
    const own = ArenaSurface.collect(win, { quick: true }), seen = ArenaSurface.collect(window, { quick: true, sourceOf: win.Function.prototype.toString });
    const rows = [surfaceRow('iframe', 'new-frame')({ parts: await own, ...at() })], { parts } = { parts: await seen };
    // Only the shape says anything new; where nothing was replaced its parts are those of the page, which cost nothing.
    rows.push(surfaceRow('main', 'page', 'by-new-frame')({ parts: Object.fromEntries(Object.entries(parts).filter(([k]) => k.startsWith('shape/'))), ...at() }));
    frame.remove();
    return rows;
  }
  /** A worker says its named values by itself and the surface when it is asked. `port` is the worker, or the shared worker's port. */
  const heardFrom = (port, close, worker) => new Promise((ok, no) => {
    let next = null;
    port.onmessage = ({ data }) => { if (data.items) ok({ ...data, surface: () => new Promise(done => { next = done; port.postMessage('surface'); }), close }); else next?.(data); };
    worker.onerror = e => no(new Error(e.message || 'worker error'));
  });
  const dedicated = () => { const w = new Worker('/s/fp/worker.js'); return heardFrom(w, () => w.terminate(), w); };
  const shared = async () => { if (typeof SharedWorker !== 'function') throw new Error('no SharedWorker'); const w = new SharedWorker('/s/fp/worker.js'); return heardFrom(w.port, () => w.port.close(), w); };
  async function service() {
    if (!navigator.serviceWorker) throw new Error('no service worker');
    const reg = await navigator.serviceWorker.register('/sw.js');
    // Not navigator.serviceWorker.ready: asked for before there was a worker, it never comes when a registration is taken up again
    // that an older tab still held (Chrome 159).
    const worker = reg.installing ?? reg.waiting ?? reg.active;
    if (worker.state !== 'activated') await new Promise((ok, no) => { const look = () => { if (worker.state === 'activated') ok(); else if (worker.state === 'redundant') no(new Error('service worker was replaced')); }; worker.addEventListener('statechange', look); look(); });
    const ask = what => new Promise((ok, no) => { const ch = new MessageChannel(); ch.port1.onmessage = e => ok(e.data); worker.postMessage(what, [ch.port2]); setTimeout(() => no(new Error('service worker did not answer')), 9000); });
    return { ...await ask('collect'), surface: () => ask('surface'), close: () => reg.unregister() };
  }

  /**
   * One request of every other kind a page can make. What matters is on the server: which headers each kind carries and in
   * which order, its priority, and for the WebSocket a connection of its own that offers HTTP/1.1 only.
   */
  async function requests() {
    const at = kind => `${page.base}/c/probe/${kind}`, settle = (target, on, off, ms = 3000) => new Promise(r => { target[on] = target[off] = r; setTimeout(r, ms); });
    const hidden = (tag, set) => { const el = document.createElement(tag); el.dataset.arena = 'probe'; Object.assign(el, set); return el; };
    const jobs = {
      xhr: () => { const x = new XMLHttpRequest(); x.open('GET', at('xhr')); const done = settle(x, 'onload', 'onerror'); x.send(); return done; },
      beacon: () => navigator.sendBeacon?.(at('beacon'), new Blob(['{}'], { type: 'text/plain' })),
      image: () => { const i = new Image(), done = settle(i, 'onload', 'onerror'); i.src = at('image'); return done; },
      font: () => new FontFace('arena-probe', `url(${at('font')})`).load(),
      video: () => { const v = hidden('video', { preload: 'metadata', muted: true }), done = settle(v, 'onloadedmetadata', 'onerror'); v.src = at('video'); return done; },
      module: () => { const m = hidden('script', { type: 'module', src: at('module') }), done = settle(m, 'onload', 'onerror'); document.head.append(m); return done.then(() => m.remove()); },
      prefetch: () => { const l = hidden('link', { rel: 'prefetch', href: at('prefetch') }), done = settle(l, 'onload', 'onerror', 1500); document.head.append(l); return done.then(() => l.remove()); },
      stream: () => { const s = new EventSource(at('stream')); return settle(s, 'onmessage', 'onerror').then(() => s.close()); },
      socket: () => { const s = new WebSocket(`wss://${location.host}${at('socket')}`); return settle(s, 'onopen', 'onerror').then(() => s.close()); },
      // Without cookies, so on a new connection: that is where a browser that has been told of HTTP/3 tries it.
      quic: () => page.quic && new Promise(r => setTimeout(r, 300)).then(() => fetch('/ping', { credentials: 'omit', cache: 'no-store' }))
    };
    await Promise.all(Object.values(jobs).map(job => within((async () => job())(), 4000).catch(() => {})));
  }

  /** Every realm once, with its named values. What a frame or worker still has to tell comes from `surface()`. */
  const everywhere = () => [
    isolate('iframe', 'new-frame', newFrame), isolate('iframe', 'same-origin', () => viaFrame(location.origin, 'same-origin', page.base)), isolate('iframe', 'cross-origin', () => viaFrame(page.frame_origin, 'cross-origin', '', page.frame_key ? `?k=${page.frame_key}` : '')),
    isolate('worker', 'dedicated-worker', dedicated), isolate('worker', 'shared-worker', shared), isolate('serviceworker', 'service-worker', service)
  ];
  /** The surface of all realms, side by side: most of the time goes by in waiting for answers. */
  async function surfaces([, sameOrigin, crossOrigin, worker, sharedWorker, serviceWorker]) {
    const from = (context, realm, r) => (r.surface ? later(r.surface).then(surfaceRow(context, realm)).finally(r.close) : null);
    // What was listened to belongs to the page's part: without that, an event that never came says nothing.
    const own = () => later(() => ArenaSurface.collect(window)).then(parts => parts && surfaceRow('main', 'page')({ parts: { ...parts, events: JSON.stringify(ArenaRaw.heard) }, t: performance.now(), clock: performance.timeOrigin }));
    const rows = await Promise.all([
      later(newFrameSurface), own(), from('iframe', 'same-origin', sameOrigin), from('iframe', 'cross-origin', crossOrigin),
      from('worker', 'dedicated-worker', worker), from('worker', 'shared-worker', sharedWorker), from('serviceworker', 'service-worker', serviceWorker)
    ]);
    return rows.flat();
  }

  const alone = (name, value) => ({ items: [{ category: 'storage', name, value, context: 'main', realm: 'page', t: performance.now() }], clock: performance.timeOrigin });

  async function full() {
    // First of all, before anything here stores something: what an earlier visit has left (marks.js).
    const kept = window.ArenaMarks ? [alone('marks.found', await within(ArenaMarks.look(page.session), 4000).catch(e => ({ throws: String(e?.message ?? e).slice(0, 80) })))] : [];
    // Tamper checks come first, on a page that nothing of ours has touched yet.
    const lies = { items: ArenaLies.collect(), clock: performance.timeOrigin }, here = items => ({ items, clock: performance.timeOrigin });
    if (page.surface) ArenaSurface.begin(window);
    const realms = everywhere(), sections = await Promise.all([ArenaEnv.collect(window, 'main', 'page').then(here), ...realms, ArenaAutomation.collect(true).then(here)]);
    await requests();
    // After the timings above, which it would disturb. Its quick part runs at once; the surface uses the seconds in which it
    // waits for slow answers, so that the named values are read under the conditions they always were.
    const main = ArenaMain.collect(page).then(here), others = sections.slice(1, 7);
    const surface = page.surface ? surfaces(others) : others.forEach(r => r.close?.());
    return { rows: [...kept, lies, ...sections, await main].flatMap(s => s.items.map(i => toRow(i, s.clock, 'start'))), surface };
  }

  const ready = () => { const go = document.getElementById('go'), state = document.getElementById('fp-state'); go?.removeAttribute('aria-disabled'); if (state) state.textContent = ''; document.documentElement.dataset.arenaReady = 'yes'; };
  async function run() {
    document.getElementById('go')?.addEventListener('click', e => { if (e.currentTarget.getAttribute('aria-disabled') === 'true') e.preventDefault(); });
    const giveUp = setTimeout(ready, 25000); // never lock anybody out because one probe hangs
    try {
      if (page.fingerprint) {
        const { rows, surface } = await full(), sent = surface?.then(ArenaSend.surface).catch(err => console.warn('surface not sent', err));
        // Nobody waits long for the rest: what does not arrive now is read again at the next visit to this page.
        await send(rows, true); await Promise.race([sent, new Promise(r => setTimeout(r, 5000))]);
        // Here nothing else runs any more. Somebody quick leaves this page at once, so the first round is not left for later.
        if (window.ArenaMarks) { const left = await within(ArenaMarks.leave(page.keep_days), 4000).catch(() => null); if (left) await send([alone('marks.left', left)].flatMap(s => s.items.map(i => toRow(i, s.clock, 'start'))), false); }
        if (window.ArenaTiming) await within(ArenaTiming.run(FIRST_ROUND_MS), FIRST_ROUND_MS + 2000).catch(() => {});
      } else {
        await send((await ArenaAutomation.collect(false)).map(i => toRow(i, performance.timeOrigin, 'page')), false);
        if (page.surface) { ready(); await Promise.all(everywhere()).then(surfaces).then(ArenaSend.surface); }
      }
    } finally { clearTimeout(giveUp); ready(); }
  }
  /** The first round of timings holds back the button; later ones, on every return to this page, do not. */
  const FIRST_ROUND_MS = 3000;
  run().then(() => page.fingerprint || window.ArenaTiming?.run()).catch(err => console.warn('collection failed', err));
})();
