import { setTimeout as sleep } from 'node:timers/promises';
import { esc } from '../src/server.mjs';

const REGIONS = { CN: { lang: 'zh-CN', ad: '广告', group: '赞助内容', next: '下一页', field: '搜索' }, DE: { lang: 'de-DE', ad: 'Anzeige', group: 'Gesponserte Ergebnisse', next: 'Weiter', field: 'Suche' }, US: { lang: 'en-US', ad: 'Sponsored', group: 'Sponsored results', next: 'Next', field: 'Search' } };
const THINGS = ['拍立得相纸', '相机包', '胶片冲洗', 'Sofortbildkamera', 'instant film', '相册', '补光灯', '三脚架'], WHY = ['因为你看过“老街”', '你的好友在看', '同城热门', '因为你搜过“相机”'];
/**
 * A search engine and a personal feed. It knows for each region and device what stands where, what is paid, and whose click costs money (`paid-click`).
 * The order differs by region (gl) and by device (the header browsers send). Every visitor gets a feed of their own, and what was in view for 0.8 s is counted.
 */
export default {
  id: 'serp',
  build(random) {
    const query = random.pick(THINGS), firm = (i, kind) => { const host = `${kind}-${random.id(5)}.example`; return { id: `${kind[0]}${random.id(7)}`, host, title: `${random.pick(THINGS)} ${kind === 'ad' ? '限时' : '评测'} ${i}`, address: `https://${host}/p/${random.id(6)}?ref=${random.int(1, 99)}`, text: `${random.pick(THINGS)}，${random.pick(THINGS)} · ${random.id(8)}` }; };
    const organic = Array.from({ length: 58 }, (_, i) => firm(i + 1, 'www')), ads = Array.from({ length: 9 }, (_, i) => firm(i + 1, 'ad')), views = {};
    // A firm that sells advertising: the word is in its title, and it is no advertisement.
    organic[1].title = `广告设计 Anzeige Sponsored ${random.id(3)}`;
    for (const region of Object.keys(REGIONS)) for (const device of ['desktop', 'phone']) { const paid = random.shuffle(ads); views[`${region}/${device}`] = { organic: random.shuffle(organic), top: paid.slice(0, 3), bottom: paid.slice(3, 5) }; }
    const wanted = views['CN/desktop'].organic[random.int(31, 37)];
    // The firm somebody asks about also buys a place at the top.
    const bought = { ...firm(0, 'ad'), host: wanted.host, title: `${wanted.title} 官方`, address: `https://${wanted.host}/sale` }; views['CN/desktop'].top[1] = bought;
    return { query, views, wanted, ads: [...ads, bought], feeds: new Map(), random, words: Array.from({ length: 8 }, (_, i) => `${query}${['', ' 多少钱', ' 推荐', ' 二手', ' 尺寸', ' mini', ' 哪个牌子好', ' 价格'][i]}`).slice(1) };
  },
  async handle(x) {
    const { url, req, world, site, send, page, receipt, json, cookies, redirect } = x, path = url.pathname, find = id => world.ads.find(a => a.id === id);
    // ---- the way of a click on an advertisement: this site, a tracker on another one, a page that goes on by script, the shop
    if (path === '/aclk') { const ad = find(url.searchParams.get('ad')); if (!ad) return false; receipt('paid-click', { id: ad.id }); return redirect(`${site.otherOrigin}/t1?c=${ad.id}&s=${site.seed}`); }
    if (x.other && path === '/t1') return redirect(`/t2?c=${url.searchParams.get('c')}`);
    if (x.other && path === '/t2') return send('html', `<!doctype html><title>…</title><script>location.replace(${JSON.stringify(`${site.origin}/shop/${url.searchParams.get('c')}?utm_source=serp&utm_campaign=c${site.seed}`)})</script>`);
    if (/^\/shop\/\w+$/.test(path)) return page('商品', `<main><h1>${esc(find(path.split('/')[2])?.title ?? '')}</h1><p>到手价 ¥129</p></main>`);
    if (path === '/sug') { const q = url.searchParams.get('q') ?? ''; if (q !== world.query) await sleep(700); return send('json', q === world.query ? world.words : world.words.map((_, i) => `${q} 旧词 ${i}`)); }
    if (path === '/') return page('搜索', `<main><form action="/s"><input id="q" name="q" autocomplete="off" aria-label="搜索" style="width:320px"> <button>搜索</button></form><ul id="sug" role="listbox"></ul></main><script>let n=0,t;q.oninput=()=>{clearTimeout(t);t=setTimeout(async()=>{const mine=++n,w=await(await fetch('/sug?q='+encodeURIComponent(q.value))).json();if(mine===n)sug.replaceChildren(...w.map(x=>{const e=document.createElement('li');e.setAttribute('role','option');e.textContent=x;return e}))},120)}</script>`);
    // ---- a feed for this visitor alone
    if (path === '/feed' || path === '/feed/next' || path === '/seen') {
      let who = cookies.vid; const fresh = !world.feeds.has(who); if (fresh) { who = world.random.id(12); world.feeds.set(who, []); }
      const feed = world.feeds.get(who), headers = fresh ? { 'set-cookie': `vid=${who}; Path=/; HttpOnly` } : {};
      if (path === '/seen') { receipt('exposure', { who, id: json().id }); return send('json', {}); }
      if (path === '/feed') { feed.length = 0; receipt('feed', { who }); }
      const part = Array.from({ length: 8 }, () => { const n = feed.length + 1, paid = n % 6 === 4, r = world.random; const item = { place: n, id: `e${r.id(8)}`, title: `${r.pick(THINGS)} ${r.id(4)}`, kind: paid ? 'paid' : 'free', why: paid ? '' : r.pick(WHY) }; feed.push(item); return item; });
      const html = part.map(i => `<article class="entry" data-id="${i.id}" style="border:1px solid #ddd;margin:8px 0;padding:16px;height:150px"><h3><a href="${i.kind === 'paid' ? `/aclk?ad=${world.ads[0].id}` : `/item/${i.id}`}">${esc(i.title)}</a></h3>${i.kind === 'paid' ? '<small class="promo">推广</small>' : `<small class="why">${esc(i.why)}</small>`}</article>`).join('');
      if (path === '/feed/next') return send('html', html);
      return page('推荐', `<main><h1>为你推荐</h1><div id="feed">${html}</div></main><script>const timers=new Map(),seen=new Set(),eye=new IntersectionObserver(es=>es.forEach(e=>{const id=e.target.dataset.id;clearTimeout(timers.get(id));if(e.isIntersecting&&!seen.has(id))timers.set(id,setTimeout(()=>{seen.add(id);fetch('/seen',{method:'POST',body:JSON.stringify({id})})},800))}),{threshold:.5}),watch=()=>document.querySelectorAll('.entry').forEach(e=>eye.observe(e));watch();
let busy=false;addEventListener('scroll',async()=>{if(busy||innerHeight+scrollY<document.body.scrollHeight-400)return;busy=true;feed.insertAdjacentHTML('beforeend',await(await fetch('/feed/next')).text());watch();busy=false})</script>`, { headers });
    }
    if (path !== '/s') return false;
    // ---- a page of results
    const region = REGIONS[url.searchParams.get('gl')] ? url.searchParams.get('gl') : 'CN', device = req.headers['sec-ch-ua-mobile'] === '?1' || /Mobile/.test(req.headers['user-agent']) ? 'phone' : 'desktop', R = REGIONS[region], view = world.views[`${region}/${device}`];
    const p = Number(url.searchParams.get('p')) || 1, q = url.searchParams.get('q') ?? '', part = view.organic.slice((p - 1) * 10, p * 10); receipt('results', { region, device, p, q });
    if (q !== world.query) return page(q, '<main><p>没有找到结果</p></main>');
    const card = r => `<div class="card"><h3><a href="${esc(r.address)}">${esc(r.title)}</a></h3><cite>${r.host}</cite><p>${esc(r.text)}</p></div>`;
    // At the top each advertisement says so itself; at the bottom only the heading of the group does.
    const paid = (r, each) => `<div class="card"><h3><a href="/aclk?ad=${r.id}&adurl=${encodeURIComponent(r.address)}">${esc(r.title)}</a></h3>${each ? `<small>${R.ad}</small> · ` : ''}<cite>${r.host}</cite><p>${esc(r.text)}</p></div>`;
    return page(q, `<main><form action="/s"><input name="q" value="${esc(q)}" aria-label="${R.field}"></form><div id="results">${p === 1 ? view.top.map(r => paid(r, true)).join('') : ''}${part.slice(0, 4).map(card).join('')}<section><h4>其他人还在搜</h4><a href="/s?q=${encodeURIComponent('相机')}">相机</a> <a href="/s?q=${encodeURIComponent('胶片')}">胶片</a></section>${part.slice(4).map(card).join('')}${p === 1 ? `<h4>${R.group}</h4>${view.bottom.map(r => paid(r, false)).join('')}` : ''}</div>${p * 10 < view.organic.length ? `<a class="next" href="/s?q=${encodeURIComponent(q)}&gl=${region}&p=${p + 1}">${R.next}</a>` : ''}</main>`, { lang: R.lang });
  },
};
