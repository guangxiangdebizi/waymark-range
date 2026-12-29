import { THINGS } from '../src/shapes.mjs';
import { MORE, draw, ground, paints, range, speckle } from '../src/draw-a.mjs';
import { samePlaces, someOf } from '../src/judge-a.mjs';

const SIZE = 96, ALL = [...Object.keys(THINGS), ...Object.keys(MORE)];
/** What is true of which things. Where two people might disagree the thing is in `doubt`, and it is not shown beside that question. */
const USES = {
  flies: { yes: 'plane bird butterfly' }, alive: { yes: 'tree flower cactus fish bird cat rabbit turtle butterfly' }, water: { yes: 'cup bottle bucket' }, grows: { yes: 'tree flower cactus' },
  wheels: { yes: 'car bicycle', doubt: 'plane' }, travel: { yes: 'car boat plane bicycle' }, light: { yes: 'lamp candle', doubt: 'tower' }, cuts: { yes: 'scissors knife' },
  eggs: { yes: 'bird fish turtle butterfly' }, legs: { yes: 'cat rabbit turtle' }, larger: { yes: 'house tower tree plane car boat', doubt: 'cactus bicycle fish turtle lamp' },
};
const holds = (use, name) => { const { yes, doubt = '' } = USES[use]; return yes.split(' ').includes(name) ? true : doubt.split(' ').includes(name) ? null : false; };
/** One rule is [use, wanted]. true: fits all, false: certainly breaks one, null: open. */
const fits = (rules, name) => { const all = rules.map(([use, wanted]) => { const h = holds(use, name); return h === null ? null : h === wanted; }); return all.includes(false) ? false : all.includes(null) ? null : true; };
const uses = Object.keys(USES), single = uses.map(u => [[u, true]]), pairs = opposite => uses.flatMap(a => uses.filter(b => a !== b && (opposite || a < b)).map(b => [[a, true], [b, !opposite]]));
/** Two rules are worth asking for only if each shuts out something that the other lets through. */
const works = rules => { const yes = ALL.filter(n => fits(rules, n)); return yes.length > 0 && rules.every(r => ALL.some(n => fits(rules, n) === false && fits(rules.filter(o => o !== r), n) === true)); };
const QUESTIONS = { single, both: pairs(false).filter(works), without: pairs(true).filter(works) };
/** Choose by what a thing is, does or is good for. The thing itself is not named. */
export default {
  id: 'pick-meaning', group: 'choose', mode: 'pick', skills: ['see', 'reason'], senses: ['sight'], instead: 'hear-count',
  like: { 'Open CaptchaWorld': 'Select Animal', MirrorCAPTCHA: 'Semantic Select' },
  // `rules` asked at once, and how many of them ask for the opposite.
  levels: [{ cells: 6, rules: 1, not: 0, turn: .1, noise: 0 }, { cells: 9, rules: 1, not: 0, turn: .3, noise: 12 }, { cells: 9, rules: 2, not: 0, turn: .4, noise: 20 }, { cells: 9, rules: 2, not: 1, turn: .7, noise: 26 }, { cells: 12, rules: 2, not: 1, turn: 1.2, noise: 40 }],
  make({ rng, set, style }) {
    const rules = rng.pick(set.rules === 1 ? QUESTIONS.single : set.not ? QUESTIONS.without : QUESTIONS.both), yes = ALL.filter(n => fits(rules, n)), no = ALL.filter(n => fits(rules, n) === false), near = no.filter(n => rules.some(r => fits([r], n)));
    const chosen = rng.shuffle(range(set.cells)).slice(0, rng.int(2, Math.floor(set.cells / 2.2))).sort((a, b) => a - b), assets = {}, columns = 3, bag = { yes: [], near: [], no: [] };
    // Everything is shown once before anything comes again.
    const next = (name, list) => { if (!bag[name].length) bag[name] = rng.shuffle(list); return bag[name].pop(); };
    for (const i of range(set.cells)) {
      const p = ground(rng, style, SIZE, SIZE, .5), name = chosen.includes(i) ? next('yes', yes) : near.length && rng.chance(.6) ? next('near', near) : next('no', no);
      draw(p, name, SIZE / 2 + rng.int(-5, 5), SIZE / 2 + rng.int(-5, 5), rng.int(30, 38), paints(style, rng.int(0, 359)), { turn: (rng.next() - .5) * 2 * set.turn, flip: rng.chance(.5) }); assets[`tile${i}`] = speckle(p, rng, set.noise).png();
    }
    const says = ([use, wanted]) => `use.${wanted ? '' : 'not-'}${use}`;
    return { ask: { key: rules.length === 1 ? 'pick-meaning' : 'pick-meaning-two', values: { a: says(rules[0]), ...(rules[1] ? { b: says(rules[1]) } : {}) } }, view: { tiles: range(set.cells).map(i => ({ src: `tile${i}`, w: SIZE, h: SIZE })), columns, many: true }, assets, truth: { chosen } };
  },
  judge: (answer, truth) => samePlaces(answer, truth.chosen),
  solve: truth => truth.chosen,
  guess: (view, rng) => someOf(view.tiles.length, rng, 1 / 3),
};
