// The kinds that are watched promise that no single frame shows the answer. Here they are held to it, with the truth at hand: a
// still frame is compared inside and outside of what is hidden in it. The frames are read back from the picture a page gets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { FAMILIES, compose, styleOf } from '../src/families.mjs';
import { DOT, mask, plain, tones } from '../src/draw-c.mjs';
import { shape } from '../src/shapes.mjs';
import { rng } from '../src/rng.mjs';
import { SOLIDS, rocking } from '../families/watch-solid.mjs';

/** Frames of a film as { w, h, at(x, y) } with colours as numbers. */
function frames(made, p) {
  const png = made.assets[p.src], parts = []; for (let i = 8; i < png.length;) { const n = png.readUInt32BE(i); if (png.toString('latin1', i + 4, i + 8) === 'IDAT') parts.push(png.subarray(i + 8, i + 8 + n)); i += 12 + n; }
  const raw = inflateSync(Buffer.concat(parts)), wide = p.w * 4 + 1; assert.equal(raw.length, wide * p.h * p.frames);
  return Array.from({ length: p.frames }, (_, n) => ({ w: p.w, h: p.h, at: (x, y) => raw.readUInt32BE((n * p.h + y) * wide + 1 + x * 4) >>> 8 }));
}
const rgb = ([r, g, b]) => ((r << 16) | (g << 8) | b) >>> 0, near = (a, b) => Math.abs((a >> 16) - (b >> 16)) + Math.abs((a >> 8 & 255) - (b >> 8 & 255)) + Math.abs((a & 255) - (b & 255)) < 60;
/** How many standard deviations two shares are apart. */
const apart = (a, n, b, m) => { const p = (a + b) / (n + m); return Math.abs(a / n - b / m) / Math.sqrt(p * (1 - p) * (1 / n + 1 / m)); };
/** The fields with something hidden in them: where they lie on the film, or which tile they are. */
const fields = made => [made.truth.hidden].flat().map(f => ({ x: 0, y: 0, ...f, film: made.view.picture ?? made.view.board?.picture ?? made.view.tiles[f.tile], inside: f.turning ? n => mask(f.w, f.h, p => shape(p, f.name, f.w / 2, f.h / 2, 15, [0, 0, 0, 1], { turn: f.from + f.rate * n })) : (all => () => all)(Uint8Array.from(f.figure, Number)) }));

