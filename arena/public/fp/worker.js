// One file for the dedicated and the shared worker. The named values come at once, the surface when the page asks for it.
importScripts('/s/fp/env.js');
const answer = async (port, realm) => {
  port.onmessage = async e => { if (e.data !== 'surface') return; importScripts('/s/fp/exclusions.js', '/s/fp/surface.js'); port.postMessage({ parts: await ArenaSurface.collect(globalThis).catch(() => null), t: performance.now(), clock: performance.timeOrigin }); };
  const [items] = await Promise.all([ArenaEnv.collect(globalThis, 'worker', realm), fetch('/c/echo?ctx=worker').catch(() => {})]);
  port.postMessage({ items, clock: performance.timeOrigin });
};
if (typeof SharedWorkerGlobalScope === 'function' && self instanceof SharedWorkerGlobalScope) onconnect = e => answer(e.ports[0], 'shared-worker');
else answer(self, 'dedicated-worker');
