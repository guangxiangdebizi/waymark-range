// Task instances. A seed changes the content, never the amount of work: the same number of characters to type, items to
// look through, clicks to make and pixels to drag. test/unit/tasks.test.mjs checks that over many seeds.
//
// make(kind, runSeed, rep, lang) -> { task_id, kind, rep, spec, key, difficulty }
//   spec is sent to the page; key (the right answers) stays on the server.
import { createHash } from 'node:crypto';
import { defaultLang, texts } from '../../i18n/index.mjs';
import { ARTICLE } from './article.mjs';

export const KINDS = ['form', 'search', 'read', 'shop', 'slider', 'drag', 'gesture'];
export const KIND_TITLES = texts[defaultLang].titles;

export class Rng {
  constructor(seed) { this.state = createHash('sha256').update(String(seed)).digest().readUInt32LE(0); }
  next() { // mulberry32 (public domain, Tommy Ettinger)
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(min, max) { return min + Math.floor(this.next() * (max - min + 1)); }
  pick(list) { return list[Math.floor(this.next() * list.length)]; }
  shuffle(list) { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = this.int(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  sample(list, n) { return this.shuffle(list).slice(0, n); }
}

const digits = (r, n) => Array.from({ length: n }, () => r.int(0, 9)).join('');

const makers = {
  form(r, d) {
    const username = `${r.pick(['maple', 'river', 'cedar', 'amber', 'ocean', 'lemon'])}_${r.pick(['fox', 'owl', 'elk', 'bee', 'cat', 'hen'])}${digits(r, 2)}`;
    const passphrase = `${r.pick(['Green', 'Brown', 'Quiet', 'Rapid', 'Sunny'])}-${r.pick(['table', 'cloud', 'stone', 'paper', 'train'])}-${digits(r, 3)}`;
    // The note tests a fixed amount of ASCII typing in both editions.
    const note = r.pick(d.notes.map(s => s.padEnd(27, '.').slice(0, 27)));
    const key = { username, passphrase, city: r.pick(d.cities.slice(0, 5)), plan: r.pick(d.plans), nickname: r.pick(d.nicknames), note };
    // The gap between finishing a field and the next one appearing; the list is the same, its order is not.
    const revealDelays = r.shuffle([300, 450, 600, 750, 900, 1050]);
    return { spec: { card: key, cities: d.cities, plans: d.plans, revealDelays }, key,
      difficulty: { fields: 7, typed_ascii: username.length + passphrase.length + note.length, typed_cjk: key.nickname.length, selects: 2, reveal_ms_total: revealDelays.reduce((a, b) => a + b, 0) } };
  },

  search(r, d) {
    const series = `${r.pick(['KT', 'MR', 'LB', 'PD', 'SV'])}-${digits(r, 2)}`;
    const other = r.sample(['QA-31', 'WN-58', 'HG-74', 'ZC-19'], 2);
    const thing = r.pick(d.things);
    const targetRank = 12, rows = [];
    const models = r.sample(Array.from({ length: 90 }, (_, i) => 110 + i * 10), 10);
    for (let i = 0; i < 20; i++) rows.push({ series, model: `${series}${models[Math.floor(i / 2)]}`, color: '' });
    // Each model comes in two colours, so the model alone does not settle it.
    for (let i = 0; i < 20; i += 2) [rows[i].color, rows[i + 1].color] = r.sample(d.colors, 2);
    const order = r.shuffle(rows), target = order[targetRank - 1];
    const noise = Array.from({ length: 24 }, (_, i) => ({ series: other[i % 2], model: `${other[i % 2]}${110 + i * 10}`, color: r.pick(d.colors) }));
    // Preserve the original opaque product IDs for both editions.
    const items = [...order, ...noise].map(it => {
      const originalColor = texts.zh.colors[d.colors.indexOf(it.color)];
      const id = `p${createHash('sha256').update(series + it.model + originalColor).digest('hex').slice(0, 8)}`;
      return { id, title: `${thing} ${it.model}`, color: it.color, series: it.series, price: r.int(60, 480) };
    });
    return { spec: { query: series, model: target.model, color: target.color, thing }, key: { id: items[targetRank - 1].id, items }, difficulty: { typed_ascii: series.length, results: 20, target_rank: targetRank, page_size: 8, colours_per_model: 2 } };
  },

  read(r, d) {
    const { paragraphs, questions } = ARTICLE(r, d.article);
    const spec = { title: d.articleTitle, paragraphs, questions: questions.map(q => ({ id: q.id, text: q.text, options: q.options })) };
    return { spec, key: Object.fromEntries(questions.map(q => [q.id, q.answer])), difficulty: { characters: paragraphs.reduce((n, p) => n + p.length, 0), paragraphs: paragraphs.length, questions: questions.length, options: 4 } };
  },

  shop(r, d) {
    const nouns = r.sample(d.products, 12);
    const products = nouns.map((name, i) => ({ id: `g${i + 1}`, name, price: r.int(19, 199) }));
    const slot = 8, key = { product: products[slot].id, color: r.pick(d.colors.slice(0, 4)), size: r.pick(d.sizes), quantity: 3, address: r.pick(['a1', 'a2', 'a3']) };
    const addresses = d.addresses.map((text, i) => ({ id: `a${i + 1}`, text }));
    return { spec: { products, colors: d.colors.slice(0, 4), sizes: d.sizes, addresses, order: { name: products[slot].name, color: key.color, size: key.size, quantity: 3, address: addresses.find(a => a.id === key.address).text } }, key,
      difficulty: { products: 12, target_slot: slot + 1, min_clicks: 9 } };
  },

  slider(r) {
    const jitter = r.int(0, 30) / 10, targets = r.shuffle([32 + jitter, 58, 84 - jitter]).map(v => Math.round(v * 10) / 10);
    return { spec: { targets, tolerance: 1.5 }, key: { targets, tolerance: 1.5 }, difficulty: { rounds: 3, travel_percent: Math.round(targets.reduce((a, b) => a + b, 0)), tolerance_percent: 1.5 } };
  },

  drag(r, d) {
    const groups = r.sample(d.cardGroups, 3);
    const counts = [2, 2, 1], cards = r.shuffle(groups.flatMap(([bin, words], i) => r.sample(words, counts[i]).map(word => ({ word, bin }))));
    return { spec: { bins: r.shuffle(groups.map(g => g[0])), cards: cards.map((c, i) => ({ id: `c${i + 1}`, word: c.word })) }, key: Object.fromEntries(cards.map((c, i) => [`c${i + 1}`, c.bin])), difficulty: { cards: 5, bins: 3 } };
  },

  gesture(r, d) {
    const words = r.sample(d.animals, 7), tiles = r.sample(d.weather, 6);
    const swipes = 4, tile = r.pick(tiles);
    return { spec: { slides: words, slide: words[swipes], tiles, tile, hold_ms: 600, scale: 2, scale_tolerance: 0.3 }, key: { slide: swipes, tile, scale: 2, scale_tolerance: 0.3 }, difficulty: { swipes, long_press_ms: 600, pinch_scale: 2 } };
  }
};

export function make(kind, runSeed, rep = 1, lang = defaultLang) {
  if (!makers[kind]) throw new Error(`unknown task "${kind}"`);
  const seed = `${runSeed}/${kind}/${rep}`;
  const tag = createHash('sha256').update(seed).digest('hex').slice(0, 6);
  return { task_id: `t_${kind}_${rep}_${tag}`, kind, rep, seed, ...makers[kind](new Rng(seed), texts[lang]) };
}

/** The order of tasks of a run: from its seed, so everybody in the run gets the same one. */
export function plan(runSeed, kinds, reps, lang = defaultLang) {
  const out = [];
  for (let rep = 1; rep <= reps; rep++) for (const kind of new Rng(`${runSeed}/order/${rep}`).shuffle(kinds)) out.push({ kind, rep, task_id: make(kind, runSeed, rep, lang).task_id });
  return out;
}

/** One result page of the search task. */
export function search(instance, query, page) {
  const q = String(query ?? '').trim().toLowerCase(), size = instance.difficulty.page_size;
  const hits = q.length < 2 ? [] : instance.key.items.filter(i => i.title.toLowerCase().includes(q));
  const pages = Math.max(1, Math.ceil(hits.length / size)), at = Math.min(Math.max(1, page | 0), pages);
  return { total: hits.length, page: at, pages, items: hits.slice((at - 1) * size, at * size).map(({ id, title, color, price }) => ({ id, title, color, price })) };
}

/**
 * Checks an answer. The answer itself is not returned or stored: only which parts were right and how long they were.
 */
export function grade(instance, answer = {}) {
  const a = answer && typeof answer === 'object' ? answer : {}, key = instance.key, checks = {};
  const same = (x, y) => String(x ?? '').trim() === String(y);
  const near = (x, y, tolerance) => typeof x === 'number' && Math.abs(x - y) <= tolerance;
  switch (instance.kind) {
    case 'form': for (const k of Object.keys(key)) checks[k] = same(a[k], key[k]); checks.agree = a.agree === true; checks.trap_untouched = !a.website; break;
    case 'search': checks.id = same(a.id, key.id); break;
    case 'read': for (const k of Object.keys(key)) checks[k] = same(a[k], key[k]); break;
    case 'shop': for (const k of Object.keys(key)) checks[k] = same(a[k], key[k]); break;
    case 'slider': key.targets.forEach((t, i) => { checks[`round${i + 1}`] = near(a.values?.[i], t, key.tolerance); }); break;
    case 'drag': for (const k of Object.keys(key)) checks[k] = same(a[k], key[k]); break;
    case 'gesture': checks.slide = a.slide === key.slide; checks.tile = same(a.tile, key.tile); checks.scale = near(a.scale, key.scale, key.scale_tolerance); break;
  }
  return { ok: Object.values(checks).every(Boolean), checks };
}
