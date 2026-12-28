import { setTimeout as sleep } from 'node:timers/promises';

/**
 * A page somebody wants to have read every day. It counts its visits and shows a figure that has grown at each (`still`: it stays), knows whether two visits were
 * there at once, and can be broken (`world.down`), slow (`world.slowMs`) or behind a sign-in. On /hook it takes the messages a schedule sends to a person.
 */
export default {
  id: 'daily',
  build(random, { still = false } = {}) { return { figure: random.int(20_000, 90_000), still, name: `栏目 ${random.id(4)}`, password: random.id(8), now: 0, most: 0, down: false, slowMs: 0, random }; },
  async handle({ url, req, world, site, send, page, receipt, redirect, form, cookies, json }) {
    if (url.pathname === '/hook') { const { title, text, events } = json(); receipt('message', { title, text, events: events?.map(e => ({ event: e.event, task: e.task, reason: e.reason })) }); return send('json', { ok: true }); }
    if (url.pathname === '/login') {
      if (req.method === 'POST' && form().password === world.password) { const sid = world.random.id(16); site.sessions.set(sid, 'me'); return redirect('/', { 'set-cookie': `sid=${sid}; Path=/; HttpOnly; Max-Age=864000` }); }
      return page('登录', '<main><h1>请先登录</h1><form method="post"><p><label>账号 <input name="account"></label></p><p><label>密码 <input type="password" name="password"></label></p><button>登录</button></form></main>');
    }
    if (url.pathname !== '/') return false;
    if (site.options.signIn && !site.sessions.has(cookies.sid)) { receipt('sent-to-sign-in'); return redirect('/login'); }
    world.now++; world.most = Math.max(world.most, world.now); const n = site.receipts.filter(r => r.type === 'visit').length + 1; if (!world.still && n > 1) world.figure += world.random.int(50, 900);
    receipt('visit', { figure: world.down ? null : world.figure }); await sleep(world.slowMs); world.now--;
    if (world.down) return send('html', '<h1>502 Bad Gateway</h1>', { status: 502 });
    return page(world.name, `<script type="application/ld+json">{"@context":"https://schema.org","@type":"VideoObject","name":${JSON.stringify(world.name)},"interactionStatistic":{"@type":"InteractionCounter","interactionType":"https://schema.org/WatchAction","userInteractionCount":${world.figure}}}</script><main><h1>${world.name}</h1><p>累计播放 <b>${world.figure}</b> 次</p><p>${'这一栏每天早上更新，数字来自昨天夜里的统计，读者可以在这里看到全部内容。'.repeat(4)}</p></main>`);
  },
};
