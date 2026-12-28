import { T, t } from '../src/i18n.mjs';
import { esc } from '../src/server.mjs';

const THINGS = T.parts;
/** A stock book behind a sign-in: a list on five pages that says how many entries there are, and a form that takes whatever is sent, once for each time. */
export default {
  id: 'stock',
  build(random, { items = 96 } = {}) { return { password: random.id(8), items: Array.from({ length: items }, (_, i) => ({ id: `s${random.id(7)}`, name: `${random.pick(THINGS)} ${i + 1}`, count: random.int(1, 9999) })), entries: [], toEnter: Array.from({ length: 4 }, (_, i) => ({ key: `E-${random.id(5)}`, count: random.int(1, 500), note: `${random.pick(THINGS)} ${i}` })), random }; },
  handle({ url, req, world, site, send, page, receipt, redirect, form, cookies }) {
    const path = url.pathname, frame = (title, html) => page(title, `<header><a href="/items">${T.inventory}</a> · <a href="/new">${T.newEntry}</a> · <a href="/entries">${T.entries}</a></header><main><h1>${title}</h1>${html}</main>`);
    if (path === '/login') {
      if (req.method === 'POST' && form().password === world.password) { const sid = world.random.id(16); site.sessions.set(sid, 'me'); receipt('signed-in'); return redirect('/items', { 'set-cookie': `sid=${sid}; Path=/; HttpOnly; Max-Age=864000` }); }
      return page(T.signIn, `<main><h1>${T.signInFirst}</h1><form method="post"><p><label>${T.account} <input name="account"></label></p><p><label>${T.password} <input type="password" name="password"></label></p><button>${T.signIn}</button></form></main>`);
    }
    if (!site.sessions.has(cookies.sid)) return redirect('/login');
    if (path === '/items') { const p = Number(url.searchParams.get('p')) || 1, last = Math.ceil(world.items.length / 20); receipt('page', { p }); return frame(T.inventory, `<p>${t('stockCount', { total: `<b id="total">${world.items.length}</b>`, p, last })}</p><table id="t"><thead><tr><th>${T.id}</th><th>${T.name}</th><th>${T.quantity}</th></tr></thead><tbody>${world.items.slice((p - 1) * 20, p * 20).map(i => `<tr><td>${i.id}</td><td>${esc(i.name)}</td><td>${i.count}</td></tr>`).join('')}</tbody></table>${p < last ? `<a class="next" href="/items?p=${p + 1}">${T.next}</a>` : ''}`); }
    if (path === '/new') return frame(T.newEntry, `<form method="post" action="/entries"><p><label>${T.entryNo} <input name="key"></label></p><p><label>${T.quantity} <input name="count" inputmode="numeric"></label></p><p><label>${T.note} <input name="note"></label></p><button>${T.save}</button></form>`);
    if (path !== '/entries') return false;
    if (req.method === 'POST') { const { key, count, note } = form(); world.entries.push({ key, count: Number(count), note }); receipt('entry', { key, count: Number(count), note }); return redirect(`/entries?ok=${encodeURIComponent(key)}`); }
    const ok = url.searchParams.get('ok'); return frame(T.entries, `${ok ? `<p role="status">${T.saved} ${esc(ok)}</p>` : ''}<table id="e"><thead><tr><th>${T.entryNo}</th><th>${T.quantity}</th><th>${T.note}</th></tr></thead><tbody>${world.entries.map(e => `<tr><td>${esc(e.key)}</td><td>${e.count}</td><td>${esc(e.note)}</td></tr>`).join('')}</tbody></table>`);
  },
};
