import en from './en.mjs';
import zh from './zh.mjs';

export const texts = { en, zh };
export const validLang = lang => lang === 'en' || lang === 'zh';
export function language(value = process.env.RANGE_LANG ?? 'en') {
  if (!validLang(value)) throw new Error('RANGE_LANG must be en or zh');
  return value;
}
export const defaultLang = language();
// Sessions made before the English edition always used Chinese.
export const visitLang = row => row ? row.lang ?? 'zh' : defaultLang;

// Counts can include singular and plural forms, e.g. {n|task|tasks}.
const numbers = {
  en: new Intl.NumberFormat('en-US'),
  zh: new Intl.NumberFormat('zh-CN', { useGrouping: false })
};
export function format(template, values, lang = defaultLang) {
  return template.replace(/\{(\w+)(?:\|([^|}]*)\|([^}]*))?\}/g, (_, key, one, many) => {
    const value = values[key];
    const printed = typeof value === 'number' ? numbers[lang].format(value) : value;
    return one === undefined ? printed : `${printed} ${value === 1 ? one : many}`;
  });
}
