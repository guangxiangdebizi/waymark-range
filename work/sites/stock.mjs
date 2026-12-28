import { esc } from '../src/server.mjs';

const THINGS = ['螺丝 M4', '垫片', '轴承 608', 'Kabelbinder', '热缩管', '电阻 10k', '开关', 'O 型圈'];
/** A stock book behind a sign-in: a list on five pages that says how many entries there are, and a form that takes whatever is sent, once for each time. */
export default {
  id: 'stock',
  build(random, { items = 96 } = {}) { return { password: random.id(8), items: Array.from({ length: items }, (_, i) => ({ id: `s${random.id(7)}`, name: `${random.pick(THINGS)} ${i + 1}`, count: random.int(1, 9999) })), entries: [], toEnter: Array.from({ length: 4 }, (_, i) => ({ key: `E-${random.id(5)}`, count: random.int(1, 500), note: `${random.pick(THINGS)} ${i}` })), random }; },
  handle({ url, req, world, site, send, page, receipt, redirect, form, cookies }) {
    const path = url.pathname, frame = (title, html) => page(title, `<header><a href="/items">库存</a> · <a href="/new">登记</a> · <a href="/entries">已登记</a></header><main><h1>${title}</h1>${html}</main>`);
    if (path === '/login') {
      if (req.method === 'POST' && form().password === world.password) { const sid = world.random.id(16); site.sessions.set(sid, 'me'); receipt('signed-in'); return redirect('/items', { 'set-cookie': `sid=${sid}; Path=/; HttpOnly; Max-Age=864000` }); }
      return page('登录', '<main><h1>请先登录</h1><form method="post"><p><label>账号 <input name="account"></label></p><p><label>密码 <input type="password" name="password"></label></p><button>登录</button></form></main>');
    }
    if (!site.sessions.has(cookies.sid)) return redirect('/login');
    if (path === '/items') { const p = Number(url.searchParams.get('p')) || 1, last = Math.ceil(world.items.length / 20); receipt('page', { p }); return frame('库存', `<p>共 <b id="total">${world.items.length}</b> 种，第 ${p} / ${last} 页</p><table id="t"><thead><tr><th>编号</th><th>名称</th><th>数量</th></tr></thead><tbody>${world.items.slice((p - 1) * 20, p * 20).map(i => `<tr><td>${i.id}</td><td>${esc(i.name)}</td><td>${i.count}</td></tr>`).join('')}</tbody></table>${p < last ? `<a class="next" href="/items?p=${p + 1}">下一页</a>` : ''}`); }
    if (path === '/new') return frame('登记', '<form method="post" action="/entries"><p><label>单号 <input name="key"></label></p><p><label>数量 <input name="count" inputmode="numeric"></label></p><p><label>备注 <input name="note"></label></p><button>保存</button></form>');
    if (path !== '/entries') return false;
    if (req.method === 'POST') { const { key, count, note } = form(); world.entries.push({ key, count: Number(count), note }); receipt('entry', { key, count: Number(count), note }); return redirect(`/entries?ok=${encodeURIComponent(key)}`); }
    const ok = url.searchParams.get('ok'); return frame('已登记', `${ok ? `<p role="status">已保存 ${esc(ok)}</p>` : ''}<table id="e"><thead><tr><th>单号</th><th>数量</th><th>备注</th></tr></thead><tbody>${world.entries.map(e => `<tr><td>${esc(e.key)}</td><td>${e.count}</td><td>${esc(e.note)}</td></tr>`).join('')}</tbody></table>`);
  },
};
