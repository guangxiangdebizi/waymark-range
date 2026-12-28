// Asks a browser what it offers, for completeness.test.mjs. Written apart from public/fp/surface.js on purpose: the two must
// come to the same result by themselves. Runs in a page and in a worker.
globalThis.askBrowser = async () => {
  'use strict';
  const g = globalThis, page = typeof document === 'object', out = { values: [], getters: {}, objects: [], functions: {}, methods: [], events: {}, tags: [] };
  const own = k => /^Arena[A-Z]/.test(k) || k === 'askBrowser';
  const isNode = v => { try { return typeof v.nodeType === 'number'; } catch { return false; } }, isGlobal = v => { try { return v === g || v.window === v; } catch { return true; } };
  // 1. Every interface with its members, and every namespace.
  for (const name of Object.getOwnPropertyNames(g)) {
    if (own(name) || /^\d+$/.test(name)) continue;
    const d = Object.getOwnPropertyDescriptor(g, name), v = d.value;
    out.functions[name] = null;
    if ((typeof v !== 'function' && typeof v !== 'object') || v === null || isNode(v) || isGlobal(v)) continue;
    const members = Reflect.ownKeys(v).filter(k => typeof k === 'string' && !['length', 'name', 'prototype', 'arguments', 'caller'].includes(k)).map(k => `${name}.${k}`);
    if (typeof v === 'function' && v.prototype) { members.push(...Object.getOwnPropertyNames(v.prototype).map(k => `${name}.prototype.${k}`)); if (!(typeof Event === 'function' && (v === Event || v.prototype instanceof Event))) out.getters[name] = Object.getOwnPropertyNames(v.prototype).filter(k => Object.getOwnPropertyDescriptor(v.prototype, k).get); }
    out.functions[name] = members;
    for (const k of Object.getOwnPropertyNames(v)) { const m = Object.getOwnPropertyDescriptor(v, k); if (typeof v === 'function' && typeof m.value === 'function' && !/^[A-Z]/.test(k) && k !== 'prototype') out.methods.push(`${name}.${k}`); }
  }
  // 2. Every value that hangs on the global through getters; breadth first, so that the shortest path names it.
  const seen = new Set([g]), queue = [[g, '', 0]], reached = new Set();
  const classes = o => { for (let q = Object.getPrototypeOf(o); q; q = Object.getPrototypeOf(q)) { const n = q[Symbol.toStringTag]; if (typeof n === 'string') reached.add(n); } };
  while (queue.length) {
    const [o, path, depth] = queue.shift(), keys = new Set(); classes(o);
    if (page && o instanceof EventTarget && !isNode(o) || !page && o === g) { const on = new Set(); for (let q = o; q; q = Object.getPrototypeOf(q)) for (const k of Object.getOwnPropertyNames(q)) if (/^on[a-z]/.test(k)) on.add(k.slice(2)); out.events[path || 'window'] = [...on]; }
    for (let q = o; q && q !== Object.prototype && q !== Function.prototype && q !== Array.prototype; q = Object.getPrototypeOf(q)) for (const k of Object.getOwnPropertyNames(q)) {
      if (keys.has(k) || k === 'constructor' || (path === '' && (own(k) || /^\d+$/.test(k)))) continue; keys.add(k);
      const d = Object.getOwnPropertyDescriptor(q, k); if (!d) continue;
      const at = path ? `${path}.${k}` : k;
      if (typeof d.value === 'function') { if (!/^[A-Z]/.test(k)) out.methods.push(at); continue; }
      if (!d.get && q !== o) continue; // a constant of the interface
      let v; try { v = o[k]; } catch { out.values.push(at); continue; }
      if (v !== null && typeof v === 'object' && !isGlobal(v) && !(isNode(v) && v !== g.document) && depth < 5) { if (!seen.has(v)) { seen.add(v); queue.push([v, at, depth + 1]); } } else out.values.push(at);
    }
  }
  out.objects = [...reached];
  // 3. The events of the tree: at whatever kind of node the browser has a handler for them.
  if (page) {
    const tree = new Set(out.events.window); for (const name of Object.getOwnPropertyNames(g)) { const p = Object.getOwnPropertyDescriptor(g, name).value?.prototype; if (p && isNode(Object.create(p)) || p instanceof Node || p === Node?.prototype) for (const k of Object.getOwnPropertyNames(p)) if (/^on[a-z]/.test(k)) tree.add(k.slice(2)); }
    performance.eventCounts?.forEach((_n, k) => tree.add(k)); out.events.window = [...tree];
  }
  return out;
};
