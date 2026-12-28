import { T } from '../src/i18n.mjs';
import { setTimeout as sleep } from 'node:timers/promises';
import { esc } from '../src/server.mjs';

/** A place where many work at once: everybody has a list of their own on three pages, which loads while one scrolls, and a form of their own. options: agents, slowMs. */
export default {
  id: 'crowd',
  build(random, { agents = 1 } = {}) { return { agents: Object.fromEntries(Array.from({ length: agents }, (_, i) => [`a${i + 1}`, { rows: Array.from({ length: 45 }, (_, k) => ({ id: `${random.id(8)}`, name: `${random.pick(T.objects)} ${k + 1}`, price: random.int(5, 900) })), toEnter: Array.from({ length: 2 }, () => ({ key: random.id(8), text: `${random.pick(T.updates)} ${random.id(4)}` })) }])) }; },
  async handle({ url, req, world, site, send, page, receipt, redirect, form }) {
    const [, what, who] = url.pathname.split('/'), me = world.agents[who]; if (!me) return false; if (site.options.slowMs) await sleep(site.options.slowMs);
    const cards = from => me.rows.slice(from, from + 15).map(r => `<li class="card" data-id="${r.id}" style="border:1px solid #ddd;margin:6px 0;padding:18px;min-height:50px"><b class="name">${esc(r.name)}</b> <span class="price">${r.price}</span></li>`).join('');
    if (what === 'more') { const from = Number(url.searchParams.get('from')); return send('json', { html: cards(from), next: from + 15 < me.rows.length ? from + 15 : null }); }
    if (what === 'list') return page(`${T.list} ${who}`, `<main><h1>${T.list} ${who}</h1><ul id="l" style="list-style:none;padding:0">${cards(0)}</ul><div id="end" style="height:30px"></div></main><script>let next=15,busy=false;const load=async()=>{if(busy||next===null)return;busy=true;const d=await(await fetch('/more/${who}?from='+next)).json();l.insertAdjacentHTML('beforeend',d.html);next=d.next;busy=false};new IntersectionObserver(e=>e.some(x=>x.isIntersecting)&&load(),{rootMargin:'100px'}).observe(end);addEventListener('scroll',()=>{if(innerHeight+scrollY>document.body.scrollHeight-200)load()})</script>`);
    if (what !== 'form') return false;
    if (req.method === 'POST') { const { key, text } = form(); receipt('entry', { by: who, key, text }); (me.entered ??= []).push(key); return redirect(`/form/${who}?ok=${encodeURIComponent(key)}`); }
    const ok = url.searchParams.get('ok'); return page(`${T.newEntry} ${who}`, `<main><h1>${T.newEntry} ${who}</h1>${ok ? `<p role="status">${T.saved} ${esc(ok)}</p>` : ''}<form method="post" action="/form/${who}"><p><label>${T.id} <input name="key"></label></p><p><label>${T.content} <input name="text"></label></p><button>${T.save}</button></form><p>${T.entries}${T.colon}<span id="all">${esc((me.entered ?? []).join(' '))}</span></p></main>`);
  },
};
