import { Picture, hsl, moved } from '../src/paint.mjs';
import { SHAPES } from '../src/shapes.mjs';
import { FACE, HUES, TURNS, camera, dot, ground, minus, onFace, range, tones, turned } from '../src/draw-b.mjs';

// The eleven nets of a cube, as rows; a letter is a square.
const NETS = ['.x../xxxx/.x..', 'x.../xxxx/x...', 'x.../xxxx/.x..', 'x.../xxxx/..x.', 'x.../xxxx/...x', '.x../xxxx/..x.', 'xxx../..xxx', 'xx../.xx./..xx', 'xx../.xxx/.x..', 'xx../.xxx/..x.', 'xx../.xxx/...x'].map(n => n.split('/').flatMap((row, y) => [...row].flatMap((c, x) => (c === 'x' ? [[x, y]] : []))));
// No sign here looks the same after a quarter or half turn.
const SIGNS = ['arrow', 'heart', 'moon', 'drop', 'triangle', 'flag'], outline = name => (name === 'flag' ? [[-.6, -1], [.8, -.5], [-.3, 0], [-.3, 1], [-.6, 1]] : SHAPES[name]);
const SIZE = 128, UNIT = 44;

/** Folds a net away from the viewer: every square gets the side it ends on and the ways that were right and down on paper. */
export function fold(net) {
  const at = new Map([[net[0].join(), { out: [0, 0, -1], right: [1, 0, 0], down: [0, 1, 0] }]]), open = [net[0]];
  while (open.length) { const [x, y] = open.shift(), { out, right, down } = at.get([x, y].join()); for (const [dx, dy, next] of [[1, 0, { out: right, right: minus(out), down }], [-1, 0, { out: minus(right), right: out, down }], [0, 1, { out: down, right, down: minus(out) }], [0, -1, { out: minus(down), right, down: out }]]) { const key = [x + dx, y + dy].join(); if (at.has(key) || !net.some(c => c.join() === key)) continue; at.set(key, next); open.push([x + dx, y + dy]); } }
  return net.map(c => at.get(c.join()));
}
const place = (faces, m) => faces.map(f => ({ ...f, out: turned(m, f.out), right: turned(m, f.right), down: turned(m, f.down) }));
/** What a view shows, as text: sign and direction of the three faces towards the eye. */
const seen = (faces, eye) => faces.filter(f => dot(f.out, eye) > 0).map(f => `${f.out}:${f.id}:${f.down}`).sort().join('|');

/** A net and some cubes: which of them does it fold to? Every wrong cube shows three faces that no turn of the right one can show together. */
export default {
  id: 'turn-net', group: 'reason', mode: 'pick', skills: ['turn in mind', 'reason'], senses: ['sight'], instead: 'hear-count',
  like: { 'Next-Gen CAPTCHAs': 'Box Folding' },
  // `signs`: faces carry signs besides their colour. `wrong`: `opposite` shows two faces together that lie across from each other, `mirror` has the three right faces the wrong way round, `turned` has one face turned in its place. `hues`: how many colours.
  levels: [{ cubes: 4, nets: 1, signs: false, wrong: ['opposite'], hues: 6 }, { cubes: 4, nets: 6, signs: false, wrong: ['opposite'], hues: 6 }, { cubes: 4, nets: 11, signs: true, wrong: ['opposite', 'mirror'], hues: 6 }, { cubes: 6, nets: 11, signs: true, wrong: ['opposite', 'mirror', 'turned'], hues: 6 }, { cubes: 6, nets: 11, signs: true, wrong: ['mirror', 'turned', 'turned'], hues: 1 }],
  make({ rng, set, style }) {
    const t = tones(style), net = rng.pick(NETS.slice(0, set.nets)), first = rng.int(0, 359), hues = [...HUES, null], ids = rng.shuffle(range(6)), fill = id => { const h = set.hues === 1 ? first : hues[id]; return h === null ? [0, 0, style.dark ? .72 : .97] : [h, .6, set.hues === 1 ? .72 : .58]; };
    const faces = fold(net).map((f, i) => ({ ...f, id: ids[i] })), cam = camera(Math.PI / 4, .6, SIZE / 2, SIZE / 2, 66), true24 = new Set(TURNS.map(m => seen(place(faces, m), cam.eye)));
    const right = place(faces, rng.pick(TURNS)), shown = new Set([seen(right, cam.eye)]), cubes = [right];
    while (cubes.length < set.cubes) {
      let wrong = place(faces, rng.pick(TURNS)); const kind = rng.pick(set.wrong), front = rng.shuffle(wrong.filter(x => dot(x.out, cam.eye) > 0)), across = wrong.find(x => dot(x.out, front[1].out) < 0);
      if (kind === 'turned') wrong = wrong.map(x => (x === front[0] ? { ...x, right: x.down, down: minus(x.right) } : x));
      // Two faces change places: both in sight, or one in sight with the one across from its neighbour.
      else { const a = front[0], b = kind === 'mirror' ? front[1] : across; wrong = wrong.map(x => (x === a ? { ...x, id: b.id } : x === b ? { ...x, id: a.id } : x)); }
      const view = seen(wrong, cam.eye); if (true24.has(view) || shown.has(view)) continue; shown.add(view); cubes.push(wrong);
    }
    const paint = (p, id, map, k) => { const [h, s, l] = fill(id); p.polygon(map(FACE), hsl(h, s, l * k)); if (set.signs) p.polygon(map(moved(outline(SIGNS[id]), 0, 0, { scale: .62 })), hsl(h, .4, l > .5 ? .16 : .95)); const o = map(FACE); p.line([...o, o[0]], 1.6, hsl(0, 0, .12)); };
    const w = Math.max(...net.map(c => c[0])) + 1, h = Math.max(...net.map(c => c[1])) + 1, show = new Picture(w * UNIT + 8, h * UNIT + 8, [0, 0, 0, 0]), assets = {}, order = rng.shuffle(range(set.cubes));
    net.forEach(([x, y], i) => paint(show, ids[i], o => moved(o, 4 + UNIT * (x + .5), 4 + UNIT * (y + .5), { scale: UNIT / 2 }), 1)); assets.net = show.png();
    order.forEach((from, i) => { const p = ground(new Picture(SIZE, SIZE, t.ground), rng, style, .5); for (const f of cubes[from]) if (dot(f.out, cam.eye) > 0) paint(p, f.id, o => onFace(cam, [0, 0, 0], f, o), f.out[1] < 0 ? 1.06 : f.out[2] < 0 ? .96 : .84); assets[`cube${i}`] = p.png(); });
    return { ask: { key: 'turn-net' }, view: { show: { src: 'net', w: show.width, h: show.height }, tiles: order.map((_, i) => ({ src: `cube${i}`, w: SIZE, h: SIZE })), columns: 2, many: false }, assets, truth: { chosen: [order.indexOf(0)] } };
  },
  judge(answer, truth) { if (!Array.isArray(answer) || answer.length !== 1 || !Number.isInteger(answer[0])) return { form: false }; return { right: answer[0] === truth.chosen[0] }; },
  solve: truth => truth.chosen,
  guess: (view, rng) => [rng.int(0, view.tiles.length - 1)],
};
