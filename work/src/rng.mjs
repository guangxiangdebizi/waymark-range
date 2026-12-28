/** Seeded numbers: the same seed gives the same world, the same faults and the same order of runs. */
export function rng(seed) {
  let a = 0; for (const c of String(seed)) a = Math.imul(a ^ c.charCodeAt(0), 2654435761) >>> 0;
  const next = () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (low, high) => low + Math.floor(next() * (high - low + 1));
  return {
    next, int, pick: list => list[int(0, list.length - 1)], chance: p => next() < p,
    shuffle(list) { const out = [...list]; for (let i = out.length - 1; i > 0; i--) { const j = int(0, i); [out[i], out[j]] = [out[j], out[i]]; } return out; },
    id: (n = 8) => Array.from({ length: n }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[int(0, 30)]).join(''),
    fork: name => rng(`${seed}/${name}`),
  };
}
