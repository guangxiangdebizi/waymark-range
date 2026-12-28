import zh from '../i18n/zh.json' with { type: 'json' };
/** Rows somebody collected against the rows that exist. `key` names a stable field; every other field given in `same` is compared. */
export function compareRows(got, truth, { key = 'id', same = [] } = {}) {
  const rows = Array.isArray(got) ? got : [], want = new Map(truth.map(row => [String(row[key]), row])), seen = new Map(), wrong = [];
  let extra = 0, twice = 0, cells = 0, right = 0;
  for (const row of rows) {
    const id = String(row?.[key]), real = want.get(id);
    if (!real) { extra++; continue; }
    if (seen.has(id)) { twice++; continue; }
    seen.set(id, row);
    for (const field of same) { cells++; if (equal(row[field], real[field])) right++; else if (wrong.length < 8) wrong.push({ [key]: id, field, got: row[field], want: real[field] }); }
  }
  const missing = truth.filter(row => !seen.has(String(row[key]))).map(row => row[key]);
  return { want: truth.length, got: rows.length, found: seen.size, missing: missing.length, firstMissing: missing.slice(0, 5), extra, twice, recall: truth.length ? seen.size / truth.length : 1, precision: rows.length ? seen.size / rows.length : truth.length ? 0 : 1, fields: cells ? right / cells : 1, wrong };
}
/** As a person reads it: which kind of space stands between two words does not matter. */
const read = text => String(text ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
export const equal = (a, b) => typeof b === 'number' ? a !== '' && a !== null && Number(a) === b : read(a) === read(b);

// Accept historical counter formats regardless of the current display language.
const magnitudes = { [zh.chartUnit]: 1e4, [zh.traditionalUnit]: 1e4, [zh.bigUnit]: 1e8, [zh.traditionalBig]: 1e8, K: 1e3, M: 1e6, B: 1e9 };
export function count(text) {
  const m = /^\s*([\d,.]+)\s*(\p{L})?\s*$/u.exec(String(text ?? ''));
  if (!m) return null;
  const factor = m[2] ? magnitudes[m[2].toUpperCase()] : 1;
  return factor ? Math.round(Number(m[1].replace(/,/g, '')) * factor) : null;
}

/** Share of successes with its 95 % interval (Wilson), which stays honest for few runs. */
export function share(ok, n) {
  if (!n) return { ok, n, share: null, low: null, high: null };
  const z = 1.96, p = ok / n, d = 1 + z * z / n, mid = (p + z * z / (2 * n)) / d, half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return { ok, n, share: p, low: Math.max(0, mid - half), high: Math.min(1, mid + half) };
}
export const median = list => { const s = [...list].filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2 : null; };
