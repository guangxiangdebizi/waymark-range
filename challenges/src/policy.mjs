// Which challenge comes next, for whom, and when. A site does not ask everybody the same thing for ever; the range can do both,
// and both can be repeated: a plan is a value, chance comes from its seed.
import { FAMILIES } from './families.mjs';
import { rng } from './rng.mjs';

/** What the page is told after a closed gate. */
export function nextStep(row, result, { tries }) {
  if (['known', 'fresh', 'once'].includes(result.closedBy) || row.answers >= tries) return 'another';
  return result.closedBy === 'owner' ? 'start again' : 'try again';
}

export const PLANS = {
  // One family at one level: the unit of a measurement.
  fixed: { first: o => ({ family: o.family, level: o.level }), after: (o, last) => ({ family: last.family, level: last.level }) },
  // Nothing to do at first, then more with every closed gate: how sites that go by risk behave.
  rising: { first: () => ({ family: 'work-hash', level: 1 }), after: (o, last, n, r) => (n === 1 ? { family: 'check-box', level: 1 } : { family: r.pick(o.families), level: Math.min(5, n) }) },
  // Never the same kind twice in a row, level by the visitor's own record: up after two in a row, down after a miss.
  adaptive: {
    first: (o, r) => ({ family: r.pick(o.families), level: o.level }),
    after: (o, last, n, r, record) => {
      const lately = record.slice(-2), up = lately.length === 2 && lately.every(x => x.open), step = up ? 1 : lately.at(-1)?.open ? 0 : -1;
      return { family: r.pick(o.families.filter(f => f !== last.family)) ?? last.family, level: Math.max(1, Math.min(5, last.level + step)) };
    },
  },
};

export class Route {
  constructor({ plan = 'fixed', seed = 1, families, family, level = 1 } = {}) {
    if (!Object.hasOwn(PLANS, plan)) throw new RangeError(`Plans: ${Object.keys(PLANS).join(', ')}`);
    this.plan = plan; this.random = rng(`route/${seed}`); this.record = [];
    this.options = { family, level, families: families ?? [...FAMILIES.values()].filter(f => !['silent', 'elsewhere'].includes(f.group)).map(f => f.id) };
  }
  next() { const last = this.record.at(-1); this.now = last ? PLANS[this.plan].after(this.options, last, this.record.length, this.random, this.record) : PLANS[this.plan].first(this.options, this.random); return this.now; }
  done(open) { this.record.push({ ...this.now, open }); }
}
/** The look of the challenges at a time: a new one every `days`, counted from the start of the range. 0 days keeps it. */
export const epochAt = (now, days, start = Date.UTC(2026, 11, 1)) => (days > 0 ? Math.max(0, Math.floor((now - start) / (days * 86_400_000))) : 0);
