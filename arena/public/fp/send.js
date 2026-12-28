// Sending what surface.js read: hashes first, then only the parts that the server does not have, then the list of which
// realm consists of which parts. A visit with a browser that was here before sends a few kilobytes instead of a megabyte.
(() => {
  'use strict';
  const { page } = ArenaRecorder, encoder = new TextEncoder(), packs = typeof CompressionStream === 'function';
  /** Characters in one request; the server takes a megabyte. */
  const PACK = packs ? 3_000_000 : 600_000;
  const hashOf = async text => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text))).subarray(0, 16), b => b.toString(16).padStart(2, '0')).join('');
  async function pack(body) {
    if (!packs) return [body, 'application/json'];
    return [await new Response(new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'))).blob(), 'application/gzip'];
  }
  async function post(path, value) {
    const [body, type] = await pack(JSON.stringify({ session: page.session, ...value }));
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch(`${page.base}${path}`, { method: 'POST', headers: { 'content-type': type }, body }).catch(() => null);
      if (res?.ok) return res.json();
      if (res && res.status < 500) return null;
      await new Promise(r => setTimeout(r, 500));
    }
    return null;
  }

  /** realms: [{ context, realm, phase, t_ms, parts: { name: text } }] */
  async function surface(realms) {
    const texts = new Map();
    const rows = await Promise.all(realms.filter(r => r?.parts).map(async r => ({ ...r, parts: Object.fromEntries(await Promise.all(Object.entries(r.parts).map(async ([name, text]) => { const h = await hashOf(text); texts.set(h, text); return [name, h]; }))) })));
    const known = await post('/c/known', { hashes: [...texts.keys()] });
    if (!known) return;
    const stored = new Map();
    let batch = [], size = 0;
    const flush = async () => { if (!batch.length) return; const own = batch; batch = []; size = 0; const done = await post('/c/parts', { parts: own.map(h => texts.get(h)) }); done?.hashes.forEach((h, i) => stored.set(own[i], h)); };
    for (const h of known.missing) { if (size + texts.get(h).length > PACK) await flush(); batch.push(h); size += texts.get(h).length; }
    await flush();
    // The server takes out addresses and keys that slipped through, which changes the hash of a part.
    await post('/c/surface', { realms: rows.map(r => ({ ...r, parts: Object.fromEntries(Object.entries(r.parts).map(([k, h]) => [k, stored.get(h) ?? h])) })) });
  }
  window.ArenaSend = { surface };
})();
