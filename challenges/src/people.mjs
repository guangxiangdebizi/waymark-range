// People on the same challenges: the line every other visitor is measured against. Each person agrees first, gets a set of
// challenges that fills the emptiest cells of the plan, may skip any, and can take everything back with a code.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { FAMILIES, LEVELS } from './families.mjs';
import { rng } from './rng.mjs';

export const CONSENT = '1';
const read = file => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);

export class People {
  /** `each`: challenges a person gets. No kind comes twice for one person: the second time would measure practice. */
  constructor(folder, { each = 20, questions = null, lang = null, families = questions ? [...new Set(questions.map(q => q.family))].sort() : [...FAMILIES.values()].filter(f => !['silent', 'elsewhere'].includes(f.group)).map(f => f.id), epoch = 0, clock = Date.now } = {}) {
    // `questions`: those of a frozen set, [{ id, family, level, seed, epoch }]. Then people get the very questions that models got, in the language of the set.
    mkdirSync(folder, { recursive: true }); Object.assign(this, { file: join(folder, 'people.jsonl'), each: Math.min(each, families.length), families, questions, lang, epoch, clock });
  }
  #write(row) { appendFileSync(this.file, `${JSON.stringify(row)}\n`); }

  /** `traces`: may the movements be kept? A box of its own: whoever says no takes part all the same. */
  join({ consent, traces = false, lang = 'en', device = '' }) {
    if (consent !== CONSENT) throw new RangeError('Consent comes first');
    const who = randomBytes(9).toString('base64url'), seed = randomBytes(6).toString('hex'), r = rng(seed), rows = read(this.file), filled = new Map();
    // Whoever was given a cell and left before it still counts as given: otherwise cells that people run away from would look empty and be handed out again and again.
    for (const p of rows) if (p.type === 'joined') for (const x of p.plan) { for (const k of [`${x.family}/${x.level}`, x.id]) filled.set(k, (filled.get(k) ?? 0) + 1); }
    const cells = r.shuffle(this.families).map(family => { if (this.questions) { const n = q => filled.get(q.id) ?? 0, q = r.shuffle(this.questions.filter(x => x.family === family)).sort((a, b) => n(a) - n(b))[0]; return { q, n: n(q) }; } const levels = r.shuffle(Array.from({ length: LEVELS }, (_, i) => i + 1)), level = levels.sort((a, b) => (filled.get(`${family}/${a}`) ?? 0) - (filled.get(`${family}/${b}`) ?? 0))[0]; return { family, level, n: filled.get(`${family}/${level}`) ?? 0 }; });
    const plan = r.shuffle(cells.sort((a, b) => a.n - b.n).slice(0, this.each)).map(({ family, level, q }, i) => q ?? { family, level, seed: `${seed}/${i}` });
    this.#write({ type: 'joined', who, at: this.clock(), consent, traces: Boolean(traces), lang: this.lang ?? lang, device, epoch: this.epoch, plan }); return { who, plan };
  }
  person(who) { const rows = read(this.file).filter(r => r.who === who), joined = rows.find(r => r.type === 'joined'); return joined ? { ...joined, done: rows.filter(r => r.type === 'trial') } : null; }
  /** One challenge is over: answered, skipped or out of time. `effort` 1 to 5 as the person says, or null. */
  trial(who, i, row) {
    const p = this.person(who); if (!p) throw new RangeError('Nobody by that code'); if (!p.plan[i] || p.done.some(d => d.i === i)) throw new RangeError('Not a challenge that is open');
    if (!['answered', 'skipped', 'late'].includes(row.outcome)) throw new RangeError('No such outcome');
    this.#write({ type: 'trial', who, i, at: this.clock(), epoch: p.epoch, ...p.plan[i], outcome: row.outcome, right: row.outcome === 'answered' ? row.right === true : null, off: row.off ?? null, took: row.took ?? null, pointer: row.pointer ?? null, effort: null, ...(p.traces && row.trace ? { trace: row.trace } : {}) });
  }
  effort(who, i, effort) { if (!Number.isInteger(effort) || effort < 1 || effort > 5) throw new RangeError('Effort is 1 to 5'); if (!this.person(who)?.done.some(d => d.i === i)) throw new RangeError('Not a challenge that is over'); this.#write({ type: 'effort', who, i, effort }); }
  /** Everything of a person goes, from the file itself. That somebody left is all that stays. */
  withdraw(who) { const rows = read(this.file), kept = rows.filter(r => r.who !== who); if (kept.length === rows.length) return false; const next = `${this.file}.new`; writeFileSync(next, [...kept, { type: 'withdrawn', at: this.clock() }].map(r => JSON.stringify(r)).join('\n') + '\n'); renameSync(next, this.file); return true; }
  all() { const rows = read(this.file), said = new Map(rows.filter(r => r.type === 'effort').map(r => [`${r.who}/${r.i}`, r.effort])); return { people: rows.filter(r => r.type === 'joined'), withdrawn: rows.filter(r => r.type === 'withdrawn').length, trials: rows.filter(r => r.type === 'trial').map(r => ({ ...r, effort: said.get(`${r.who}/${r.i}`) ?? null })) }; }
}

const middle = list => { const s = list.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
/** Per kind and level. Shown is the denominator: who skipped or ran out of time did not answer rightly. */
export function summary({ people, withdrawn, trials }) {
  const cells = new Map(); for (const p of people) for (const x of p.plan) { const k = `${x.family}/${x.level}`; if (!cells.has(k)) cells.set(k, { family: x.family, level: x.level, given: 0, rows: [] }); cells.get(k).given++; } for (const t of trials) cells.get(`${t.family}/${t.level}`)?.rows.push(t);
  return { people: people.length, finished: people.filter(p => trials.filter(t => t.who === p.who).length === p.plan.length).length, withdrawn, cells: [...cells.values()].map(({ rows, ...c }) => ({ ...c, shown: rows.length, right: rows.filter(r => r.right).length, skipped: rows.filter(r => r.outcome === 'skipped').length, late: rows.filter(r => r.outcome === 'late').length, ms: middle(rows.filter(r => r.outcome === 'answered').map(r => r.took)), effort: middle(rows.map(r => r.effort)) })).sort((a, b) => a.family.localeCompare(b.family) || a.level - b.level) };
}
