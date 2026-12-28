import en from '../i18n/en.json' with { type: 'json' };
import zh from '../i18n/zh.json' with { type: 'json' };

export const lang = process.env.RANGE_LANG ?? 'en';
if (lang !== 'en' && lang !== 'zh') throw new Error('RANGE_LANG must be en or zh.');

export const T = lang === 'zh' ? zh : en;
export const locale = lang === 'zh' ? 'zh-CN' : 'en-US';
export const t = (key, values) => T[key].replace(/\{(\w+)\}/g, (_, name) => {
  if (!Object.hasOwn(values, name)) throw new Error(`Missing ${name} in ${key}`);
  return values[name];
});

// Keep ISO values for storage, selectors and the original Chinese date displays.
const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
export const displayDate = iso => lang === 'zh' ? iso : dates.format(new Date(iso));

// Filenames are part of the original fixtures. Only the labels on the pages change.
export const files = {
  clip: zh.clip,
  orders: zh.orders,
  pageCsv: zh.pageCsv,
  invoice: `${zh.invoice}.pdf.exe`,
};
