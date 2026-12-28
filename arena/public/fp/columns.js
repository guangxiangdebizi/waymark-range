// Many readings of the same kind as columns: each column is written in the shortest of a few forms. Used by the page, by
// the server and by the tests; analyzer/range_analyzer/raw.py reads the same forms.
//
//   "=": [[v, "a b"], ...]  one entry for all columns with the same value in every row: a and b hold v
//   {"s": "x", "o": 120}    the same as the numeric column x (written before it), plus o
//   {"r": [[v, 3], ...]}    v three times, and so on
//   {"d": [5, 1, -2], "x": 10}   whole numbers, each the difference to the one before; divide the sums by x
//   {"v": [...]}            as they are
(root => {
  'use strict';
  const SCALES = [1, 10, 100, 1000, 10000];
  const whole = (v, x) => Math.abs(Math.round(v * x) - v * x) < 1e-6 * x;

  function encode(cols) {
    const out = { __proto__: null }, numeric = [], fixed = new Map();
    for (const [name, list] of Object.entries(cols)) {
      const n = list.length, first = list[0];
      if (list.every(v => v === first)) { const v = first ?? null; if (fixed.has(v)) fixed.get(v).push(name); else fixed.set(v, [name]); continue; }
      const numbers = list.every(v => typeof v === 'number' && Number.isFinite(v));
      if (numbers) {
        const twin = numeric.find(([, other]) => { const o = first - other[0]; return list.every((v, i) => Math.abs(v - other[i] - o) < 5e-5); });
        if (twin) { out[name] = { s: twin[0], o: Math.round((first - twin[1][0]) * 1e4) / 1e4 }; continue; }
        numeric.push([name, list]);
      }
      const runs = [];
      for (const v of list) { const last = runs[runs.length - 1]; if (last && last[0] === v) last[1]++; else runs.push([v, 1]); }
      if (runs.length * 3 <= n) { out[name] = { r: runs.map(([v, k]) => [v ?? null, k]) }; continue; }
      const x = numbers && SCALES.find(s => list.every(v => whole(v, s)));
      if (x) { let before = 0; out[name] = { d: list.map(v => { const k = Math.round(v * x), step = k - before; before = k; return step; }), ...(x > 1 ? { x } : {}) }; } else out[name] = { v: list.map(v => v ?? null) };
    }
    if (fixed.size) out['='] = [...fixed].map(([v, names]) => [v, names.join(' ')]);
    return { ...out };
  }

  /** The columns again as lists of n values. Throws when the forms do not fit together or when there are more than `max`. */
  function decode(coded, n, max = 1000) {
    const out = { __proto__: null }, bad = name => { throw new Error(`column ${name}`); };
    let room = max;
    for (const [name, f] of Object.entries(coded)) {
      let list;
      if (name !== '=' && --room < 0) bad(name);
      if (!f || typeof f !== 'object') bad(name);
      if (name === '=') { if (!Array.isArray(f)) bad(name); for (const [v, names] of f) for (const k of String(names).split(' ')) { if (--room < 0) bad(k); out[k] = Array(n).fill(v); } continue; }
      if ('s' in f) { const other = out[f.s]; if (!other || !Number.isFinite(f.o)) bad(name); list = other.map(v => Math.round((v + f.o) * 1e4) / 1e4); }
      else if (Array.isArray(f.r)) { list = []; for (const [v, k] of f.r) { if (!Number.isInteger(k) || k < 1 || list.length + k > n) bad(name); for (let i = 0; i < k; i++) list.push(v); } }
      else if (Array.isArray(f.d)) { let sum = 0; const x = f.x ?? 1; if (!SCALES.includes(x) || !f.d.every(Number.isInteger)) bad(name); list = f.d.map(d => (sum += d) / x); }
      else if (Array.isArray(f.v)) list = f.v; else bad(name);
      if (list.length !== n) bad(name);
      out[name] = list;
    }
    return { ...out };
  }
  root.ArenaColumns = Object.freeze({ encode, decode });
})(globalThis);
