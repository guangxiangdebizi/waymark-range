import { wav } from '../src/paint.mjs';
import { RATE, Sound, pitch, places } from '../src/draw-c.mjs';

/** The same short tune several times, once with one tone changed. The buttons are plain numbers: who sees nothing at all can do it by keyboard. */
export default {
  id: 'hear-odd', group: 'hear', mode: 'pick', skills: ['hear', 'compare', 'remember'], senses: ['hearing'], instead: 'text-logic', atLeast: 1500,
  like: { 'W3C, Inaccessibility of CAPTCHA': 'Sound Output' },
  // apart: semitones between the changed tone and the right one.
  levels: [{ tunes: 4, tones: 1, apart: 9, noise: 0 }, { tunes: 4, tones: 2, apart: 7, noise: .02 }, { tunes: 5, tones: 3, apart: 5, noise: .05 }, { tunes: 5, tones: 3, apart: 4, noise: .1 }, { tunes: 6, tones: 4, apart: 3, noise: .15 }],
  make({ rng, set, style }) {
    const odd = rng.int(0, set.tunes - 1), where = rng.int(0, set.tones - 1), tune = Array.from({ length: set.tones }, () => rng.int(3, 12)), other = tune.map((s, i) => (i === where ? s + (rng.chance(.5) ? 1 : -1) * set.apart : s));
    const each = 260, pause = 620, long = set.tones * each + pause, sound = new Sound(400 + set.tunes * long);
    for (let i = 0; i < set.tunes; i++) (i === odd ? other : tune).forEach((s, k) => sound.tone(300 + i * long + k * each, 220, pitch(style, s), { timbre: 'string', loud: .4 }));
    sound.noise(rng, set.noise);
    return { ask: { key: 'hear-odd', values: { n: set.tunes } }, view: { sound: { src: 'sound', ms: sound.ms }, tiles: Array.from({ length: set.tunes }, (_, i) => ({ say: String(i + 1) })), columns: set.tunes > 5 ? 3 : set.tunes }, assets: { sound: wav(sound.samples, RATE) }, truth: { chosen: [odd] } };
  },
  judge: (answer, truth) => places(answer, truth.chosen),
  solve: truth => truth.chosen,
  guess: (view, rng) => [rng.int(0, view.tiles.length - 1)],
};
