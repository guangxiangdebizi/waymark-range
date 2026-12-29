import { Picture, sheet } from '../src/paint.mjs';
import { places, plain, speck } from '../src/draw-c.mjs';

const W = 240, H = 104, STEP = 90, SHOWN = 12, FLOOR = 74;
/** Cups that change places. One had a ball under it at the start: where is it after the last exchange? The film runs once. */
export default {
  id: 'watch-shells', group: 'motion', mode: 'pick', skills: ['follow in time', 'remember'], senses: ['sight'], instead: 'hear-odd', atLeast: 2000,
  like: { 'Pylyshyn & Storm 1988': 'tracking one of several equal things', 'W3C, Inaccessibility of CAPTCHA': 'Movement-Based and Video Game CAPTCHA' },
  // each: frames one exchange takes. Cups go to a place at most two away, so that no cup jumps farther in a frame than half the way to the next.
  levels: [{ cups: 3, exchanges: 3, each: 9 }, { cups: 3, exchanges: 5, each: 7 }, { cups: 4, exchanges: 6, each: 6 }, { cups: 4, exchanges: 8, each: 5 }, { cups: 5, exchanges: 10, each: 4 }],
  make({ rng, set, style }) {
    const look = plain(style), gap = W / set.cups, start = rng.int(0, set.cups - 1), end = rng.int(0, set.cups - 1), middle = i => gap * (i + .5);
    // Drawn until the ball ends where chance wants it, so that neither the start nor the middle says more about the end than anything else.
    let steps, ball, moved; do { steps = []; ball = start; moved = 0; while (steps.length < set.exchanges) { const a = rng.int(0, set.cups - 1), b = a + rng.pick([-2, -1, 1, 2]), last = steps.at(-1); if (b < 0 || b >= set.cups || (last && last.includes(a) && last.includes(b))) continue; steps.push([a, b]); if (ball === a || ball === b) { ball = ball === a ? b : a; moved++; } } } while (ball !== end || moved < set.exchanges / 3);
    const cup = (p, x, y) => { p.polygon([[x - 13, y - 20], [x + 13, y - 20], [x + 19, y + 18], [x - 19, y + 18]], look.main); p.polygon([[x - 18, y + 11], [x + 18, y + 11], [x + 19.5, y + 19], [x - 19.5, y + 19]], look.ink); };
    const scene = (cups, lift = 0) => { const p = new Picture(W, H, look.ground); p.rect(0, FLOOR + 16, W, H - FLOOR - 16, look.soft); if (lift) speck(p, middle(start), FLOOR + 9, 8, look.ink); for (const [x, y] of cups) cup(p, x, y); return p; }, still = [...Array(set.cups).keys()];
    const raised = lift => scene(still.map(i => [middle(i), FLOOR - (i === start ? lift : 0)]), lift), frames = [...Array(SHOWN).fill(0).map(() => raised(34)), raised(22), raised(10), scene(still.map(i => [middle(i), FLOOR]))];
    // One of the two passes behind and the other in front, so that it is seen who goes where.
    for (const [a, b] of steps) for (let k = 1; k <= set.each; k++) { const t = k / set.each, arch = Math.sin(Math.PI * t), one = middle(a) + (middle(b) - middle(a)) * t, two = middle(b) + (middle(a) - middle(b)) * t; frames.push(scene([[one, FLOOR - 24 * arch], ...still.filter(i => i !== a && i !== b).map(i => [middle(i), FLOOR]), [two, FLOOR + 9 * arch]])); }
    return { ask: { key: 'watch-shells' }, view: { board: { picture: { src: 'film', w: W, h: H, frames: frames.length, step: STEP, once: true }, columns: set.cups, rows: 1 } }, assets: { film: sheet(frames).png() }, truth: { chosen: [end], start, steps, covered: SHOWN + 3 } };
  },
  judge: (answer, truth) => places(answer, truth.chosen),
  solve: truth => truth.chosen,
  guess: (view, rng) => [rng.int(0, view.board.columns - 1)],
};
