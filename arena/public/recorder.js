// Behaviour recorder. Loaded only on pages of a consented session, first in <head>, with passive capture listeners.
// It records which class a key belongs to and when, never which key; lengths of input, never its text.
(() => {
  'use strict';
  const page = JSON.parse(document.getElementById('arena-data').textContent);
  const base = performance.timeOrigin - page.epoch; // t_ms = ms since the session began, on this machine's clock
  const at = stamp => base + stamp;
  const pageLoad = Array.from(crypto.getRandomValues(new Uint8Array(4)), b => b.toString(16).padStart(2, '0')).join('');
  const reveals = new Map(), derived = new WeakMap(); // derived: event -> what may be kept of the fields that may not
  let lastAction = 0, queue = [], seq = 0, batch = 0, sending = null, stopped = false;

  // ---- naming elements: ids and positions only, no text ----
  function name(node) {
    if (node === window) return 'window';
    if (node === document || node === document.documentElement) return 'document';
    if (!(node instanceof Element)) return 'other';
    const path = [];
    for (let el = node; el && path.length < 6; el = el.parentElement) {
      if (el.id) { path.unshift(`#${el.id}`); break; }
      const tag = el.tagName.toLowerCase();
      if (tag === 'body' || tag === 'html') { path.unshift(tag); break; }
      path.unshift(`${tag}:nth-child(${Array.prototype.indexOf.call(el.parentElement?.children ?? [], el) + 1})`);
    }
    return path.join('>').slice(0, 160);
  }

  function push(type, stamp, trusted, data) {
    if (stopped) return;
    if (!/^(frames|motion)$/.test(type)) lastAction = performance.now();
    queue.push({ seq: ++seq, t_ms: at(stamp), type, trusted, data });
    if (queue.length >= 400) void flush();
  }
  const mark = (type, data) => push(type, performance.now(), true, data);

  // Who made an event that no hand made: el.click() runs our listener within the caller's own call, so its frames are in the
  // stack. Only the kind of caller is kept. (brotector finds the same frames by replacing page functions; this replaces none.)
  const TOOLS = [['playwright', /UtilityScript|__playwright|__pw/], ['pyppeteer', /__pyppeteer/], ['puppeteer', /pptr:|__puppeteer/], ['selenium', /executeScript|callFunction|webdriver/i], ['extension', /(chrome|moz|safari-web)-extension:/]];
  function caller() {
    const limit = Error.stackTraceLimit; Error.stackTraceLimit = 30;
    const stack = String(new Error().stack); Error.stackTraceLimit = limit;
    const outside = stack.split('\n').slice(1).filter(l => l.trim() && !/\/s\/record(er)?\.js/.test(l));
    if (!outside.length) return 'none';
    return TOOLS.find(([, re]) => outside.some(l => re.test(l)))?.[0] ?? (outside.every(l => l.includes(`${location.origin}/s/`)) ? 'page' : 'anonymous');
  }

  function record(e, data) {
    if (stopped) return;
    if (!e.isTrusted || e.type === 'focus' || e.type === 'input') { const by = caller(); if (!e.isTrusted || by !== 'none') data.caller = by; }
    derived.set(e, { ...derived.get(e), ...data });
    const lag = performance.now() - e.timeStamp;
    for (const [el, t] of reveals) if (e.target instanceof Node && el.contains(e.target)) { data.since_reveal_ms = e.timeStamp - t; break; }
    push(e.type, e.timeStamp, e.isTrusted, { ...data, target: name(e.target), lag_ms: lag });
  }

  // ---- pointer ----
  // Only pointer events know their coalesced samples, so each pointermove hands them to the mousemove or touchmove that
  // the browser sends right after it.
  let samples = [];
  const coalesced = e => { const list = e.getCoalescedEvents?.() ?? []; return { x: e.clientX, y: e.clientY, n: list.length, points: list.map(c => [c.clientX, c.clientY, c.timeStamp - e.timeStamp]) }; };
  const takeSamples = (x, y) => { const i = samples.findIndex(s => Math.abs(s.x - x) < 1.01 && Math.abs(s.y - y) < 1.01); return i < 0 ? { coalesced: 0 } : { coalesced: samples[i].n, points: samples[i].points }; };
  addEventListener('pointermove', e => { samples = samples.filter(s => s.id !== e.pointerId); samples.push({ id: e.pointerId, ...coalesced(e) }); }, { capture: true, passive: true });

  const modifiers = e => (e.shiftKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.altKey ? 4 : 0) | (e.metaKey ? 8 : 0);
  const mouse = e => ({ x: e.clientX, y: e.clientY, screenX: e.screenX, screenY: e.screenY, movementX: e.movementX, movementY: e.movementY, button: e.button, buttons: e.buttons, detail: e.detail, modifiers: modifiers(e), synthetic_touch: Boolean(e.sourceCapabilities?.firesTouchEvents) });
  const pointer = e => ({ ...mouse(e), pointerType: e.pointerType, pressure: e.pressure, width: e.width, height: e.height, tiltX: e.tiltX, tiltY: e.tiltY, primary: e.isPrimary });
  const kindOf = e => e.pointerType || (e.sourceCapabilities?.firesTouchEvents ? 'touch' : 'mouse');
  const touch = e => {
    for (const t of e.changedTouches) {
      const data = { x: t.clientX, y: t.clientY, screenX: t.screenX, screenY: t.screenY, pointerType: 'touch', touch_id: t.identifier, touches: e.touches.length, pressure: t.force, radiusX: t.radiusX, radiusY: t.radiusY, rotationAngle: t.rotationAngle, cancelable: e.cancelable };
      record(e, e.type === 'touchmove' ? { ...data, ...takeSamples(t.clientX, t.clientY) } : data);
    }
  };

  // ---- keys ----
  function keyClass(key) {
    if (/^\p{L}$/u.test(key)) return 'letter';
    if (/^\d$/.test(key)) return 'digit';
    if (key === ' ') return 'space';
    if (key === 'Backspace' || key === 'Delete') return 'backspace';
    if (key === 'Enter') return 'enter';
    if (/^(Shift|Control|Alt|AltGraph|Meta|CapsLock|Fn)$/.test(key)) return 'modifier';
    if (/^(Tab|Escape|Home|End|PageUp|PageDown|Arrow(Up|Down|Left|Right))$/.test(key)) return 'nav';
    return 'other';
  }
  // press_id joins a keydown to its keyup without telling the key. The map holds key codes in memory while they are down.
  const held = new Map();
  let presses = 0;
  const key = e => {
    const code = e.code || e.key;
    if (e.type === 'keydown' && !e.repeat) held.set(code, ++presses);
    const press_id = held.get(code) ?? 0;
    if (e.type === 'keyup') held.delete(code);
    record(e, { key_class: keyClass(e.key), press_id, repeat: e.repeat, ime: e.isComposing || e.keyCode === 229, location: e.location, modifiers: modifiers(e), has_code: e.code !== '', has_key: e.key !== '' && e.key !== 'Unidentified' });
  };
  const valueLength = el => (typeof el?.value === 'string' && el.type !== 'checkbox' && el.type !== 'radio' ? { value_length: el.value.length } : {});
  const inserted = e => { const text = e.data ?? e.dataTransfer?.getData('text/plain'); return typeof text === 'string' ? { inserted_length: text.length } : {}; };

  const LISTENERS = {
    mousemove: e => record(e, { ...mouse(e), pointerType: 'mouse', ...takeSamples(e.clientX, e.clientY) }),
    mousedown: e => record(e, { ...mouse(e), pointerType: kindOf(e) }), mouseup: e => record(e, { ...mouse(e), pointerType: kindOf(e) }),
    click: e => record(e, { ...mouse(e), pointerType: kindOf(e) }), dblclick: e => record(e, { ...mouse(e), pointerType: kindOf(e) }), contextmenu: e => record(e, { ...mouse(e), pointerType: kindOf(e) }),
    pointerdown: e => record(e, pointer(e)), pointerup: e => record(e, pointer(e)), pointercancel: e => record(e, pointer(e)),
    touchstart: touch, touchmove: touch, touchend: touch, touchcancel: touch,
    wheel: e => record(e, { x: e.clientX, y: e.clientY, deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode, wheelDeltaY: e.wheelDeltaY, modifiers: modifiers(e) }),
    keydown: key, keyup: key,
    beforeinput: e => record(e, { inputType: e.inputType, ime: e.isComposing, ...inserted(e) }),
    input: e => record(e, { inputType: e.inputType ?? '', ime: Boolean(e.isComposing), ...inserted(e), ...valueLength(e.target) }),
    compositionstart: e => record(e, {}), compositionend: e => record(e, inserted(e)),
    paste: e => record(e, { inserted_length: e.clipboardData?.getData('text/plain').length ?? 0 }), copy: e => record(e, {}), cut: e => record(e, {}),
    change: e => record(e, { input_kind: e.target?.type ?? '', ...valueLength(e.target) }),
    scroll: e => { const el = e.target === document ? document.scrollingElement : e.target; record(e, { scrollX: el?.scrollLeft ?? 0, scrollY: el?.scrollTop ?? 0 }); },
    scrollend: e => { const el = e.target === document ? document.scrollingElement : e.target; record(e, { scrollX: el?.scrollLeft ?? 0, scrollY: el?.scrollTop ?? 0 }); },
    focus: e => record(e, { has_focus: document.hasFocus() }), blur: e => record(e, { has_focus: document.hasFocus(), related: e.relatedTarget ? name(e.relatedTarget) : '' }),
    visibilitychange: e => { record(e, { state: document.visibilityState, has_focus: document.hasFocus() }); if (document.visibilityState === 'hidden') void flush(true); },
    resize: e => record(e, { inner_w: innerWidth, inner_h: innerHeight }), dragstart: e => record(e, { x: e.clientX, y: e.clientY })
  };
  for (const [type, fn] of Object.entries(LISTENERS)) addEventListener(type, fn, { capture: true, passive: true });

  let selections = 0;
  document.addEventListener('selectionchange', () => { selections++; });

  // ---- once a while: painting rhythm, movement of the phone ----
  const stats = list => { const a = [...list].sort((x, y) => x - y), pick = q => a[Math.min(a.length - 1, Math.floor(a.length * q))]; return { median_ms: pick(0.5), p95_ms: pick(0.95), max_ms: a[a.length - 1] }; };
  let gaps = [], lastFrame = 0;
  const frame = t => { if (lastFrame) gaps.push(t - lastFrame); lastFrame = t; if (!stopped) requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
  // A page that nobody has touched for two minutes adds nothing more.
  const idle = () => performance.now() - lastAction > 120_000;
  const spread = list => { const mean = list.reduce((a, b) => a + b, 0) / list.length; return [mean, Math.sqrt(list.reduce((a, b) => a + (b - mean) ** 2, 0) / list.length)]; };
  let moves = [], turns = [];
  addEventListener('devicemotion', e => {
    const a = e.accelerationIncludingGravity, r = e.rotationRate;
    if (a && a.x !== null) moves.push(Math.hypot(a.x, a.y, a.z));
    if (r && r.alpha !== null) turns.push(Math.hypot(r.alpha, r.beta, r.gamma));
  });
  setInterval(() => {
    if (!idle()) mark('frames', { n: gaps.length, state: document.visibilityState, has_focus: document.hasFocus(), active: Boolean(navigator.userActivation?.hasBeenActive), ...(gaps.length ? stats(gaps) : {}) });
    gaps = []; lastFrame = 0;
    if (selections) { mark('selectionchange', { n: selections, selection_length: String(getSelection()).length }); selections = 0; }
  }, 5000);
  setInterval(() => {
    if (moves.length && !idle()) { const [mean, std] = spread(moves), [rot_mean, rot_std] = turns.length ? spread(turns) : [0, 0]; mark('motion', { n: moves.length, mean, std, rot_mean, rot_std }); }
    moves = []; turns = [];
  }, 1000);

  // ---- things in the page that the page did not put there ----
  const OWN_ATTRIBUTES = /^(class|id|style|hidden|disabled|checked|value|href|src|open|selected|tabindex|role|type|name|for|rel|lang|content|media|width|height|draggable|aria-.*|data-arena.*)$/;
  const reported = new Set();
  const report = data => { const id = JSON.stringify(data); if (reported.has(id) || reported.size > 200) return; reported.add(id); mark('injected', data); };
  const ours = el => el.id === 'app' || el.hasAttribute('data-arena') || (el.tagName === 'HEADER' && el.className === 'bar') || (/^(SCRIPT|LINK)$/.test(el.tagName) && /^\/s\//.test(new URL(el.src || el.href || 'x:', location.href).pathname)) || /^(HEAD|BODY|META|TITLE|NOSCRIPT)$/.test(el.tagName) || (el.tagName === 'SCRIPT' && el.type === 'application/json');
  const look = el => {
    if (!(el instanceof Element) || ours(el)) return;
    const style = getComputedStyle(el);
    report({ tag: el.tagName.toLowerCase(), node_id: el.id.slice(0, 80), position: style.position, z_index: Number(style.zIndex) || 0 });
  };
  addEventListener('DOMContentLoaded', () => {
    for (const parent of [document.documentElement, document.head, document.body]) for (const el of parent.children) look(el);
    new MutationObserver(list => {
      for (const m of list) {
        if (m.type === 'attributes') { if (!OWN_ATTRIBUTES.test(m.attributeName)) report({ attribute: m.attributeName, tag: m.target.tagName.toLowerCase() }); }
        else if (m.target === document.body || m.target === document.documentElement || m.target === document.head) for (const n of m.addedNodes) look(n);
      }
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true });
  });

  // ---- sending ----
  const CHUNK = 250;
  async function post(events, last) {
    const body = JSON.stringify({ session: page.session, page_load: pageLoad, page: page.page, task_id: page.task_id, batch: ++batch, events });
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        // keepalive lets the request outlive the page, but browsers allow it 64 KB in total.
        const res = await fetch(`${page.base}/c/events`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: last && body.length < 60000 });
        if (res.ok) return;
        if (res.status === 401 || res.status === 410 || res.status === 413 || res.status === 507) { stopped = true; queue = []; return; }
        if (res.status < 500) return;
      } catch { /* offline or leaving: try again with the same batch number, which the server writes once */ }
      if (last) return;
      await new Promise(r => setTimeout(r, 400 * 2 ** attempt));
    }
  }
  function flush(last = false) {
    if (!queue.length) return sending ?? Promise.resolve();
    const out = queue; queue = [];
    const parts = [];
    for (let i = 0; i < out.length; i += CHUNK) parts.push(out.slice(i, i + CHUNK));
    if (last) return Promise.all(parts.map(p => post(p, true)));
    sending = (sending ?? Promise.resolve()).then(async () => { for (const p of parts) await post(p, false); });
    return sending;
  }
  setInterval(() => void flush(), 1000);
  addEventListener('pagehide', () => { mark('pagehide', {}); void flush(true); });

  const nav = performance.getEntriesByType('navigation')[0];
  mark('page', { navigation: nav?.type ?? '', protocol: nav?.nextHopProtocol ?? '', state: document.visibilityState, has_focus: document.hasFocus(), was_discarded: Boolean(document.wasDiscarded), activation_ms: nav?.activationStart ?? 0, time_origin_ms: performance.timeOrigin });

  window.ArenaRecorder = {
    page, pageLoad, at, name, derived, now: () => at(performance.now()), flush, mark, get stopped() { return stopped; },
    /** An element became visible: starts the clock of since_reveal_ms for everything inside it. */
    reveal(el) { reveals.set(el, performance.now()); mark('reveal', { target: name(el) }); },
    step(step, extra = {}) { mark('step', { step, ...extra }); }
  };
})();
