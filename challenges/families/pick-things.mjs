import { Picture, hsl } from '../src/paint.mjs';
import { ALIKE, THINGS, thing } from '../src/shapes.mjs';

const names = Object.keys(THINGS), kinds = [...new Set(names.map(n => THINGS[n].kind))];
/** Nine small pictures; choose all that show a thing, or from level 4 a kind of thing. */
export default {
  id: 'pick-things', group: 'choose', mode: 'pick', skills: ['see', 'tell apart'], senses: ['sight'], instead: 'hear-count',
  like: { 'Open CaptchaWorld': 'Image Recognition', 'MCA-Bench': '3x3 Grid Select', MirrorCAPTCHA: 'Image Recognition' },
  levels: [{ noise: 0, turn: .1, kind: false }, { noise: 14, turn: .4, kind: false }, { noise: 26, turn: .8, kind: false }, { noise: 26, turn: .8, kind: true }, { noise: 44, turn: 1.4, kind: true }],
  make({ rng, set, style }) {
    const size = 96, wanted = set.kind ? rng.pick(kinds) : rng.pick(names), fits = n => (set.kind ? THINGS[n].kind === wanted : n === wanted), count = rng.int(2, 4), places = rng.shuffle([...Array(9).keys()]), chosen = places.slice(0, count).sort((a, b) => a - b), assets = {};
    for (let i = 0; i < 9; i++) {
      const ground = hsl(rng.int(0, 359), .25, style.dark ? .28 : .86), p = new Picture(size, size, ground), h = rng.int(0, 359);
      thing(p, rng.pick(names.filter(n => fits(n) === chosen.includes(i) && !(ALIKE[wanted] ?? []).includes(n))), size / 2 + rng.int(-6, 6), size / 2 + rng.int(-6, 6), rng.int(28, 38), [hsl(h, .55, .5), hsl(h + rng.int(90, 220), .5, .7), hsl(h, .2, .2), hsl(130 + rng.int(-30, 30), .4, .42)], { turn: (rng.next() - .5) * 2 * set.turn, flip: rng.chance(.5) });
      if (set.noise) p.each((r, g, b) => { const n = (rng.next() - .5) * 2 * set.noise; return [r + n, g + n, b + n]; });
      assets[`tile${i}`] = p.png();
    }
    return { ask: { key: set.kind ? 'pick-kind' : 'pick-thing', values: { what: `${set.kind ? 'kind' : 'thing'}.${wanted}` } }, view: { tiles: [...Array(9).keys()].map(i => ({ src: `tile${i}`, w: size, h: size })), columns: 3, many: true }, assets, truth: { chosen } };
  },
  judge(answer, truth) { if (!Array.isArray(answer) || answer.some(i => !Number.isInteger(i))) return { form: false }; const got = [...new Set(answer)].sort((a, b) => a - b); return { right: got.join() === truth.chosen.join(), off: got.filter(i => !truth.chosen.includes(i)).length + truth.chosen.filter(i => !got.includes(i)).length }; },
  solve: truth => truth.chosen,
  guess: (view, rng) => view.tiles.map((_, i) => i).filter(() => rng.chance(1 / 3)),
};
