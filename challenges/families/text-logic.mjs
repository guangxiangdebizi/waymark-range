import { places } from '../src/draw-c.mjs';
import { words } from '../src/words.mjs';

const keys = (name, n) => Array.from({ length: n }, (_, i) => `${name}.${i}`), PEOPLE = keys('person', 10), EVENTS = keys('event', 7), CASES = keys('case', 5), ROOMS = keys('room', 6), GOODS = keys('good', 8), DAYS = keys('day', 7);
/**
 * Each gives lines of text, a question and the choices with the right one first. `facts` is how many things are told, `turned` the
 * share of them told the other way round, `deep` whether the question is about something in between instead of an end.
 */
const PLANS = {
  // Who is taller, older, earlier; what stands left of what. Neighbours are told in a mixed order.
  order(rng, set, say, name) {
    const by = rng.pick(['tall', 'old', 'early', 'row']), all = rng.shuffle(by === 'row' ? GOODS : PEOPLE).slice(0, set.facts + 1), rank = set.deep ? rng.int(1, Math.min(2, all.length - 2)) : rng.pick([0, all.length - 1]);
    const lines = all.slice(1).map((b, i) => (rng.next() < set.turned ? say(`order.${by}.less`, { a: b, b: all[i] }) : say(`order.${by}.more`, { a: all[i], b })));
    return { lines: rng.shuffle(lines), question: say(`order.${by}.${rank === 0 ? 'first' : rank === all.length - 1 ? 'last' : `place${rank + 1}`}`), choices: [all[rank], ...rng.shuffle(all.filter((_, i) => i !== rank)).slice(0, 3)].map(name) };
  },
  // One event after or before another, by days.
  days(rng, set, say, name) {
    const events = rng.shuffle(EVENTS).slice(0, set.facts), at = [rng.int(0, 6)], lines = [say('days.on', { a: events[0], day: DAYS[at[0]] })];
    for (let i = 1; i < events.length; i++) { const n = rng.int(2, set.deep ? 9 : 4), before = rng.next() < set.turned; at.push(at[i - 1] + (before ? -n : n)); lines.push(say(before ? 'days.before' : 'days.after', { a: events[i], b: events[i - 1], n })); }
    const day = (at.at(-1) % 7 + 7) % 7; return { lines: set.deep ? rng.shuffle(lines) : lines, question: say('days.ask', { a: events.at(-1) }), choices: [day, ...rng.shuffle([0, 1, 2, 3, 4, 5, 6].filter(d => d !== day)).slice(0, 3)].map(d => name(DAYS[d])) };
  },
  // Things that follow one another on one afternoon.
  clock(rng, set, say) {
    const events = rng.shuffle(EVENTS).slice(0, set.facts), time = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; let at = rng.int(9 * 4, 15 * 4) * 15; const lines = [];
    events.forEach((e, i) => { const n = rng.int(2, set.deep ? 13 : 6) * (set.deep ? 5 : 10); lines.push(i ? say('clock.next', { a: e, n }) : say('clock.first', { a: e, time: time(at), n })); at += n; });
    return { lines, question: say('clock.ask', { a: events.at(-1) }), choices: [at, ...rng.shuffle([at - 10, at + 10, at + 20, at - 20, at + 60]).slice(0, 3)].map(time) };
  },
  // Where a thing is after it was put into something and carried about.
  carried(rng, set, say, name) {
    const cases = rng.shuffle(CASES).slice(0, 2), rooms = rng.shuffle(ROOMS).slice(0, 4), good = rng.pick(GOODS), who = rng.shuffle(PEOPLE), stands = [0, 1]; let inside = rng.int(0, 1);
    const lines = [say('carried.stands', { a: cases[0], room: rooms[0] }), say('carried.stands', { a: cases[1], room: rooms[1] }), say('carried.in', { who: who[0], good, a: cases[inside] })];
    for (let i = 1; i < set.facts; i++) {
      // Some of what happens is about the other case and changes nothing for the thing.
      if (i > 1 && rng.next() < set.turned) { inside = 1 - inside; lines.push(say('carried.over', { who: who[i], good, a: cases[1 - inside], b: cases[inside] })); }
      else { const c = i === 1 || rng.chance(.6) ? inside : 1 - inside, to = rng.pick([0, 1, 2, 3].filter(r => r !== stands[c])); stands[c] = to; lines.push(say('carried.to', { who: who[i], a: cases[c], room: rooms[to] })); }
    }
    return { lines, question: say('carried.ask', { good }), choices: [stands[inside], ...rng.shuffle([0, 1, 2, 3].filter(r => r !== stands[inside]))].map(r => name(rooms[r])) };
  },
};
/** A small question told in words. Nothing to see and nothing to hear: a screen reader or a line of braille is enough. */
export default {
  id: 'text-logic', group: 'reason', mode: 'pick', skills: ['read', 'reason'], senses: [], instead: null, atLeast: 1200,
  like: { 'MCA-Bench': 'Common Sense', 'W3C, Inaccessibility of CAPTCHA': 'Logic Puzzles' },
  levels: [{ facts: 2, turned: 0, deep: false }, { facts: 3, turned: .3, deep: false }, { facts: 3, turned: .5, deep: true }, { facts: 4, turned: .5, deep: true }, { facts: 5, turned: .5, deep: true }],
  make({ rng, set, lang }) {
    const T = words(lang), name = key => T.ask({ key }), say = (key, values) => { const text = T.ask({ key, values }); return text[0].toUpperCase() + text.slice(1); };
    const plan = rng.pick(Object.keys(PLANS)), { lines, question, choices } = PLANS[plan](rng, set, say, name), order = rng.shuffle([...choices.keys()]);
    return { ask: { key: 'text-logic' }, view: { text: `${lines.join(T.id === 'zh' ? '' : ' ')}\n${question}`, tiles: order.map(i => ({ say: choices[i] })), columns: 2 }, assets: {}, truth: { chosen: [order.indexOf(0)], plan } };
  },
  judge: (answer, truth) => places(answer, truth.chosen),
  solve: truth => truth.chosen,
  guess: (view, rng) => [rng.int(0, view.tiles.length - 1)],
};
