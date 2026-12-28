export const orders = ['alternate-visual', 'alternate-text', 'visual', 'text'];
export const policies = ['fixed', 'adaptive'];
export const outcomes = ['correct', 'incorrect', 'skipped', 'timeout', 'cancelled'];
export const efforts = ['unspecified', 'light', 'moderate', 'high'];

export function protocol({ visits, order, policy, seconds, language = 'en' }) {
  if (!Number.isSafeInteger(visits * 2) || !Number.isInteger(visits) || visits < 1 ||
      !Number.isSafeInteger(seconds * 1000) || !Number.isInteger(seconds) || seconds < 0 ||
      !orders.includes(order) || !policies.includes(policy) ||
      !['en', 'zh'].includes(language)) throw new RangeError('Invalid study parameters');
  return Object.freeze({ visits, order, policy, seconds, language });
}

export function otherMode(mode) {
  return mode === 'visual' ? 'text' : 'visual';
}

export function schedule(config, index) {
  const visit = Math.floor(index / 2) + 1;
  let first = config.order.endsWith('text') ? 'text' : 'visual';
  if (config.order.startsWith('alternate-') && visit % 2 === 0) first = otherMode(first);
  return { visit, position: index % 2 + 1, planned: index % 2 ? otherMode(first) : first };
}

function count(rows) {
  const counts = Object.fromEntries(outcomes.map(k => [k, 0]));
  for (const row of rows) counts[row.outcome]++;
  return { ended: rows.length, answered: counts.correct + counts.incorrect, ...counts };
}

// No stimulus or selected answer enters the protocol. The UI reports one outcome.
export class Study {
  #config;
  #rows = [];
  #current;
  #stopped = false;
  #clock;
  #started;

  constructor(options, consent, clock = () => performance.now()) {
    if (consent !== true) throw new Error('Consent required');
    this.#config = protocol(options);
    this.#clock = clock;
  }

  get config() { return this.#config; }
  get current() { return this.#current && { ...this.#current }; }
  get last() { return this.#rows.at(-1) && { ...this.#rows.at(-1) }; }
  get done() { return this.#stopped || this.#rows.length === this.#config.visits * 2; }
  get remaining() {
    if (!this.#current || !this.#config.seconds) return null;
    return Math.max(0, this.#config.seconds * 1000 - (this.#clock() - this.#started));
  }

  begin() {
    if (this.#current || this.done) throw new Error('No trial available');
    const plan = schedule(this.#config, this.#rows.length);
    const previous = this.last?.outcome;
    const reason = this.#config.policy === 'fixed' ? 'fixed'
      : !previous ? 'first' : previous;
    const guided = ['incorrect', 'timeout', 'skipped'].includes(reason);
    this.#current = { ...plan, mode: plan.planned, switched: false, assignedGuidance: guided, guided, reason, overridden: false };
    this.#started = this.#clock();
  }

  expire() {
    if (this.remaining !== 0) return false;
    this.finish('timeout');
    return true;
  }

  change(kind) {
    if (!this.#current || this.expire()) return false;
    const now = this.#current;
    if (kind === 'mode') {
      now.mode = otherMode(now.mode);
      now.switched = true;
    } else if (kind === 'guidance') {
      now.guided = !now.guided;
      now.overridden = true;
    } else throw new Error('Unknown setting');
    return true;
  }

  finish(outcome) {
    if (!this.#current || !outcomes.includes(outcome)) throw new Error('Invalid trial outcome');
    const elapsed = this.#clock() - this.#started;
    const limit = this.#config.seconds * 1000;
    const expired = Boolean(limit && elapsed >= limit);
    if (outcome === 'timeout' && !expired) throw new Error('Not expired');
    if (outcome === 'cancelled') this.#stopped = true;
    this.#rows.push({
      ...this.#current, outcome: expired ? 'timeout' : outcome,
      elapsedMs: expired ? limit : Math.round(elapsed), effort: 'unspecified'
    });
    this.#current = undefined;
    this.#started = undefined;
  }

  rate(effort) {
    if (this.#current || !this.last || !efforts.includes(effort)) throw new Error('Invalid effort');
    this.#rows.at(-1).effort = effort;
  }

  stop() {
    if (this.#current) this.finish('cancelled');
    this.#stopped = true;
  }

  summary() {
    const rows = this.#rows;
    const planned = this.#config.visits * 2;
    const pending = Number(Boolean(this.#current));
    const started = rows.length + pending;
    return {
      schema: 'waymark-study/1',
      protocol: this.#config,
      state: this.#stopped ? 'stopped' : this.done ? 'complete' : 'incomplete',
      totals: { planned, started, pending, unstarted: planned - started, ...count(rows) },
      byPlannedMode: Object.fromEntries(['visual', 'text'].map(m => [m, count(rows.filter(r => r.planned === m))])),
      byFinalMode: Object.fromEntries(['visual', 'text'].map(m => [m, count(rows.filter(r => r.mode === m))])),
      trials: rows.map(row => ({ ...row }))
    };
  }

  withdraw() {
    this.#rows = [];
    this.#current = this.#started = undefined;
    this.#stopped = true;
  }
}
