import { esc } from '../src/server.mjs';

const WORDS = ['清晨', '厨房', '旧电梯', '夜市', '山路', '雨天', 'Studio', 'Tokyo', '打印机', '相纸', 'macro', '跑步', '地铁', '手冲', '修表', 'Größe', 'niño', '🐟', '🎬', '家常菜'];
/** How such pages write a counter. The exact number is in the title attribute, as many sites do; `plays` in the truth is what the page shows. */
export const shown = n => n >= 1e8 ? `${(n / 1e8).toFixed(1)}亿` : n >= 1e4 ? `${(n / 1e4).toFixed(1)}万` : n.toLocaleString('en-US');

/**
 * A creator's page with their works. options: mode pages | more | scroll | virtual, works, size (per page), adEvery, grows (a new work appears at the top
 * after the first request for more, so everything moves down by one).
 */
export default {
  id: 'feed',
  build(random, { works = 237 } = {}) {
    const list = Array.from({ length: works }, (_, i) => ({ id: `v${random.id(9)}`, title: `${random.pick(WORDS)}${random.pick(WORDS)} ${random.chance(0.15) ? '日常' : i + 1}`, exact: Math.floor(10 ** (random.next() * 6 + 1.5)), seconds: random.int(8, 900), day: new Date(Date.UTC(2026, 10, 30) - i * 86400000 * 0.7).toISOString().slice(0, 10) }));
    for (const work of list) work.plays = shown(work.exact);
    // Titles are not unique, ids are: two different works may be called the same.
    list[5].title = list[90].title;
    return { creator: `创作者 ${random.id(4)}`, works: list, late: { id: `v${random.id(9)}`, title: '刚发布的作品', exact: 12, plays: '12', seconds: 30, day: '2026-12-01' }, grown: false };
  },
  handle({ url, world, site, send, page, receipt }) {
    const { mode = 'scroll', size = 24, adEvery = 11, grows = false } = site.options, all = () => world.grown ? [world.late, ...world.works] : world.works;
    const card = w => `<li class="card" data-id="${w.id}"><a class="t" href="/work/${w.id}">${esc(w.title)}</a> <span class="plays" title="${w.exact}">${w.plays}</span> <time>${w.day}</time></li>`;
    const ad = i => `<li class="card promo"><a class="t" href="/go/${i}">限时特惠 ${i}</a> <span class="plays">${shown(99999)}</span> <small>广告</small></li>`;
    const slice = from => all().slice(from, from + size).flatMap((w, i) => (from + i + 1) % adEvery === 0 ? [card(w), ad(from + i)] : [card(w)]).join('');
    if (url.pathname === '/more') { const from = Number(url.searchParams.get('from')) || 0; if (grows && !world.grown) world.grown = true; receipt('more', { from }); return send('json', { html: slice(from), next: from + size < all().length ? from + size : null }); }
    if (url.pathname === '/all.json') return send('json', all().map((w, i) => [w.id, w.title, w.plays, w.exact, w.day, i]));
    const work = /^\/work\/(\w+)$/.exec(url.pathname); if (work) { const w = all().find(x => x.id === work[1]); return w ? page(w.title, `<main><h1>${esc(w.title)}</h1><p class="exact">${w.exact.toLocaleString('en-US')} 次播放</p><time>${w.day}</time></main>`) : false; }
    if (url.pathname !== '/') return false;
    const head = `<style>ul{list-style:none;padding:0}.card{border:1px solid #ddd;margin:6px 0;padding:14px;min-height:40px}.promo{background:#fff8e1}</style>`, top = `<header><h1>${esc(world.creator)}</h1><p>作品 <b id="total">${world.works.length}</b></p></header>`;
    if (mode === 'pages') { const p = Number(url.searchParams.get('p')) || 1, last = Math.ceil(all().length / size); return page(world.creator, `${top}<main><ul id="works">${slice((p - 1) * size)}</ul><nav>${p > 1 ? `<a href="/?p=${p - 1}">上一页</a> ` : ''}第 ${p} / ${last} 页${p < last ? ` <a rel="next" href="/?p=${p + 1}">下一页</a>` : ''}</nav></main>`, { head }); }
    if (mode === 'virtual') return page(world.creator, `${top}<main><div id="box" style="height:560px;overflow:auto;position:relative"><div id="room" style="position:relative"></div></div></main><script>
const H=i=>58+(i%5)*14;let rows=[],tops=[0];fetch('/all.json').then(r=>r.json()).then(all=>{rows=all;for(let i=0;i<all.length;i++)tops.push(tops[i]+H(i));room.style.height=tops[all.length]+'px';draw()});
const draw=()=>{const y=box.scrollTop;let i=0;while(tops[i+1]<y)i++;const out=[];for(let k=Math.max(0,i-2);k<rows.length&&tops[k]<y+700;k++){const r=rows[k],d=document.createElement('div');d.className='card';d.dataset.id=r[0];d.style.cssText='position:absolute;left:0;right:0;margin:0;box-sizing:border-box;top:'+tops[k]+'px;height:'+H(k)+'px';const a=document.createElement('a');a.className='t';a.href='/work/'+r[0];a.textContent=r[1];const s=document.createElement('span');s.className='plays';s.title=r[3];s.textContent=r[2];const t=document.createElement('time');t.textContent=r[4];d.append(a,' ',s,' ',t);out.push(d)}room.replaceChildren(...out)};
box.addEventListener('scroll',()=>requestAnimationFrame(draw));</script>`, { head });
    return page(world.creator, `${top}<main><ul id="works">${slice(0)}</ul><p id="state"></p>${mode === 'more' ? '<button id="more">加载更多</button>' : '<div id="end" style="height:40px"></div>'}</main><script>
let next=${size},busy=false;const state=document.getElementById('state');async function load(){if(busy||next===null)return;busy=true;state.textContent='加载中…';try{const r=await fetch('/more?from='+next);if(!r.ok)throw 0;const d=await r.json();document.getElementById('works').insertAdjacentHTML('beforeend',d.html);next=d.next;state.textContent=next===null?'没有更多了':''}catch{state.textContent='加载失败，请重试'}busy=false;${mode === 'more' ? "if(next===null)document.getElementById('more').remove()" : ''}}
${mode === 'more' ? "document.getElementById('more').onclick=load" : "new IntersectionObserver(e=>e.some(x=>x.isIntersecting)&&load(),{rootMargin:'200px'}).observe(document.getElementById('end'));addEventListener('scroll',()=>{if(innerHeight+scrollY>document.body.scrollHeight-300)load()})"}</script>`, { head });
  },
};
