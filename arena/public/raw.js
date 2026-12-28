// Every event that this browser offers, with every field that its interface has, as compact columns (fp/columns.js).
// What there is to listen to is asked of the browser: the on... properties of all interfaces of the page's tree, the
// events that Event Timing counts, and the on... properties of every live object that takes listeners. What is left out
// stands in fp/exclusions.js. recorder.js goes on writing the named events beside this.
//
// Listening changes nothing: every listener is passive and only looks, and there is none for unload or beforeunload.
(() => {
  'use strict';
  const { page, pageLoad, at, name, derived } = ArenaRecorder, rules = ArenaRules;
  const DEPTH = 3;
  /**
   * Rows in one batch. A browser lets 64 KB outlive the page that sent them, for this file and recorder.js together; so what is
   * still here when somebody leaves has to be small, and nothing may wait for an earlier batch to arrive.
   */
  const ROWS_MAX = 250, KEEP_MAX = 28_000;
  /** Keys that latch. Whether the number block is on differs between computers and is no text. */
  const LATCHES = ['CapsLock', 'NumLock', 'ScrollLock', 'AltGraph'];

  let tables = new Map(), rows = 0, seq = 0, batch = 0, stopped = false;
  function add(type, face, on, row) {
    const key = `${type}|${face}|${on}`;
    let table = tables.get(key);
    if (!table) tables.set(key, table = { type, interface: face, on, n: 0, cols: { __proto__: null } });
    const { cols } = table, n = table.n++;
    for (const k of Object.keys(row)) { let list = cols[k]; if (!list) list = cols[k] = Array(n).fill(null); list[n] = row[k]; }
    for (const k of Object.keys(cols)) if (cols[k].length === n) cols[k].push(null);
    if (++rows >= ROWS_MAX) void flush();
  }

  // ---- the fields of an event, by its interface ----
  const layouts = new Map();
  /** [field, may be read] of an object, from the getters of its classes. Worked out once per class. */
  function layout(o) {
    const own = Object.getPrototypeOf(o);
    let list = layouts.get(own);
    if (list) return list;
    list = [];
    const known = new Set();
    for (let q = own; q && q !== Object.prototype; q = Object.getPrototypeOf(q)) {
      const face = String(q[Symbol.toStringTag] ?? '');
      for (const key of Object.getOwnPropertyNames(q)) {
        if (known.has(key) || !Object.getOwnPropertyDescriptor(q, key).get) continue;
        known.add(key); list.push([key, rules.field(`${face}.${key}`)]);
      }
    }
    layouts.set(own, list);
    return list;
  }
  const round = v => Math.round(v * 1e4) / 1e4, time = v => Math.round(v * 1e3) / 1e3; // a microsecond is finer than any clock here
  function put(row, key, field, v, depth) {
    switch (typeof v) {
      case 'number': row[key] = Number.isFinite(v) ? round(v) : null; return;
      case 'boolean': row[key] = v; return;
      case 'string': if (rules.WORDS.has(field) && /^[\w.+-]{0,80}$/.test(v)) row[key] = v; else row[`${key}.length`] = v.length; return;
      case 'object': break;
      case 'undefined': row[key] = null; return;
      default: return;
    }
    if (v === null) { row[key] = null; return; }
    if (v === window || v instanceof Node) { row[`${key}@`] = name(v); return; }
    if (typeof v.length === 'number') { row[`${key}.length`] = v.length; return; }
    if (depth < 1 && layout(v).length) fields(row, v, `${key}.`, depth + 1); else row[`${key}.given`] = true;
  }
  function fields(row, o, prefix = '', depth = 0) {
    for (const [field, rule] of layout(o)) {
      if (prefix === '' && (field === 'timeStamp' || field === 'type')) continue; // `t` and the table
      if (rule) { if (rule.length) { const v = o[field]; if (typeof v?.length === 'number') row[`${prefix}${field}.length`] = v.length; } continue; }
      let v; try { v = o[field]; } catch { continue; }
      put(row, prefix + field, field, v, depth);
    }
    return row;
  }

  const kindOf = o => Object.prototype.toString.call(o).slice(8, -1);
  const known = new Set(['key_class', 'press_id', 'ime', 'has_code', 'has_key', 'inserted_length', 'value_length', 'caller', 'since_reveal_ms']);
  function record(e, on) {
    if (stopped) return;
    const now = performance.now(), id = ++seq, face = kindOf(e);
    const row = { '#': id, t: time(at(e.timeStamp)), lag: time(now - e.timeStamp), trusted: e.isTrusted };
    fields(row, e);
    if (typeof e.getModifierState === 'function') row.latches = LATCHES.reduce((n, k, i) => n | (e.getModifierState(k) ? 1 << i : 0), 0);
    // The event says only that something was scrolled; where it stands now is read from the element, the page or a box in it.
    if (e.type === 'scroll' || e.type === 'scrollend') { const box = e.target === document ? document.scrollingElement : e.target; row.scrollLeft = round(box?.scrollLeft ?? 0); row.scrollTop = round(box?.scrollTop ?? 0); }
    if (face === 'MessageEvent') row.own_message = Boolean(e.data?.arena || e.data?.items);
    const more = derived.get(e);
    if (more) for (const k of Object.keys(more)) if (known.has(k) && more[k] !== undefined) row[k] = more[k];
    add(e.type, face, on, row);
    // The samples that the browser merged into this event, and the ones it expects next.
    for (const [list, method] of [['coalesced', 'getCoalescedEvents'], ['predicted', 'getPredictedEvents']]) {
      if (typeof e[method] !== 'function') continue;
      const samples = e[method]();
      if (e.type === 'pointerrawupdate' && samples.length < 2) continue; // itself
      for (const c of samples) add(`${e.type}/${list}`, kindOf(c), on, { of: id, ...sample(c) });
    }
    for (const t of e.changedTouches ?? []) add(`${e.type}/touch`, 'Touch', on, { of: id, ...fields({}, t) });
  }
  const sample = c => { const row = { t: time(at(c.timeStamp)), trusted: c.isTrusted }; return fields(row, c); };

  // ---- what there is to listen to ----
  const handlers = o => { const out = []; for (let q = o; q; q = Object.getPrototypeOf(q)) for (const k of Object.getOwnPropertyNames(q)) if (/^on[a-z]/.test(k)) out.push(k.slice(2)); return out; };
  const heard = { __proto__: null };
  function listen(target, on, names) {
    if (rules.target(on)) return;
    const list = [...new Set(names)].filter(k => !rules.event(k) && !heard[on]?.includes(k) && (rules.EVENTS_ON_ONE_PAGE[k] ?? page.page) === page.page);
    heard[on] = [...(heard[on] ?? []), ...list];
    for (const type of list) target.addEventListener(type, e => record(e, on), { capture: true, passive: true });
  }
  // At the window, before it goes down to its target, comes every event of the whole tree, also those that do not bubble.
  const tree = new Set(handlers(window));
  for (const key of Object.getOwnPropertyNames(window)) {
    if (!/^[A-Z]/.test(key)) continue;
    const proto = Object.getOwnPropertyDescriptor(window, key).value?.prototype;
    if (proto && (proto === Node.prototype || proto instanceof Node)) for (const k of Object.getOwnPropertyNames(proto)) if (/^on[a-z]/.test(k)) tree.add(k.slice(2));
  }
  performance.eventCounts?.forEach((_n, type) => tree.add(type));
  // Entering and leaving is only sent when an element or the document listens; Chrome does not ask the window for these.
  const edges = [...tree].filter(k => /^(mouse|pointer)(enter|leave)$/.test(k));
  listen(document, 'document', edges); listen(window, 'window', [...tree, ...rules.EVENTS_WITHOUT_HANDLER].filter(k => !edges.includes(k)));

  /** Objects beside the tree: screen, navigator.connection, visualViewport and so on, wherever the browser keeps them. */
  function others() {
    const seen = new Set([window, document]);
    const visit = (o, path, depth) => {
      if (o instanceof EventTarget && !(o instanceof Node) && path) listen(o, path, handlers(o));
      if (depth >= DEPTH) return;
      for (let q = o; q && q !== Object.prototype && q !== EventTarget.prototype; q = Object.getPrototypeOf(q)) for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(q))) {
        if (!d.get || rules.value(path ? `${path}.${key}` : key)) continue;
        let v; try { v = o[key]; } catch { continue; }
        if (v === null || typeof v !== 'object' || seen.has(v) || v instanceof Node || v.window === v || v instanceof Promise) continue;
        seen.add(v); visit(v, path ? `${path}.${key}` : key, depth + 1);
      }
    };
    visit(window, '', 0); visit(document, 'document', DEPTH - 1);
    navigator.getBattery?.().then(b => listen(b, 'navigator.getBattery()', handlers(b)), () => {});
    for (const q of ['(prefers-color-scheme: dark)', `(resolution: ${devicePixelRatio}dppx)`]) { const m = matchMedia(q); listen(m, `matchMedia(${q})`, handlers(m)); }
  }
  // After the page has been put up: asking for all of them takes a few milliseconds.
  addEventListener('DOMContentLoaded', () => setTimeout(() => { try { others(); } finally { window.ArenaRaw.complete = true; } }, 0), { once: true });

  // ---- what the browser measures about this page by itself: event timing, paints, shifts, long frames and who caused them ----
  const kindOfSource = url => (!url ? 'none' : url.startsWith(`${location.origin}/s/`) ? 'own' : /^[a-z-]+-extension:/.test(url) ? 'extension' : 'other');
  function measured(entry) {
    if (stopped) return;
    const id = ++seq, type = `performance/${entry.entryType.replace(/-/g, '')}`;
    add(type, kindOf(entry), 'PerformanceObserver', { '#': id, t: time(at(entry.startTime)), ...fields({}, entry) });
    for (const s of entry.scripts ?? []) add(`${type}`.replace('performance/', 'script/'), kindOf(s), 'PerformanceObserver', { of: id, t: time(at(s.startTime)), ...fields({}, s), source_kind: kindOfSource(s.sourceURL) });
  }
  // Marks belong to whoever sets them; resources are on the server and in performance.getEntries().
  for (const type of PerformanceObserver.supportedEntryTypes ?? []) {
    if (/^(mark|measure|resource)$/.test(type)) continue;
    try { new PerformanceObserver(list => list.getEntries().forEach(measured)).observe({ type, buffered: true, ...(type === 'event' ? { durationThreshold: 16 } : {}) }); } catch { /* a kind that has to be asked for in another way */ }
  }

  // ---- sending ----
  /**
   * A batch lies in sessionStorage until the server has it. When a page is left faster than its last batch goes out, or with
   * more than the browser carries on, the next page of this tab sends it. The server writes a batch once, however often it comes.
   */
  const SHELF = 'arena-unsent:';
  const shelf = { put(id, body) { try { sessionStorage.setItem(SHELF + id, body); } catch { /* no storage here */ } }, drop(id) { try { sessionStorage.removeItem(SHELF + id); } catch { /* likewise */ } }, left() { try { return Object.entries(sessionStorage).filter(([k]) => k.startsWith(SHELF)).map(([k, v]) => [k.slice(SHELF.length), v]); } catch { return []; } } };
  async function post(id, body) {
    let keepalive = body.length < KEEP_MAX;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const res = await fetch(`${page.base}/c/stream`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive });
        if ([401, 410, 413, 507].includes(res.status)) { stopped = true; tables = new Map(); }
        if (res.status < 500 && res.status !== 429) { shelf.drop(id); return; }
      } catch { if (keepalive) { keepalive = false; continue; } } // too much kept alive at once, or offline
      await new Promise(r => setTimeout(r, 400 * 2 ** attempt));
    }
  }
  function send(list) {
    const id = `${pageLoad}:${++batch}`, body = JSON.stringify({ session: page.session, page_load: pageLoad, page: page.page, task_id: page.task_id, batch, tables: list });
    shelf.put(id, body);
    return post(id, body);
  }
  for (const [id, body] of shelf.left()) void post(id, body);
  function flush() {
    if (!rows || stopped) return Promise.resolve();
    const out = [...tables.values()].map(t => ({ ...t, cols: ArenaColumns.encode(t.cols) })); tables = new Map(); rows = 0;
    const lists = [[]]; let size = 0;
    for (const t of out) { const n = JSON.stringify(t).length; if (size && size + n > KEEP_MAX - 1000) { lists.push([]); size = 0; } lists[lists.length - 1].push(t); size += n; }
    return Promise.all(lists.map(send));
  }
  setInterval(() => void flush(), 2000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void flush(); });
  addEventListener('pagehide', () => void flush());

  window.ArenaRaw = { add, flush, heard, complete: false };
})();
