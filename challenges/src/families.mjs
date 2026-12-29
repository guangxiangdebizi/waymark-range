// Every kind of challenge is one file in families/ that says what it is. Nothing else has to know it: the page, the gate, the
// runner and the report read this list. test/families.test.mjs holds every entry to the contract written in DESIGN.md.
import { readdirSync } from 'node:fs';
import { rng } from './rng.mjs';

const files = readdirSync(new URL('../families/', import.meta.url)).filter(f => f.endsWith('.mjs')).sort();
export const FAMILIES = new Map((await Promise.all(files.map(f => import(new URL(`../families/${f}`, import.meta.url))))).flatMap(m => m.default).map(f => [f.id, f]));

export const GROUPS = ['read', 'choose', 'point', 'move', 'count', 'reason', 'motion', 'hear', 'silent', 'elsewhere'];
export const MODES = ['type', 'pick', 'point', 'slide', 'drag', 'swap', 'hold', 'trace', 'react', 'check', 'work', 'token'];
/** What a visitor has to be able to do. The report sums over these, so that a weak spot has a name. */
export const SKILLS = ['see', 'read', 'tell apart', 'find', 'count', 'compare', 'turn in mind', 'follow in time', 'remember', 'reason', 'hear', 'steer', 'wait', 'compute'];
export const LEVELS = 5;
/** Kinds that ask something and show all it takes to answer. The others watch how a visitor behaves, or have the answer lie on another page. */
export const ASKS = [...FAMILIES.values()].filter(f => !['silent', 'elsewhere'].includes(f.group)).map(f => f.id);
/** All kinds in five parts, with every mode spread over them. Recorded movements are divided by the people who made them, and a kind
 * is only ever given movements of its own part: a detector that is judged on another part than it learned from has met neither. */
export const PARTS = 5;
const spread = [...FAMILIES.values()].sort((a, b) => (`${a.mode} ${a.id}` < `${b.mode} ${b.id}` ? -1 : 1)).map(f => f.id);
export const partOf = id => spread.indexOf(id) % PARTS;

/**
 * One challenge from its numbers. The same family, seed, level and epoch give the same challenge to the byte. The epoch is the
 * time axis of the range: a site changes the look of its challenges now and then, and whoever learned the old look by heart
 * meets a new one. `style` holds what an epoch may change; the question stays the same.
 */
export function compose(id, { seed = 1, level = 1, epoch = 0, lang = 'en', now = Date.UTC(2026, 11, 1) } = {}) {
  const family = FAMILIES.get(id);
  if (!family) throw new RangeError(`No such challenge: ${id}`);
  if (!Number.isInteger(level) || level < 1 || level > LEVELS) throw new RangeError(`Levels are 1 to ${LEVELS}`);
  const made = family.make({ rng: rng(`${id}/${seed}/${level}`), level, set: family.levels[level - 1], style: styleOf(epoch), lang, seed, now });
  return { family: id, mode: family.mode, seed, level, epoch, lang, ...made };
}

export function styleOf(epoch) {
  const r = rng(`style/${epoch}`), hue = epoch === 0 ? 210 : r.int(0, 359);
  return { epoch, hue, second: (hue + (epoch === 0 ? 150 : r.pick([120, 150, 180, 210]))) % 360, dark: epoch > 0 && r.chance(.35), grain: epoch === 0 ? 'dots' : r.pick(['dots', 'lines', 'patches', 'waves']), edge: epoch === 0 ? 'soft' : r.pick(['soft', 'hard', 'dashed']), piece: epoch === 0 ? 'square' : r.pick(['square', 'hexagon', 'star', 'cross', 'drop', 'heart']) };
}
