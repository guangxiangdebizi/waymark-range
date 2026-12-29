import { Picture, wav } from '../src/paint.mjs';
import { RATE, Sound, pitch, places, plain, speck } from '../src/draw-c.mjs';

const W = 144, H = 72, TOP = 16; // semitones from the lowest to the highest tone
/** A tune, and several drawn as lines that rise and fall with the tones. Which one was played? Needs ears and eyes. */
export default {
  id: 'hear-melody', group: 'hear', mode: 'pick', skills: ['hear', 'compare', 'follow in time'], senses: ['sight', 'hearing'], instead: 'text-logic', atLeast: 1500,
  like: { 'W3C, Inaccessibility of CAPTCHA': 'Sound Output' },
  // changed: steps that go down where the played one goes up, or up where it goes down, at least; step: semitones from tone to tone, at least.
  levels: [{ tones: 4, lines: 3, changed: 2, step: 5, ms: 420 }, { tones: 5, lines: 4, changed: 2, step: 4, ms: 380 }, { tones: 6, lines: 4, changed: 1, step: 4, ms: 340 }, { tones: 7, lines: 6, changed: 1, step: 3, ms: 300 }, { tones: 8, lines: 6, changed: 1, step: 2, ms: 260 }],
  make({ rng, set, style }) {
    const look = plain(style), signs = () => Array.from({ length: set.tones - 1 }, () => (rng.chance(.5) ? 1 : -1)), differ = (a, b) => a.filter((s, i) => s !== b[i]).length;
    const tune = ways => { for (;;) { const out = [rng.int(0, TOP)]; for (const s of ways) out.push(out.at(-1) + s * rng.int(set.step, set.step + 3)); if (Math.min(...out) >= 0 && Math.max(...out) <= TOP) return out; } }, flat = ways => { let a = 0, low = 0, high = 0; for (const s of ways) { a += s * set.step; low = Math.min(low, a); high = Math.max(high, a); } return high - low <= TOP - 2; };
    let ways; do { ways = [signs()]; for (let k = 0; k < 400 && ways.length < set.lines; k++) { const more = ways.length === 1 || rng.chance(.4) ? signs() : ways[0].map(s => (rng.next() < set.changed / (set.tones - 1) ? -s : s)); if (flat(more) && ways.every(w => differ(w, more) >= set.changed)) ways.push(more); } } while (ways.length < set.lines || !flat(ways[0]));
    const tunes = ways.map(tune), order = rng.shuffle([...ways.keys()]), sound = new Sound(500 + set.tones * set.ms), assets = {};
    tunes[0].forEach((s, i) => sound.tone(300 + i * set.ms, set.ms * .85, pitch(style, s), { timbre: 'flute', loud: .5 }));
    order.forEach((t, i) => { const p = new Picture(W, H, look.ground), points = tunes[t].map((s, k) => [14 + k * (W - 28) / (set.tones - 1), H - 12 - s * (H - 24) / TOP]); p.line(points, 2.4, [...look.ink.slice(0, 3), .45]); for (const [x, y] of points) speck(p, x, y, 4, look.ink); assets[`line${i}`] = p.png(); });
    assets.sound = wav(sound.samples, RATE);
    return { ask: { key: 'hear-melody' }, view: { sound: { src: 'sound', ms: sound.ms }, tiles: order.map((_, i) => ({ src: `line${i}`, w: W, h: H })), columns: 2 }, assets, truth: { chosen: [order.indexOf(0)], tunes } };
  },
  judge: (answer, truth) => places(answer, truth.chosen),
  solve: truth => truth.chosen,
  guess: (view, rng) => [rng.int(0, view.tiles.length - 1)],
};
