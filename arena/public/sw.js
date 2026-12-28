// Only for reading what a service worker sees. It has no fetch handler, so it changes nothing about how pages load.
importScripts('/s/fp/env.js', '/s/fp/exclusions.js', '/s/fp/surface.js');
addEventListener('install', () => skipWaiting());
addEventListener('activate', e => e.waitUntil(clients.claim()));
addEventListener('message', e => e.waitUntil((async () => {
  if (e.data === 'surface') { e.ports[0].postMessage({ parts: await ArenaSurface.collect(globalThis).catch(() => null), t: performance.now(), clock: performance.timeOrigin }); return; }
  const [items] = await Promise.all([ArenaEnv.collect(globalThis, 'serviceworker', 'service-worker'), fetch('/c/echo?ctx=serviceworker').catch(() => {})]);
  e.ports[0].postMessage({ items, clock: performance.timeOrigin });
})()));
