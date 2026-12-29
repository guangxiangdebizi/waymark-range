import { shape } from '../src/shapes.mjs';
import { DOT, WAYS, back, board, film, mask, packed, places, streaming, tones, turning } from '../src/draw-c.mjs';

const SIZE = 40, FRAMES = 20, STEP = 90, SHOWN = ['triangle', 'cross', 'square', 'moon', 'heart'], TURNED = ['triangle', 'cross', 'square', 'heart']; // no circle: beside a square it would be a matter of opinion
/** Nine fields of dots, a figure in each that only its movement shows. Choose those with one shape, from level 4 with one shape and one way to turn. */
export default {
  id: 'watch-shape', group: 'motion', mode: 'pick', skills: ['see', 'follow in time', 'tell apart'], senses: ['sight'], instead: 'hear-odd', atLeast: 900,
  like: { 'Next-Gen CAPTCHAs': 'Spooky Shape Grid' },
  // turns: degrees a frame, 0 for figures that stand while their dots stream.
  levels: [{ kinds: 2, keep: 1, ground: 0, turns: 0 }, { kinds: 3, keep: .94, ground: 1, turns: 0 }, { kinds: 4, keep: .86, ground: 1, turns: 0 }, { kinds: 2, keep: .96, ground: 1, turns: 6 }, { kinds: 3, keep: .86, ground: 1, turns: 5 }],
  make({ rng, set, style }) {
    const kinds = rng.shuffle(set.turns ? TURNED : SHOWN).slice(0, set.kinds), wanted = kinds[0], clockwise = rng.chance(.5), look = tones(style), rate = set.turns * Math.PI / 180, hidden = [];
    const chosen = rng.shuffle([...Array(9).keys()]).slice(0, rng.int(2, 4)).sort((a, b) => a - b), rest = rng.shuffle([...Array(9).keys()].filter(i => !chosen.includes(i)));
    const fields = Array.from({ length: 9 }, (_, i) => {
      // With turning figures some have the right shape and turn the wrong way: looking at one of the two is not enough.
      const mine = chosen.includes(i), other = rest.indexOf(i), name = mine || (set.turns && other < 2) ? wanted : kinds[1 + other % (kinds.length - 1)], x = SIZE / 2, y = SIZE / 2, radius = 15;
      if (set.turns) { const turn = mine ? clockwise : other < 2 ? !clockwise : rng.chance(.5), from = rng.next() * 6; hidden.push({ turning: true, x: i % 3 * SIZE, y: Math.floor(i / 3) * SIZE, w: SIZE, h: SIZE, name, from, rate: turn ? rate : -rate }); return turning(rng, { size: SIZE, frames: FRAMES, keep: set.keep, draw: (p, a) => shape(p, name, x, y, radius, [0, 0, 0, 1], { turn: a }), rate: turn ? rate : -rate, from, lit: look.lit }); }
      const way = rng.pick(WAYS), figure = mask(SIZE, SIZE, p => shape(p, name, x + rng.int(-3, 3), y + rng.int(-3, 3), radius, [0, 0, 0, 1], { turn: (rng.next() - .5) * .4 })); hidden.push({ w: SIZE, h: SIZE, x: i % 3 * SIZE, y: Math.floor(i / 3) * SIZE, figure: packed(figure), way });
      return streaming(rng, { w: SIZE, h: SIZE, frames: FRAMES, keep: set.keep, figure, way, ground: back(way, set.ground), lit: look.lit });
    }), w = SIZE * 3;
    return { ask: { key: set.turns ? 'watch-shape-turning' : 'watch-shape', values: { what: `shape.${wanted}`, ...(set.turns ? { way: clockwise ? 'way.clockwise' : 'way.against' } : {}) } }, view: { board: { picture: { src: 'film', w: w * DOT, h: w * DOT, frames: FRAMES, step: STEP }, columns: 3, rows: 3 }, many: true }, assets: { film: film(board(fields, SIZE, 3), w, w, look, { columns: 3, rows: 3 }).png() }, truth: { chosen, hidden } };
  },
  judge: (answer, truth) => places(answer, truth.chosen),
  solve: truth => truth.chosen,
  guess: (_view, rng) => rng.shuffle([...Array(9).keys()]).slice(0, 3),
};
