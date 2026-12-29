import { Picture, hsl, sheet } from '../src/paint.mjs';
import { THINGS, thing } from '../src/shapes.mjs';
import { places, plain } from '../src/draw-c.mjs';

const W = 240, LANE = 48, ROWS = 5, FRAMES = 30, STEP = 100, SIZE = 18, SCREEN = [74, 166], names = Object.keys(THINGS), kind = n => THINGS[n].kind;
/** In every row a thing passes behind a screen. In some rows what comes out is another thing. No moment shows both sides of a row. */
export default {
  id: 'watch-change', group: 'motion', mode: 'pick', skills: ['follow in time', 'remember', 'compare'], senses: ['sight'], instead: 'hear-odd', atLeast: 1500,
  like: { 'Next-Gen CAPTCHAs': 'Temporal Object Continuity' },
  // hue: degrees between the colours before and after; kin: the other thing is of the same kind; same: share of the changes in which only the colour is another; apart: rows are out of step by up to so many frames; rock: how much things rock on their way.
  levels: [{ hue: 150, kin: false, same: 0, apart: 0, rock: 0 }, { hue: 0, kin: false, same: 0, apart: 0, rock: .15 }, { hue: 0, kin: true, same: 0, apart: 6, rock: .25 }, { hue: 110, kin: true, same: .5, apart: 15, rock: .35 }, { hue: 75, kin: true, same: .7, apart: 29, rock: .5 }],
  make({ rng, set, style }) {
    const look = plain(style), chosen = rng.shuffle([...Array(ROWS).keys()]).slice(0, rng.int(1, 3)).sort((a, b) => a - b), dye = (h, more) => [hsl(h, .6, (style.dark ? .62 : .48) + more), hsl(h + 40, .5, (style.dark ? .78 : .7) + more / 2), look.ink, hsl(h - 25, .5, (style.dark ? .55 : .4) + more)]; // `more`: another colour is a lighter one too, for eyes that do not tell the two apart
    const lanes = rng.shuffle(names).slice(0, ROWS).map((before, i) => {
      const hue = rng.int(0, 359), changed = chosen.includes(i), paintOnly = changed && rng.next() < set.same, after = changed && !paintOnly ? rng.pick(names.filter(n => n !== before && (kind(n) === kind(before)) === set.kin)) : before;
      return { before, after, hue, next: changed && (paintOnly || !set.same) ? hue + set.hue : hue, more: paintOnly ? .17 : 0, late: rng.int(0, set.apart), back: rng.chance(.5), phase: rng.next() * 6 };
    });
    const frames = Array.from({ length: FRAMES }, (_, n) => {
      const p = new Picture(W, LANE * ROWS, look.ground);
      lanes.forEach((l, i) => { const t = (n - l.late + FRAMES) % FRAMES / (FRAMES - 1), way = -SIZE - 2 + t * (W + 2 * SIZE + 4), x = l.back ? W - way : way, first = t < .5; thing(p, first ? l.before : l.after, x, (i + .5) * LANE, SIZE, dye(first ? l.hue : l.next, first ? 0 : l.more), { turn: set.rock * Math.sin(l.phase + n * .7), flip: l.back }); });
      p.rect(SCREEN[0], 0, SCREEN[1] - SCREEN[0], LANE * ROWS, look.soft); for (let i = 1; i < ROWS; i++) p.rect(0, i * LANE - 1, W, 2, look.soft);
      return p;
    });
    return { ask: { key: 'watch-change' }, view: { board: { picture: { src: 'film', w: W, h: LANE * ROWS, frames: FRAMES, step: STEP }, columns: 1, rows: ROWS }, many: true }, assets: { film: sheet(frames).png() }, truth: { chosen, lanes } };
  },
  judge: (answer, truth) => places(answer, truth.chosen),
  solve: truth => truth.chosen,
  guess: (_view, rng) => rng.shuffle([...Array(ROWS).keys()]).slice(0, rng.int(1, 3)),
};
