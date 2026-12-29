import { Picture, hsl } from '../src/paint.mjs';
import { THINGS, thing } from '../src/shapes.mjs';
import { block, ground, outlined, palette, range, tones } from '../src/draw-b.mjs';

const W = 300, TRAY = 52, HUES = { red: 2, yellow: 48, green: 130, blue: 215, purple: 280 }, WAYS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
/** One star and many boxes. The words say which box: by its colour, or by a way that starts at a thing. The picture alone does not tell, and the words alone do not either. */
export default {
  id: 'drag-place', group: 'move', mode: 'drag', skills: ['read', 'find', 'steer'], senses: ['sight'], instead: 'hear-count',
  like: { MirrorCAPTCHA: 'Drag Drop' },
  // `legs` is how many pieces the way has, `most` how many boxes a piece may go.
  levels: [{ columns: 3, rows: 2, legs: 0, most: 0, things: 0 }, { columns: 4, rows: 3, legs: 1, most: 1, things: 3 }, { columns: 4, rows: 4, legs: 1, most: 3, things: 5 }, { columns: 5, rows: 4, legs: 2, most: 3, things: 7 }, { columns: 6, rows: 5, legs: 3, most: 3, things: 10 }],
  make({ rng, set, style }) {
    const { columns, rows } = set, side = Math.min(66, Math.floor(W / columns)), t = tones(style), left = (W - side * columns) / 2, H = side * rows + TRAY, back = ground(new Picture(W, H, t.ground), rng, style, .5), middle = i => [left + side * (i % columns + .5), side * (Math.floor(i / columns) + .5)], all = range(columns * rows), box = (i, fill) => { const [x, y] = middle(i).map(v => v - side / 2); block(back, x + 2, y + 2, side - 4, side - 4, t.soft); block(back, x + 4, y + 4, side - 8, side - 8, fill); };
    let goal, ask;
    if (!set.legs) {
      const colours = rng.shuffle(Object.keys(HUES)), places = rng.shuffle(all); all.forEach(i => box(i, t.panel)); places.slice(0, colours.length).forEach((i, k) => box(i, hsl(HUES[colours[k]], .65, style.dark ? .5 : .6)));
      goal = places[0]; ask = { key: 'drag-place.colour', values: { colour: `colour.${colours[0]}` } };
    } else {
      const names = rng.shuffle(Object.keys(THINGS)).slice(0, set.things); let start, legs;
      // The way stays on the board, turns after every piece and does not end where it began.
      do {
        start = rng.pick(all); let c = start % columns, r = Math.floor(start / columns); legs = [];
        for (const k of range(set.legs)) { const way = rng.pick(Object.keys(WAYS).filter(w => !k || Boolean(WAYS[w][0]) !== Boolean(WAYS[legs[k - 1][0]][0]))), n = rng.int(1, set.most); legs.push([way, n]); c += WAYS[way][0] * n; r += WAYS[way][1] * n; if (c < 0 || r < 0 || c >= columns || r >= rows) { c = NaN; break; } }
        goal = r * columns + c;
      } while (!Number.isInteger(goal) || goal === start);
      const places = [start, ...rng.shuffle(all.filter(i => i !== start && i !== goal))].slice(0, set.things); all.forEach(i => box(i, t.panel));
      names.forEach((name, k) => thing(back, name, ...middle(places[k]), side * .33, palette(rng.int(0, 359), style.dark)));
      ask = { key: 'drag-place', values: { thing: `thing.${names[0]}`, steps: legs.map(([way, n]) => `step.${way}.${n}`) } };
    }
    const star = outlined(new Picture(38, 38, [0, 0, 0, 0]), 'star', 19, 19, 17, t.mark, t.ink, 1.4);
    return { ask, view: { back: { src: 'back', w: W, h: H }, items: [{ src: 'star', w: 38, h: 38, x: rng.int(40, W - 40), y: H - TRAY / 2 }] }, assets: { back: back.png(), star: star.png() }, truth: { goal: middle(goal), half: side / 2 } };
  },
  // The middle of the star has to lie in the box: that is what somebody sees who lets it go.
  judge(answer, truth) { if (!Array.isArray(answer) || answer.length !== 1 || !Array.isArray(answer[0]) || answer[0].length !== 2 || !answer[0].every(Number.isFinite)) return { form: false }; const [[x, y]] = answer, off = Math.max(Math.abs(x - truth.goal[0]), Math.abs(y - truth.goal[1])); return { right: off < truth.half, off: Math.round(off * 10) / 10 }; },
  solve: truth => [truth.goal],
  guess: (view, rng) => [[rng.int(10, view.back.w - 10), rng.int(10, view.back.h - TRAY - 10)]],
};
