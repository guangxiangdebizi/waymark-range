import { Picture, hsl, moved, ring } from '../src/paint.mjs';
import { ground, guessPlaces, judgePlaces, range, someOf, tones } from '../src/draw-b.mjs';

// Four scripts nobody writes. A sign is a list of choices, one for each place in its script; two signs that differ in one choice are neighbours.
const arc = (x, y, r, from, to, n = 14) => range(n + 1).map(i => { const a = (from + (to - from) * i / n) * Math.PI / 180; return [x + r * Math.cos(a), y + r * Math.sin(a)]; });
const SCRIPTS = {
  // A stem with twigs: up, down or none, left and right, at two heights.
  twigs: { places: [3, 3, 3, 3], draw: c => [[[0, -1], [0, 1]], ...c.flatMap((way, i) => { const x = i % 2 ? .65 : -.65, y = i < 2 ? -.45 : .35; return way ? [[[0, y], [x, y + (way === 1 ? -.45 : .45)]]] : []; })], fits: c => c.filter(Boolean).length >= 2 },
  // An open round with something in it and a tail below.
  rounds: { places: [4, 3, 3], draw: ([open, core, tail]) => [arc(0, -.2, .72, open * 90 + 40, open * 90 + 320, 20), ...(core === 1 ? [[[-.28, -.2], [.28, -.2]]] : core === 2 ? [ring(0, -.2, .2, 12)] : []).map(l => (core === 2 ? [...l, l[0]] : l)), ...(tail ? [[[0, .52], [0, .75], [tail === 1 ? -.6 : .6, 1]]] : [])], fits: () => true },
  // A frame that lacks one side or none, with bars.
  frames: { places: [5, 3, 3], draw: ([side, across, slant]) => [...[[[-.8, -.8], [.8, -.8]], [[.8, -.8], [.8, .8]], [[.8, .8], [-.8, .8]], [[-.8, .8], [-.8, -.8]]].filter((_, i) => i !== side), ...(across ? [[[-.8, across === 1 ? -.35 : .35], [.8, across === 1 ? -.35 : .35]]] : []), ...(slant ? [[[0, -.8], [0, slant === 1 ? -.2 : .8]]] : [])], fits: c => c[1] + c[2] > 0 },
  // A bar with a hook, a stroke or a loop hanging from it at three places.
  hanging: { places: [4, 4, 4], draw: c => [[[-1, -.8], [1, -.8]], ...c.flatMap((kind, i) => { const x = (i - 1) * .72; return kind === 1 ? [[[x, -.8], [x, .8]]] : kind === 2 ? [[[x, -.8], [x, .15], [x + .32, .55]]] : kind === 3 ? [[[x, -.8], [x, 0]], arc(x, .3, .28, -90, 270, 16)] : []; })], fits: c => c.filter(Boolean).length >= 2 },
};
const NAMES = Object.keys(SCRIPTS), same = (a, b) => a.script === b.script && a.choice.join() === b.choice.join();
const sign = (rng, script = rng.pick(NAMES)) => { let choice; do choice = SCRIPTS[script].places.map(n => rng.int(0, n - 1)); while (!SCRIPTS[script].fits(choice)); return { script, choice }; };
const neighbour = (rng, s) => { let choice; do { const i = rng.int(0, s.choice.length - 1); choice = s.choice.map((v, k) => (k === i ? rng.int(0, SCRIPTS[s.script].places[i] - 1) : v)); } while (choice.join() === s.choice.join() || !SCRIPTS[s.script].fits(choice)); return { script: s.script, choice }; };
const put = (p, s, x, y, size, fill, turn = 0) => { for (const stroke of SCRIPTS[s.script].draw(s.choice)) p.line(moved(stroke, x, y, { scale: size, turn }), Math.max(2.6, size * .17), fill); };

const SIZE = 96, SPOTS = { 1: [[48, 48]], 2: [[28, 30], [67, 66]], 3: [[27, 28], [69, 34], [44, 71]], 4: [[27, 27], [69, 27], [27, 69], [69, 69]] };
/** Signs of scripts that do not exist: nothing learned from writing helps, only comparing with the signs above. */
export default {
  id: 'pick-script', group: 'choose', mode: 'pick', skills: ['compare', 'find'], senses: ['sight'], instead: 'hear-count',
  like: { 'Next-Gen CAPTCHAs': 'Multi Script' },
  // `near` is how often a wrong sign differs from a wanted one in a single stroke.
  levels: [{ wanted: 1, each: 1, near: 0, turn: 0 }, { wanted: 1, each: 2, near: .3, turn: .12 }, { wanted: 2, each: 3, near: .4, turn: .2 }, { wanted: 2, each: 4, near: .6, turn: .3 }, { wanted: 3, each: 4, near: .8, turn: .45 }],
  make({ rng, set, style }) {
    const t = tones(style), wanted = rng.shuffle(NAMES).slice(0, set.wanted).map(s => sign(rng, s)), other = () => { let s; do s = rng.chance(set.near) ? neighbour(rng, rng.pick(wanted)) : sign(rng); while (wanted.some(w => same(w, s))); return s; };
    const chosen = someOf(rng, 9, rng.int(2, 5)), size = { 1: 27, 2: 18, 3: 16, 4: 15 }[set.each], assets = {}, show = new Picture(60 * set.wanted + 12, 64, t.panel);
    wanted.forEach((s, i) => put(show, s, 36 + 60 * i, 32, 19, t.mark));
    for (const i of range(9)) {
      const p = ground(new Picture(SIZE, SIZE, t.ground), rng, style, .5), at = rng.int(0, set.each - 1);
      SPOTS[set.each].forEach(([x, y], k) => put(p, chosen.includes(i) && k === at ? rng.pick(wanted) : other(), x + rng.int(-3, 3), y + rng.int(-3, 3), size, hsl(style.hue + 360 + rng.int(-60, 60), .5, style.dark ? .78 : .32), (rng.next() - .5) * 2 * set.turn));
      assets[`tile${i}`] = p.png();
    }
    assets.show = show.png();
    return { ask: { key: set.wanted > 1 ? 'pick-script.some' : 'pick-script' }, view: { show: { src: 'show', w: show.width, h: show.height }, tiles: range(9).map(i => ({ src: `tile${i}`, w: SIZE, h: SIZE })), columns: 3, many: true }, assets, truth: { chosen } };
  },
  judge: judgePlaces,
  solve: truth => truth.chosen,
  guess: guessPlaces(.4),
};
