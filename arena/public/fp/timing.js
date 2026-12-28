// How this browser and this computer keep time and how fast they are, as repeated samples: frames, the event loop, the steps
// of the clocks, the start of a worker, small calculations in JavaScript and WebAssembly, small drawings, the delay of sound.
// Only on the list of tasks and only after consent 4. Every sample is one row of a table "sample/..." (raw.js); means and
// spreads are worked out later.
//
// It must not get in anybody's way: one step takes a few milliseconds and gives way after each, and a page that is left just
// stops. What it costs is recorded with it ("sample/cost").
(() => {
  'use strict';
  const { page, at } = ArenaRecorder;
  if (!page.raw) return;
  const fine = row => { for (const k of Object.keys(row)) if (typeof row[k] === 'number') row[k] = Math.round(row[k] * 1e4) / 1e4; return row; };
  const put = (kind, row) => ArenaRaw.add(`sample/${kind}`, 'Sample', 'timing', fine(row)), now = () => performance.now(), rest = ms => new Promise(ok => setTimeout(ok, ms ?? 0));
  let round = 0, spent = null;
  /** One step that keeps the page busy; its cost is added up. */
  function busy(job) { const t = now(), r = job(), d = now() - t; spent.busy += d; spent.steps++; spent.longest = Math.max(spent.longest, d); return [d, r, t]; }

  // ---- the page's own rhythm ----
  /** 48 frames: when the browser says the frame began, and when we were called. */
  const frames = (n = 48) => new Promise(ok => { let i = 0; const step = t => { put('frame', { round, i, t: at(t), called: at(now()) }); if (++i < n) requestAnimationFrame(step); else ok(); }; requestAnimationFrame(step); });
  /** How late a timer comes that was asked for so and so many milliseconds, one inside the other as they usually are. */
  async function timers() { for (const asked of [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 4, 4, 4, 10, 10, 10, 25, 25, 50]) { const t = now(); await rest(asked); put('timer', { round, asked, took: now() - t, t: at(t) }); } }
  /** A message to ourselves, and a promise: how long the queue is, without the 4 ms that nested timers wait. */
  async function loop() {
    const { port1, port2 } = new MessageChannel();
    for (let i = 0; i < 40; i++) { const t = now(); await new Promise(ok => { port1.onmessage = ok; port2.postMessage(0); }); put('loop', { round, i, took: now() - t, t: at(t) }); }
    port1.close();
    for (let i = 0; i < 4 && window.requestIdleCallback; i++) { const t = now(), left = await new Promise(ok => requestIdleCallback(d => ok(d.timeRemaining()), { timeout: 200 })); put('idle', { round, i, left, took: now() - t }); }
  }
  /** The steps in which performance.now() moves, and how far Date.now() is from it. */
  function clocks() {
    busy(() => { let last = now(), end = last + 6; for (let i = 0; i < 40;) { const t = now(); if (t !== last) { put('clock', { round, i: i++, step: t - last }); last = t; } if (t > end) break; } });
    for (let i = 0; i < 6; i++) put('clocks', { round, i, apart: Date.now() - (performance.timeOrigin + now()), t: at(now()) });
  }

  // ---- calculations: the same work each time, from the same start values ----
  const random = seed => () => (seed = Math.imul(seed, 1103515245) + 12345 >>> 0) / 2 ** 32;
  const list = (() => { const r = random(7); return Array.from({ length: 3000 }, r); })();
  const chain = words => { const r = random(9), next = new Uint32Array(words), order = Array.from({ length: words / 16 }, (_, i) => i * 16); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; } order.forEach((o, i) => { next[o] = order[(i + 1) % order.length]; }); return next; };
  const walk = (next, steps) => { let p = 0; for (let i = 0; i < steps; i++) p = next[p]; return p; };
  const WORK = {
    integers: () => { let x = 1; for (let i = 0; i < 1200000; i++) x = Math.imul(x, 1103515245) + 12345 ^ x >>> 7; return x; },
    floats: () => { let x = 1; for (let i = 0; i < 200000; i++) x = Math.sqrt(x * 1.0000001 + 1) / 1.5; return x; },
    trigonometry: () => { let x = 0; for (let i = 0; i < 30000; i++) x += Math.sin(i) * Math.atan(i); return x; },
    sort: () => { let n = 0; for (let i = 0; i < 3; i++) n += list.slice().sort((a, b) => a - b)[7]; return n; },
    text: () => { let t = ''; for (let i = 0; i < 60000; i++) t += String.fromCharCode(97 + i % 26); let n = 0; for (let i = 0; i < t.length; i++) n += t.charCodeAt(i); return n + t.replace(/[aeiou]+/g, '-').length; },
    json: () => { let n = 0; for (let i = 0; i < 6; i++) n += JSON.parse(JSON.stringify(list)).length; return n; },
    objects: () => { const all = []; for (let i = 0; i < 80000; i++) all.push({ i, next: all[i - 1] ?? null }); return all.length; },
    layout: () => { const box = document.createElement('div'); box.dataset.arena = 'probe'; box.style.cssText = 'position:absolute;visibility:hidden;width:200px'; for (let i = 0; i < 60; i++) box.append(Object.assign(document.createElement('span'), { textContent: `word ${i} ` })); document.body.append(box); const h = box.offsetHeight; box.remove(); return h; }
  };
  async function calculations() {
    // Steps through memory of three sizes, each depending on the one before: near memory, middle, far.
    const walks = Object.fromEntries([['memory-32k', 8192, 1000000], ['memory-512k', 131072, 200000], ['memory-4m', 1048576, 20000]].map(([name, words, steps]) => { const [, next] = busy(() => chain(words)); return [name, () => walk(next, steps)]; }));
    for (let i = 0; i < 5; i++) for (const [work, job] of Object.entries({ ...WORK, ...walks })) { const [took, , t] = busy(job); put('script', { round, i, work, took, t: at(t) }); await rest(); }
  }
  // Three loops, ints, floats and memory: 203 bytes, put together by tools/wasm-module.mjs.
  const MODULE = 'AGFzbQEAAAABCwJgAX8Bf2ABfwF8AwQDAAEABQMBABEHGgMEaW50cwAABmZsb2F0cwABBm1lbW9yeQACCowBAygBAX8DQCABQe2cmY4EbEG54ABqIAFBB3ZzIQEgAEEBayIADQALIAELNQEBfANAIAFEm/LXGgAA8D+iRAAAAAAAAPA/oJ9EAAAAAAAA+D+jIQEgAEEBayIADQALIAELKwECfwNAIABBBnRB//8/cSIBIAEoAgAgAmoiAjYCACAAQQFrIgANAAsgAgs=';
  async function wasm() {
    const bytes = Uint8Array.from(atob(MODULE), c => c.charCodeAt(0)); let made;
    for (let i = 0; i < 3; i++) { const t = now(); made = await WebAssembly.instantiate(bytes); put('wasm', { round, i, work: 'make', took: now() - t }); }
    const { ints, floats, memory } = made.instance.exports, all = { ints: () => ints(1000000), floats: () => floats(200000), memory: () => memory(300000) };
    for (let i = 0; i < 6; i++) for (const [work, job] of Object.entries(all)) { const [took, , t] = busy(job); put('wasm', { round, i, work, took, t: at(t) }); await rest(); }
  }

  // ---- the graphics card: a small picture with much arithmetic, waited for by reading one point ----
  async function graphics() {
    const canvas = Object.assign(document.createElement('canvas'), { width: 256, height: 256 }), gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'default' });
    if (!gl) return;
    const shader = (type, source) => { const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s); return s; };
    const [made, program] = busy(() => { const p = gl.createProgram(); gl.attachShader(p, shader(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0,1);}')); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;out vec4 c;void main(){vec2 p=gl_FragCoord.xy/256.;float x=p.x;for(int i=0;i<64;i++)x=sin(x*3.1+p.y)+.5;c=vec4(x,p,1);}')); gl.linkProgram(p); gl.useProgram(p); return p; });
    const linked = busy(() => gl.getProgramParameter(program, gl.LINK_STATUS))[0]; put('graphics', { round, i: 0, work: 'program', took: made + linked });
    const point = new Uint8Array(4), timer = gl.getExtension('EXT_disjoint_timer_query_webgl2'); let small = 0;
    const draw = size => () => { gl.viewport(0, 0, size, size); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, point); };
    const asked = [];
    // The large picture only where the small one is quick: drawn by the processor it would hold up the page.
    for (const [work, size, n] of [['draw-32', 32, 8], ['draw-256', 256, 8]]) {
      if (size > 32 && small > 3) break;
      for (let i = 0; i < n; i++) {
        const query = timer && gl.createQuery(); if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
        const [took, , t] = busy(draw(size)); if (query) { gl.endQuery(timer.TIME_ELAPSED_EXT); asked.push([work, i, query]); }
        put('graphics', { round, i, work, took, t: at(t) }); if (size === 32 && i) small = Math.max(small, took); await rest();
      }
    }
    const picture = new Uint8Array(256 * 256 * 4).fill(90), texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, texture);
    for (let i = 0; i < 4; i++) { const [took] = busy(() => { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, picture); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, point); }); put('graphics', { round, i, work: 'upload', took }); await rest(); }
    for (let tries = 0; asked.length && tries < 20; tries++) { const [work, i, query] = asked[0]; if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) { await rest(10); continue; } put('graphics', { round, i, work: `${work}-gpu`, took: gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6 }); asked.shift(); tries--; }
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  // ---- a worker: until it runs, until it has answered, and how its clock stands to ours ----
  async function workers() {
    for (let i = 0; i < 3; i++) {
      const absolute = () => performance.timeOrigin + now(), t = absolute(), w = new Worker('/s/fp/tick.js'), hear = () => new Promise((ok, no) => { w.onmessage = e => ok(e.data); w.onerror = no; });
      try {
        const first = await hear(), heard = absolute(); put('worker', { round, i, work: 'start', until_it_runs: first.runs - t, took: heard - t, steps: first.step });
        for (let k = 0; k < 12; k++) { const sent = absolute(); w.postMessage(0); const there = await hear(); put('worker', { round, i: k, work: 'ping', until_it_runs: there.runs - sent, took: absolute() - sent }); }
      } finally { w.terminate(); }
    }
  }

  // ---- sound: nothing is played ----
  async function sound() {
    for (let i = 0; i < 3; i++) { const o = new OfflineAudioContext(1, 22050, 44100), osc = o.createOscillator(); osc.connect(o.destination); osc.start(); const t = now(); await o.startRendering(); put('sound', { round, i, work: 'render', took: now() - t }); }
    const t = now(), c = new AudioContext();
    try {
      put('sound', { round, i: 0, work: 'make', took: now() - t });
      for (let i = 0; i < 10; i++) { const o = c.getOutputTimestamp?.() ?? {}; put('sound', { round, i, work: 'clock', state: c.state === 'running' ? 1 : 0, base: c.baseLatency, output: c.outputLatency, at: c.currentTime, heard: o.contextTime, heard_t: o.performanceTime === undefined ? null : at(o.performanceTime), t: at(now()) }); await rest(30); }
    } finally { await c.close(); }
  }

  const PARTS = { clocks, frames, loop, timers, calculations, wasm, graphics, workers, sound };
  /** One round of all of them, one after the other, for that is what each needs to be left alone; at most one runs at a time. */
  let running = null;
  function run(limit = Infinity) {
    return running ??= (async () => {
      round++; const end = now() + limit;
      for (const [part, job] of Object.entries(PARTS)) {
        if (now() > end) break;
        spent = { busy: 0, steps: 0, longest: 0 }; const t = now(); let failed = 0;
        try { await Promise.race([job(), rest(4000).then(() => { throw new Error('no end'); })]); } catch { failed = 1; }
        put('cost', { round, part, wall: now() - t, ...spent, failed, t: at(t) });
      }
      await ArenaRaw.flush(); running = null;
    })();
  }
  window.ArenaTiming = { run };
})();
