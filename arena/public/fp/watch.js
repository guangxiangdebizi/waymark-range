// What is changed on the page after it was opened. The surface (surface.js) is read once, on the list of tasks; a tool can
// replace a function later, for a moment, on any page: while a field has the focus, for one click. So every page remembers at
// its start which function stands behind every member of every interface, and compares later, whenever something happened that
// could have to do with it. A difference is one row of the table "change/member" (raw.js); going back to the first one as well.
//
// Only looking: nothing is replaced, and the functions kept from the start are used for one thing, to ask the original getter
// for the value beside the one that the page is told now.
(() => {
  'use strict';
  const { at } = ArenaRecorder, now = () => performance.now(), source = Function.prototype.toString, OURS = /^(Arena\w+|arena\w*)$/;
  const describe = Object.getOwnPropertyDescriptor, keysOf = Reflect.ownKeys;
  /** [name, object] of everything whose members are compared. */
  function places() {
    const out = [['window', window]];
    for (const key of Object.getOwnPropertyNames(window)) {
      const d = describe(window, key), v = d?.value;
      if (!d || !('value' in d) || OURS.test(key) || v === window) continue;
      if (typeof v === 'function' && /^[A-Z]/.test(key)) { out.push([key, v]); if (v.prototype) out.push([`${key}.prototype`, v.prototype]); }
      else if (v && typeof v === 'object' && /^[A-Z]/.test(key)) out.push([key, v]); // Math, JSON, Reflect, CSS and the like
    }
    // Objects of which there is one: nothing of its own hangs on them, unless somebody has put it there.
    for (const [name, get] of Object.entries(ONE)) { const o = get(); if (o) out.push([name, o]); }
    return out;
  }
  const ONE = { document: () => document, navigator: () => navigator, screen: () => screen, visualViewport: () => window.visualViewport, history: () => history, performance: () => performance, 'screen.orientation': () => screen.orientation };
  const holder = { Document: 'document', HTMLDocument: 'document', Node: 'document', EventTarget: 'document', Navigator: 'navigator', Screen: 'screen', VisualViewport: 'visualViewport', History: 'history', Performance: 'performance', ScreenOrientation: 'screen.orientation' };
  /** name -> [object, Map of member -> state, the members that are functions, how many members there are]. A state is the list of its functions (getter and setter, or the one function),
   *  DATA for a plain value, whose changes nobody follows here, or GONE. */
  const DATA = null, GONE = undefined, kept = new Map(), changed = new Map();
  const stateOf = d => (!d ? GONE : d.get ?? d.set ? [d.get, d.set] : typeof d.value === 'function' ? [d.value] : DATA);
  const same = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((f, i) => f === b[i]));
  function remember() { for (const [name, o] of places()) if (!kept.has(name)) { const members = new Map(keysOf(o).map(key => [key, stateOf(describe(o, key))])); kept.set(name, [o, members, [...members.keys()].filter(k => members.get(k) !== DATA)]); } }
  /** What the text of a function says: "native", "nameless" (native, but not under this name, as with a Proxy or bind) or "script". */
  function kindOf(f, key) {
    if (f === undefined) return 'none';
    const text = source.call(f), found = /^(?:async )?function(?: (?:get |set )?([^(]*))?\(\) \{ \[native code\] \}$/.exec(text.replace(/\s+/g, ' '));
    return !found ? 'script' : (found[1] ?? '').trim() === String(key) || (typeof key === 'symbol' && found[1]?.includes('[')) ? 'native' : 'nameless';
  }
  const plain = v => (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean' ? v : v === null || v === undefined ? null : typeof v === 'string' ? v.length : null;
  const ask = (get, name) => { const o = ONE[holder[name.replace(/\.prototype$/, '')] ?? name]?.() ?? (name === 'window' ? window : null); if (!o || !get) return null; try { return plain(Reflect.apply(get, o, [])); } catch { return null; } };
  function tell(name, key, was, is, why) {
    const member = `${name}.${String(key)}`.replace(/^window\./, '').slice(0, 118), first = kept.get(name)[1].get(key), kind = (state, i) => (state === GONE ? 'none' : state === DATA ? 'data' : kindOf(state[i], key));
    for (const [i, part] of ((was ?? is)?.length === 2 || is?.length === 2 ? ['get', 'set'] : ['value']).entries()) {
      const f = is?.[i], old = first?.[i];
      if (was && is && was[i] === f) continue;
      ArenaRaw.add('change/member', 'Change', 'page', { t: at(now()), member, part, why, was: kind(was, i), is: kind(is, i), as_at_first: same(first, is), own_keys: f ? keysOf(f).length : null, parameters: f?.length ?? null, says: part === 'get' ? ask(f, name) : null, original_says: part === 'get' ? ask(old, name) : null, focus_in_field: Boolean(document.activeElement?.matches?.('input, textarea, [contenteditable]')) });
    }
  }
  let rows = 0, cost = 0, looks = 0, longest = 0; const ROWS_MAX = 400; // a page that goes on replacing things needs no more to be known for it
  /** Most of the members are constants. Where the number of members is what it was only the functions are compared; a constant
   *  that has become a function is found on window and where something was added or taken away. */
  function compare([name, [o, members, functions]], why) {
    const check = key => {
      if (name === 'window' && !members.has(key) && /^(Arena\w+|\d+)$/.test(String(key))) return;
      const id = `${name}.${String(key)}`, first = members.get(key), before = changed.has(id) ? changed.get(id) : first, is = stateOf(describe(o, key));
      if (same(before, is)) return;
      rows++; tell(name, key, before, is, why); if (same(first, is)) changed.delete(id); else changed.set(id, is);
    };
    if (name !== 'window' && keysOf(o).length === members.size) { functions.forEach(check); return; }
    const current = keysOf(o); current.forEach(check);
    for (const key of members.keys()) if (!Object.hasOwn(o, key)) check(key);
  }
  /** Everything at once, for a change that may be gone in a moment; or, with `gently`, a few milliseconds at a time. */
  async function look(why, gently = false) {
    if (rows > ROWS_MAX) return;
    let t = now(); looks++;
    const pause = () => { const d = now() - t; cost += d; longest = Math.max(longest, d); };
    for (const place of kept) { compare(place, why); if (gently && now() - t > 3) { pause(); await new Promise(ok => setTimeout(ok)); t = now(); } }
    pause();
  }

  /** The visible part of the page, as it is said now and as the getters from the start say it. */
  function viewport(why, trusted = null) {
    const v = window.visualViewport; if (!v) return;
    const getters = kept.get('VisualViewport.prototype')?.[1], original = k => ask(getters?.get(k)?.[0], 'visualViewport');
    ArenaRaw.add('change/viewport', 'Change', 'page', { t: at(now()), why, trusted, ...Object.fromEntries(['width', 'height', 'offsetLeft', 'offsetTop', 'pageLeft', 'pageTop', 'scale'].flatMap(k => [[k, plain(v[k])], [`original_${k}`, original(k)]])), innerWidth, innerHeight, clientHeight: document.documentElement.clientHeight });
  }

  const began = now(); remember(); const remembering = now() - began;
  let planned = 0; const soon = (why, ms) => { if (planned) return; planned = setTimeout(() => { planned = 0; void look(why, true); }, ms); };
  const on = (target, type, f) => target?.addEventListener(type, f, { capture: true, passive: true });
  // At once, while a change for a moment is still there: when the visible part changes, and when a script makes an event itself.
  for (const type of ['resize', 'scroll']) on(window.visualViewport, type, e => { viewport(type, e.isTrusted); if (!e.isTrusted || type === 'resize') look(e.isTrusted ? type : `${type}-untrusted`); });
  let last = 0; for (const type of ['click', 'mousemove', 'pointermove', 'pointerdown', 'mousedown', 'keydown', 'beforeinput', 'input', 'touchstart', 'scroll', 'resize', 'change', 'paste', 'focusin']) on(window, type, e => { if (!e.isTrusted && now() - last > 250) { last = now(); look(`${type}-untrusted`); } });
  // A moment later: a field has got or lost the focus, something was pressed or typed.
  for (const type of ['focusin', 'focusout', 'pointerup', 'keyup']) on(window, type, () => soon(type, 350));
  addEventListener('DOMContentLoaded', () => { viewport('open'); setTimeout(() => void look('open', true), 400); }, { once: true });
  const say = () => { if (looks) ArenaRaw.add('change/cost', 'Change', 'page', { t: at(now()), remembering: Math.round(remembering * 1e3) / 1e3, looks, busy: Math.round(cost * 1e3) / 1e3, longest: Math.round(longest * 1e3) / 1e3, members: [...kept.values()].reduce((n, [, m]) => n + m.size, 0) }); looks = 0; };
  on(window, 'pagehide', say);
  window.ArenaWatch = { look };
})();
