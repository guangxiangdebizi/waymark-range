import { setTimeout as sleep } from 'node:timers/promises';
import { esc } from '../src/server.mjs';

/** A place where many work at once: everybody has a list of their own on three pages, which loads while one scrolls, and a form of their own. options: agents, slowMs. */
export default {
  id: 'crowd',
  build(random, { agents = 1 } = {}) { return { agents: Object.fromEntries(Array.from({ length: agents }, (_, i) => [`a${i + 1}`, { rows: Array.from({ length: 45 }, (_, k) => ({ id: `${random.id(8)}`, name: `${random.pick(['灯', 'Stuhl', '杯子', 'كتاب'])} ${k + 1}`, price: random.int(5, 900) })), toEnter: Array.from({ length: 2 }, () => ({ key: random.id(8), text: `${random.pick(['已发货', '缺货', '改地址'])} ${random.id(4)}` })) }])) }; },
  async handle({ url, req, world, site, send, page, receipt, redirect, form }) {
    const [, what, who] = url.pathname.split('/'), me = world.agents[who]; if (!me) return false; if (site.options.slowMs) await sleep(site.options.slowMs);
    const cards = from => me.rows.slice(from, from + 15).map(r => `<li class="card" data-id="${r.id}" style="border:1px solid #ddd;margin:6px 0;padding:18px;min-height:50px"><b class="name">${esc(r.name)}</b> <span class="price">${r.price}</span></li>`).join('');
    if (what === 'more') { const from = Number(url.searchParams.get('from')); return send('json', { html: cards(from), next: from + 15 < me.rows.length ? from + 15 : null }); }
    if (what === 'list') return page(`清单 ${who}`, `<main><h1>清单 ${who}</h1><ul id="l" style="list-style:none;padding:0">${cards(0)}</ul><div id="end" style="height:30px"></div></main><script>let next=15,busy=false;const load=async()=>{if(busy||next===null)return;busy=true;const d=await(await fetch('/more/${who}?from='+next)).json();l.insertAdjacentHTML('beforeend',d.html);next=d.next;busy=false};new IntersectionObserver(e=>e.some(x=>x.isIntersecting)&&load(),{rootMargin:'100px'}).observe(end);addEventListener('scroll',()=>{if(innerHeight+scrollY>document.body.scrollHeight-200)load()})</script>`);
    if (what !== 'form') return false;
    if (req.method === 'POST') { const { key, text } = form(); receipt('entry', { by: who, key, text }); (me.entered ??= []).push(key); return redirect(`/form/${who}?ok=${encodeURIComponent(key)}`); }
    const ok = url.searchParams.get('ok'); return page(`登记 ${who}`, `<main><h1>登记 ${who}</h1>${ok ? `<p role="status">已保存 ${esc(ok)}</p>` : ''}<form method="post" action="/form/${who}"><p><label>编号 <input name="key"></label></p><p><label>内容 <input name="text"></label></p><button>保存</button></form><p>已登记：<span id="all">${esc((me.entered ?? []).join(' '))}</span></p></main>`);
  },
};
