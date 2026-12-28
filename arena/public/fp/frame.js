// Runs inside the test iframes: reads what a frame can read and hands it to the page that made the frame.
(() => {
  const target = document.currentScript.dataset.parent;
  addEventListener('message', async e => {
    if (e.origin !== target) return;
    if (e.data?.arena === 'collect') {
      const items = await ArenaEnv.collect(globalThis, 'iframe', e.data.realm);
      e.source.postMessage({ arena: 'frame', realm: e.data.realm, items, clock: performance.timeOrigin }, target);
    } else if (e.data?.arena === 'surface') {
      const parts = await ArenaSurface.collect(globalThis).catch(() => null);
      e.source.postMessage({ arena: 'surface', parts, t: performance.now(), clock: performance.timeOrigin }, target);
    }
  });
  parent.postMessage({ arena: 'ready' }, target);
})();