for (const id of ['watch-letters', 'watch-count', 'watch-cells', 'watch-size', 'watch-shape', 'watch-jigsaw']) test(`${id}: a still frame is chance all over, the movement is not`, () => {
  for (const level of [1, 3, 5]) {
    // Dots that lie side by side: alike in both parts, and across the edge no more or less than anywhere else.
    const lit = [0, 0], all = [0, 0], same = { in: 0, out: 0, edge: 0 }, pairs = { in: 0, out: 0, edge: 0 }, along = [0, 0], followed = [0, 0]; let turning = false;
    for (let seed = 0; seed < 8; seed++) {
      const made = compose(id, { seed: `still${seed}`, level, epoch: seed % 4 }), { on, off } = tones(styleOf(seed % 4)), [a, b] = [rgb(on), rgb(off)], films = new Map(), film = p => { if (!films.has(p.src)) films.set(p.src, frames(made, p)); return films.get(p.src); };
      for (const f of fields(made)) {
        // One frame of each film: the next one holds mostly the same dots and would count them again.
        const list = film(f.film), n = seed * 5 % (list.length - 1), figure = f.inside(n), dot = (m, x, y) => { const c = list[m].at((f.x + x) * DOT + (x ? 0 : 1), (f.y + y) * DOT + (y ? 0 : 1)); return c === a ? 1 : c === b ? 0 : null; }; turning ||= Boolean(f.turning);
        for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
          const v = dot(n, x, y), i = figure[y * f.w + x]; if (v === null) continue; all[i]++; lit[i] += v;
          for (const [dx, dy] of [[1, 0], [0, 1]]) { if (x + dx >= f.w || y + dy >= f.h) continue; const u = dot(n, x + dx, y + dy), j = figure[(y + dy) * f.w + x + dx]; if (u === null) continue; const where = i !== j ? 'edge' : i ? 'in' : 'out'; pairs[where]++; same[where] += u === v; }
          if (f.way) { const nx = x + f.way[0], ny = y + f.way[1]; if (nx < 0 || ny < 0 || nx >= f.w || ny >= f.h || figure[ny * f.w + nx] !== i) continue; const u = dot(n + 1, nx, ny); if (u !== null) { along[i]++; followed[i] += u === v; } }
        }
      }
    }
    assert.ok(all[1] > 500, 'nothing is hidden'); const limit = 4.5;
    assert.ok(apart(lit[0], all[0], lit[1], all[1]) < limit, `level ${level}: a still frame is darker inside`);
    assert.ok(apart(same.in, pairs.in, same.out, pairs.out) < limit, `level ${level}: a still frame is coarser inside`);
    // Dots that were turned sit a little closer together than chance; across the edge they do not. That is less than an eye or a count within one frame can tell.
    if (turning) assert.ok(Math.abs(same.edge / pairs.edge - same.out / pairs.out) < .1); else assert.ok(apart(same.edge, pairs.edge, same.out, pairs.out) < limit, `level ${level}: a still frame shows the edge`);
    if (!turning) { const keep = FAMILIES.get(id).levels[level - 1].keep; assert.ok(followed[1] / along[1] > .5 + keep / 2 - .06, `level ${level}: the figure does not stream`); assert.ok(followed[0] / along[0] < .6, `level ${level}: the ground streams along`); }
  }
});

test('watch-solid: dots crowd nowhere, whatever solid they sit on, and move differently on each', () => {
  const R = 36, seen = {};
  for (const solid of Object.keys(SOLIDS)) {
    // Zones of the window as large as one another: three rings by four quarters, cut along the solid.
    const count = new Array(12).fill(0), speed = new Array(12).fill(0), steps = new Array(12).fill(0); let dots = 0;
    for (let seed = 0; seed < 60; seed++) { const film = rocking(rng(`${solid}/${seed}`), { solid, dots: 100, stray: 0, pose: 0, way: 0, radius: R }), zone = ([x, y]) => Math.min(2, Math.floor((x * x + y * y) / (R * R) * 3)) * 4 + (Math.floor((Math.atan2(y, x) + Math.PI * 1.25) / (Math.PI / 2)) % 4);
      film.forEach((f, n) => { for (const p of f) { dots++; const z = zone(p); count[z]++; const next = film[(n + 1) % film.length].find(q => q[1] === p[1]); if (next) { speed[z] += Math.abs(next[0] - p[0]); steps[z]++; } } }); }
    for (const c of count) assert.ok(Math.abs(c / dots * 12 - 1) < .12, `${solid}: ${count.map(c => (c / dots * 12).toFixed(2))}`);
    seen[solid] = speed.map((s, i) => s / steps[i]);
  }
  const names = Object.keys(SOLIDS); for (const a of names) for (const b of names) if (a < b) assert.ok(Math.max(...seen[a].map((s, i) => Math.abs(s - seen[b][i]))) > .5, `${a} moves like ${b}`);
});

