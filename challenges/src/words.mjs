import en from '../i18n/en.json' with { type: 'json' };
import zh from '../i18n/zh.json' with { type: 'json' };

const LANGS = { en, zh };
/** All text of one language. `ask` puts words into a question; a value that names an entry is that entry, everything else stays. */
export function words(lang) {
  if (!Object.hasOwn(LANGS, lang)) throw new RangeError('Languages: en, zh');
  const T = LANGS[lang], get = key => { if (!Object.hasOwn(T, key)) throw new Error(`No text for ${key} in ${lang}`); return T[key]; };
  return {
    id: lang, lang: lang === 'zh' ? 'zh-CN' : 'en', title: get('page.title'), group: g => get(`group.${g}`), family: f => get(`name.${f}`),
    ask: ({ key, values = {} }) => get(key).replace(/\{(\w+)\}/g, (_, name) => { if (!Object.hasOwn(values, name)) throw new Error(`Missing ${name} in ${key}`); const v = values[name], list = Array.isArray(v) ? v : [v]; return list.map(x => (Object.hasOwn(T, x) ? T[x] : String(x))).join(lang === 'zh' ? '、' : ', '); }),
    page: Object.fromEntries(Object.entries(T).filter(([k]) => k.startsWith('page.')).map(([k, v]) => [k.slice(5), v])),
  };
}
