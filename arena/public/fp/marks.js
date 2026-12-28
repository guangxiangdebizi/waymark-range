// What is still there from an earlier visit: one mark of this site in every place where a page can keep something without asking.
// Only after consent 4. The marks are looked for before this site stores anything, and put there after everything else has been
// read, so that the readings of a first visit are those of a browser that has never been here.
//
// The mark is a random number and the time; no other site can see it. It goes with the data: a withdrawal clears it at once
// (the page after it), and when the data was deleted on the server, the next page this browser opens here does.
(() => {
  'use strict';
  const NAME = 'arena-mark', within = (job, ms = 2500) => Promise.race([Promise.resolve().then(job), new Promise((_, no) => setTimeout(() => no(new DOMException('no answer', 'TimeoutError')), ms))]);
  const request = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => no(r.error ?? new DOMException('blocked', 'AbortError')); });
  /** Runs a job on our table; the database is only made when something is to be written. */
  async function database(write, job) {
    if (!write && indexedDB.databases && !(await indexedDB.databases()).some(d => d.name === NAME)) return null;
    const open = indexedDB.open(NAME, 1); open.onupgradeneeded = () => open.result.createObjectStore('marks');
    const db = await request(open); try { return await request(job(db.transaction('marks', write ? 'readwrite' : 'readonly').objectStore('marks'))); } finally { db.close(); }
  }
  const file = async create => (await navigator.storage.getDirectory()).getFileHandle(NAME, { create });
  const registration = async () => (await navigator.serviceWorker.getRegistrations()).find(r => new URL(r.scope).pathname === `/${NAME}/`);
  const area = name => ({ read: () => window[name].getItem(NAME), write: text => window[name].setItem(NAME, text), clear: () => window[name].removeItem(NAME) });
  /** read gives the text of the mark or null; write and clear give nothing. */
  const PLACES = {
    cookie: { read: () => { const v = document.cookie.split('; ').find(c => c.startsWith(`${NAME}=`)); return v ? decodeURIComponent(v.slice(NAME.length + 1)) : null; }, write: (text, days) => { document.cookie = `${NAME}=${encodeURIComponent(text)}; Path=/; Secure; SameSite=Lax; Max-Age=${days * 86400}`; }, clear: () => { document.cookie = `${NAME}=; Path=/; Secure; SameSite=Lax; Max-Age=0`; } },
    localStorage: area('localStorage'), sessionStorage: area('sessionStorage'),
    indexedDB: { read: () => database(false, t => t.get('mark')).then(v => v ?? null), write: text => database(true, t => t.put(text, 'mark')), clear: () => request(indexedDB.deleteDatabase(NAME)) },
    cacheStorage: { read: async () => (await (await caches.match(`/${NAME}`, { cacheName: NAME }))?.text()) ?? null, write: async text => (await caches.open(NAME)).put(`/${NAME}`, new Response(text)), clear: () => caches.delete(NAME) },
    privateFiles: { read: async () => { try { return await (await (await file(false)).getFile()).text(); } catch (e) { if (e.name === 'NotFoundError') return null; throw e; } }, write: async text => { const w = await (await file(true)).createWritable(); await w.write(text); await w.close(); }, clear: async () => { await (await navigator.storage.getDirectory()).removeEntry(NAME).catch(() => {}); } },
    // A service worker for an address below which there is no page: it is there and controls nothing. It cannot carry the mark.
    serviceWorker: { read: async () => ((await registration()) ? '' : null), write: () => navigator.serviceWorker.register('/sw.js', { scope: `/${NAME}/` }), clear: async () => { await (await registration())?.unregister(); } },
    // The ordinary cache of the browser. The server answers with the mark of the cookie, to be kept; without a cookie it answers
    // with something that must not be kept, and the browser drops what it had.
    httpCache: { read: async () => { try { const r = await fetch('/c/mark', { cache: 'only-if-cached', mode: 'same-origin' }); return r.ok ? await r.text() : null; } catch { return null; } }, write: async () => { await (await fetch('/c/mark', { cache: 'reload' })).text(); }, clear: async () => { await (await fetch('/c/mark', { cache: 'reload' })).text(); } }
  };
  const each = async job => Object.fromEntries(await Promise.all(Object.entries(PLACES).map(async ([name, place]) => { try { return [name, await within(() => job(place))]; } catch (e) { return [name, { throws: String(e?.name ?? e).slice(0, 40) }]; } })));
  const parse = text => { try { const m = JSON.parse(text); return /^[0-9a-f]{16}$/.test(m?.id) && Number.isFinite(m.at) ? m : null; } catch { return null; } };

  let mark = null;
  /** What each place held: null for nothing, else the mark, how old it is and at which visit it was put there. */
  async function look(session) {
    const texts = await each(p => p.read()), marks = Object.values(texts).map(parse).filter(Boolean).sort((a, b) => b.at - a.at);
    const before = marks[0]; // the newest one, should a browser have kept different ones
    mark = { id: before?.id ?? Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join(''), visit: before ? (before.session === session ? before.visit : before.visit + 1) : 1, session, at: Date.now() };
    const said = text => { if (text === null || typeof text === 'object') return text; const m = parse(text); return m ? { same: m.id === mark.id, age_s: Math.round((Date.now() - m.at) / 1000), visit: m.visit, this_session: m.session === session } : { kept: true }; };
    return { id: mark.id, visit: mark.visit, places: Object.fromEntries(Object.entries(texts).map(([k, v]) => [k, said(v)])) };
  }
  /** Puts the mark everywhere; which places take it, and what the others say. */
  async function leave(days) {
    if (!mark) return null;
    const text = JSON.stringify(mark); PLACES.cookie.write(text, days);
    return Object.fromEntries(Object.entries(await each(async p => { await p.write(text, days); return true; })));
  }
  const clear = () => each(async p => { await p.clear(); return true; });
  window.ArenaMarks = { look, leave, clear };
  // On the page after a withdrawal this script stands alone and clears up; the server's word to the browser does the same.
  if (document.documentElement.querySelector('meta[name="arena-forget"]')) void clear().then(() => { document.documentElement.dataset.arenaForgotten = 'yes'; });
})();
