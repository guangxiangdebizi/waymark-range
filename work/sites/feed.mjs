import zh from '../i18n/zh.json' with { type: 'json' };
import { displayDate, lang, locale, T, t } from '../src/i18n.mjs';
import { esc } from '../src/server.mjs';

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const WORDS = T.topics;
/** How such pages write a counter. The exact number is in the title attribute, as many sites do; `plays` in the truth is what the page shows. */
export function shown(n, language = lang) {
  if (language === 'zh') return n >= 1e8 ? `${(n / 1e8).toFixed(1)}${zh.bigUnit}` : n >= 1e4 ? `${(n / 1e4).toFixed(1)}${zh.chartUnit}` : n.toLocaleString('zh-CN');
  return compact.format(n);
}

/**
 * A creator's page with their works. options: mode pages | more | scroll | virtual, works, size (per page), adEvery, grows (a new work appears at the top
 * after the first request for more, so everything moves down by one).
 */
export default {
  id: 'feed',
  build(random, { works = 237 } = {}) {
    const list = Array.from({ length: works }, (_, i) => ({ id: `v${random.id(9)}`, title: `${random.pick(WORDS)}${lang === 'en' ? ' / ' : ''}${random.pick(WORDS)} ${random.chance(0.15) ? T.diary : i + 1}`, exact: Math.floor(10 ** (random.next() * 6 + 1.5)), seconds: random.int(8, 900), day: new Date(Date.UTC(2026, 10, 30) - i * 86400000 * 0.7).toISOString().slice(0, 10) }));
    for (const work of list) work.plays = shown(work.exact);
    // Titles are not unique, ids are: two different works may be called the same.
    list[5].title = list[90].title;
    return { creator: `${T.creator} ${random.id(4)}`, works: list, late: { id: `v${random.id(9)}`, title: T.late, exact: 12, plays: '12', seconds: 30, day: '2026-12-01' }, grown: false };
  },
  handle({ url, world, site, send, page, receipt }) {
    const { mode = 'scroll', size = 24, adEvery = 11, grows = false } = site.options, all = () => world.grown ? [world.late, ...world.works] : world.works;
    const card = w => `<li class="card" data-id="${w.id}"><a class="t" href="/work/${w.id}">${esc(w.title)}</a> <span class="plays" title="${w.exact}">${w.plays}</span> <time datetime="${w.day}">${displayDate(w.day)}</time></li>`;
    const ad = i => `<li class="card promo"><a class="t" href="/go/${i}">${T.sale} ${i}</a> <span class="plays">${shown(99999)}</span> <small>${T.ad}</small></li>`;
    const slice = from => all().slice(from, from + size).flatMap((w, i) => (from + i + 1) % adEvery === 0 ? [card(w), ad(from + i)] : [card(w)]).join('');
    if (url.pathname === '/more') { const from = Number(url.searchParams.get('from')) || 0; if (grows && !world.grown) world.grown = true; receipt('more', { from }); return send('json', { html: slice(from), next: from + size < all().length ? from + size : null }); }
    if (url.pathname === '/all.json') return send('json', all().map((w, i) => [w.id, w.title, w.plays, w.exact, w.day, i]));
    const work = /^\/work\/(\w+)$/.exec(url.pathname); if (work) { const w = all().find(x => x.id === work[1]); return w ? page(w.title, `<main><h1>${esc(w.title)}</h1><p class="exact">${w.exact.toLocaleString(locale)} ${T.views}</p><time datetime="${w.day}">${displayDate(w.day)}</time></main>`) : false; }
    if (url.pathname !== '/') return false;
    const head = `<style>ul{list-style:none;padding:0}.card{border:1px solid #ddd;margin:6px 0;padding:14px;min-height:40px}.promo{background:#fff8e1}</style>`, top = `<header><h1>${esc(world.creator)}</h1><p>${T.videos} <b id="total">${world.works.length}</b></p></header>`;
    if (mode === 'pages') { const p = Number(url.searchParams.get('p')) || 1, last = Math.ceil(all().length / size); return page(world.creator, `${top}<main><ul id="works">${slice((p - 1) * size)}</ul><nav>${p > 1 ? `<a href="/?p=${p - 1}">${T.prev}</a> ` : ''}${t('pages', { p, last })}${p < last ? ` <a rel="next" href="/?p=${p + 1}">${T.next}</a>` : ''}</nav></main>`, { head }); }
    if (mode === 'virtual') return page(world.creator, `${top}<main><div id="box" style="height:560px;overflow:auto;position:relative"><div id="room" style="position:relative"></div></div></main><script>
const H=i=>58+(i%5)*14;let rows=[],tops=[0];fetch('/all.json').then(r=>r.json()).then(all=>{rows=all;for(let i=0;i<all.length;i++)tops.push(tops[i]+H(i));room.style.height=tops[all.length]+'px';draw()});
const draw=()=>{const y=box.scrollTop;let i=0;while(tops[i+1]<y)i++;const out=[];for(let k=Math.max(0,i-2);k<rows.length&&tops[k]<y+700;k++){const r=rows[k],d=document.createElement('div');d.className='card';d.dataset.id=r[0];d.style.cssText='position:absolute;left:0;right:0;margin:0;box-sizing:border-box;top:'+tops[k]+'px;height:'+H(k)+'px';const a=document.createElement('a');a.className='t';a.href='/work/'+r[0];a.textContent=r[1];const s=document.createElement('span');s.className='plays';s.title=r[3];s.textContent=r[2];const t=document.createElement('time');t.dateTime=r[4];t.textContent=${lang === 'zh' ? 'r[4]' : "new Date(r[4]).toLocaleDateString('en-US',{dateStyle:'medium',timeZone:'UTC'})"};d.append(a,' ',s,' ',t);out.push(d)}room.replaceChildren(...out)};
box.addEventListener('scroll',()=>requestAnimationFrame(draw));</script>`, { head });
    return page(world.creator, `${top}<main><ul id="works">${slice(0)}</ul><p id="state"></p>${mode === 'more' ? `<button id="more">${T.loadMore}</button>` : '<div id="end" style="height:40px"></div>'}</main><script>
let next=${size},busy=false;const state=document.getElementById('state');async function load(){if(busy||next===null)return;busy=true;state.textContent=${JSON.stringify(T.loading)};try{const r=await fetch('/more?from='+next);if(!r.ok)throw 0;const d=await r.json();document.getElementById('works').insertAdjacentHTML('beforeend',d.html);next=d.next;state.textContent=next===null?${JSON.stringify(T.endFeed)}:''}catch{state.textContent=${JSON.stringify(T.loadError)}}busy=false;${mode === 'more' ? "if(next===null)document.getElementById('more').remove()" : ''}}
${mode === 'more' ? "document.getElementById('more').onclick=load" : "new IntersectionObserver(e=>e.some(x=>x.isIntersecting)&&load(),{rootMargin:'200px'}).observe(document.getElementById('end'));addEventListener('scroll',()=>{if(innerHeight+scrollY>document.body.scrollHeight-300)load()})"}</script>`, { head });
  },
};