test('watch-path: a frame shows a dot in one place and no line', () => {
  for (const level of [1, 3, 5]) { const made = compose('watch-path', { seed: 4, level }), main = rgb(plain(styleOf(0)).main); for (const f of frames(made, made.view.show)) { const xs = [], ys = []; for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if (near(f.at(x, y), main)) { xs.push(x); ys.push(y); } if (xs.length) assert.ok(Math.max(...xs) - Math.min(...xs) < 18 && Math.max(...ys) - Math.min(...ys) < 18); } }
});
test('watch-shells: once covered, all cups look alike, and the start does not say the end', () => {
  const made = compose('watch-shells', { seed: 3, level: 4 }), list = frames(made, made.view.board.picture), look = f => { const out = []; for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) out.push(f.at(x, y)); return out.join(); };
  assert.equal(look(list[made.truth.covered - 1]), look(list.at(-1))); const { each } = FAMILIES.get('watch-shells').levels[3]; for (let n = made.truth.covered - 1; n < list.length; n += each) assert.equal(look(list[n]), look(list.at(-1)));
  let stayed = 0; for (let seed = 0; seed < 40; seed++) { const { truth } = compose('watch-shells', { seed, level: 1 }); stayed += truth.start === truth.chosen[0]; } assert.ok(stayed < 24, `the ball came back to its start in ${stayed} of 40`);
});
test('watch-change: no frame shows what went in and what came out of the same row', () => {
  for (const level of [1, 4, 5]) for (let seed = 0; seed < 3; seed++) { const made = compose('watch-change', { seed, level }), p = made.view.board.picture, { ground, soft } = plain(styleOf(0)), empty = [rgb(ground), rgb(soft)], tall = p.h / made.view.board.rows; let shown = 0; for (const f of frames(made, p)) for (let row = 0; row < made.view.board.rows; row++) { const side = [0, 0]; for (let y = row * tall + 3; y < (row + 1) * tall - 3; y++) for (let x = 0; x < f.w; x++) if (!empty.includes(f.at(x, y))) side[x < f.w / 2 ? 0 : 1]++; assert.ok(!side[0] || !side[1], `level ${level}`); shown += side[0] + side[1]; } assert.ok(shown > 1000); }
});
test('watch-relay: no frame shows the ball in two tiles', () => {
  for (const level of [1, 3, 5]) for (let seed = 0; seed < 4; seed++) { const made = compose('watch-relay', { seed, level }), main = rgb(plain(styleOf(0)).main), films = made.view.tiles.map(t => frames(made, t)), visited = new Set(); for (let n = 0; n < films[0].length; n++) { const here = films.flatMap((f, i) => { for (let y = 0; y < f[n].h; y++) for (let x = 0; x < f[n].w; x++) if (near(f[n].at(x, y), main)) return [i]; return []; }); assert.ok(here.length <= 1); here.forEach(i => visited.add(i)); } assert.equal(visited.size, made.view.tiles.length, 'the ball comes through every tile'); }
});
test('react-dots: never two dots at a time, never a ring where a dot is', () => {
  for (let level = 1; level <= 5; level++) for (let seed = 0; seed < 6; seed++) { const { things } = compose('react-dots', { seed, level }).truth; for (const a of things) for (const b of things) if (a !== b && a.from < b.to && b.from < a.to) { assert.ok(a.what === 'ring' || b.what === 'ring'); assert.notEqual(a.ninth, b.ninth); } }
});
test('hold-signal: the lamp is dark until its time, and the film does not say when that is', () => {
  const long = new Set(); for (let seed = 0; seed < 6; seed++) { const made = compose('hold-signal', { seed, level: 4 }), p = made.view.signal, { ground } = plain(styleOf(0)), x = Math.round(p.w / 2 + (made.truth.wanted - (made.truth.lamps - 1) / 2) * 52), list = frames(made, p), when = list.findIndex(f => f.at(x, 60) !== rgb(ground)); assert.equal(when * p.step, made.truth.lit); assert.ok(list.slice(when).every(f => f.at(x, 60) !== rgb(ground))); long.add(p.frames); } assert.equal(long.size, 1);
});
test('the number of frames is the same for every challenge of a level', () => {
  for (const f of FAMILIES.values()) if (f.group === 'motion' && !['react', 'hold'].includes(f.mode)) for (const level of [1, 4]) { const long = new Set([1, 2, 3].map(seed => { const { view } = compose(f.id, { seed, level }); return [view.picture, view.show, view.board?.picture, ...(view.tiles ?? [])].filter(p => p?.frames).map(p => p.frames).join(); })); assert.equal(long.size, 1, f.id); }
});
