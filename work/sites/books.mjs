import { displayDate, files, lang, locale, T } from '../src/i18n.mjs';
import { setTimeout as sleep } from 'node:timers/promises';
import { writeCsv, writeXlsx } from '../src/tables.mjs';

const money = cents => `¥${(cents / 100).toLocaleString(locale, { minimumFractionDigits: 2 })}`, DAY = 86_400_000, iso = at => new Date(at).toISOString().slice(0, 10);
/** Names as shops really have them: some would calculate, call or lose their zeros in a table program. */
const GOODS = T.products;
/**
 * The figures of a shop: a table sorted, filtered and paged by the server, a range of days, a curve whose numbers are only shown under the pointer, exports, and
 * on the other site the books of the accountant, which differ on some days for a stated reason. options: slowMs (how long an answer takes).
 */
export default {
  id: 'books',
  build(random, { orders = 163 } = {}) {
    const first = Date.UTC(2026, 9, 20), list = Array.from({ length: orders }, (_, i) => ({ id: `A${String(i + 1).padStart(6, '0')}`, code: String(random.int(1, 99999)).padStart(6, '0'), goods: random.pick(GOODS), status: random.pick([T.completed, T.completed, T.refunded, T.pending]), cents: random.int(990, 2_000_000), at: first + random.int(0, 41) * DAY }));
    list.forEach((o, i) => { o.cents += i % 100; o.day = iso(o.at); });
    const days = Array.from({ length: 14 }, (_, i) => ({ day: iso(Date.UTC(2026, 10, 10) + i * DAY), cents: random.int(80_000, 9_000_000) })), other = random.shuffle(days.slice()).slice(0, 3).map(d => d.day);
    return { basis: T.basis, orders: random.shuffle(list), days, ledger: days.map(d => ({ day: d.day, cents: other.includes(d.day) ? d.cents - random.int(1_000, 60_000) : d.cents })), differ: other.sort() };
  },
  HEAD: [T.orderNo, T.sku, T.goods, T.status, T.amount, T.date], rowOf: o => [o.id, o.code, o.goods, o.status, o.cents / 100, o.day],
  async handle(x) {
    const { url, req, world, site, send, page, receipt, cookies } = x, path = url.pathname, { slowMs = 250 } = site.options, q = name => url.searchParams.get(name) ?? '';
    const chosen = () => world.orders.filter(o => (!q('status') || o.status === q('status')) && (!q('from') || o.day >= q('from')) && (!q('to') || o.day <= q('to')));
    const frame = (title, html) => page(title, `<header><a href="/orders">${T.orders}</a> · <a href="/overview">${T.overview}</a> · <a href="/trend">${T.trend}</a> · <a href="/exports">${T.export}</a></header><main><h1>${title}</h1>${html}</main>`, { headers: { 'set-cookie': 'sid=ok; Path=/; HttpOnly' } });
    if (x.other && path === '/ledger') return page(T.ledger, `<main><h1>${T.ledger}</h1><p id="basis">${world.basis}</p><table id="ledger"><thead><tr><th>${T.date}</th><th>${T.net}</th></tr></thead><tbody>${world.ledger.map(d => `<tr><td>${d.day}</td><td>${money(d.cents)}</td></tr>`).join('')}</tbody></table></main>`);
    if (path === '/api/orders') {
      const by = { cents: 'cents', day: 'at', id: 'id' }[q('sort')], sign = q('dir') === 'desc' ? -1 : 1, all = chosen(), p = Number(q('p')) || 1; if (by) all.sort((a, b) => (a[by] < b[by] ? -1 : a[by] > b[by] ? 1 : 0) * sign);
      receipt('asked', { sort: q('sort'), dir: q('dir'), status: q('status'), p }); await sleep(slowMs); return send('json', { total: all.length, pages: Math.max(1, Math.ceil(all.length / 20)), rows: all.slice((p - 1) * 20, p * 20).map(o => ({ ...o, money: money(o.cents) })) });
    }
    if (path === '/api/sum') { const all = chosen(); receipt('sum', { from: q('from'), to: q('to') }); await sleep(slowMs * 3); return send('json', { orders: all.length, money: money(all.reduce((n, o) => n + o.cents, 0)) }); }
    if (path === '/orders') return frame(T.orders, `<p><select id="status" aria-label="${T.status}"><option value="">${T.allStatus}</option><option>${T.completed}</option><option>${T.refunded}</option><option>${T.pending}</option></select> ${T.total} <b id="total">…</b> <span id="unit">${T.ordersUnit}</span></p>
<table id="t" style="white-space:pre-line"><thead><tr><th>${T.orderNo}</th><th>${T.sku}</th><th>${T.goods}</th><th>${T.status}</th><th aria-sort="none"><button data-sort="cents">${T.amount}</button></th><th aria-sort="none"><button data-sort="day">${T.date}</button></th></tr></thead><tbody></tbody></table><p><button id="prev">${T.prev}</button> <span id="at"></span> <button id="next">${T.next}</button></p><script>
const $=i=>document.getElementById(i),s={sort:'',dir:'',p:1};let n=0;async function load(){const mine=++n;$('t').setAttribute('aria-busy','true');const r=await(await fetch('/api/orders?'+new URLSearchParams({...s,status:$('status').value}))).json();if(mine!==n)return;$('total').textContent=r.total;$('unit').textContent=r.total===1?'${T.singleOrderUnit}':'${T.ordersUnit}';$('at').textContent=s.p+' / '+r.pages;$('prev').disabled=s.p<2;$('next').disabled=s.p>=r.pages;
t.tBodies[0].replaceChildren(...r.rows.map(o=>{const tr=document.createElement('tr');for(const v of [o.id,o.code,o.goods,o.status,o.money,o.day]){const d=document.createElement('td');d.textContent=v;tr.append(d)}return tr}));document.querySelectorAll('th[aria-sort]').forEach(h=>h.setAttribute('aria-sort',h.firstChild.dataset.sort!==s.sort?'none':s.dir==='desc'?'descending':'ascending'));$('t').setAttribute('aria-busy','false')}
$('status').onchange=()=>{s.p=1;load()};$('prev').onclick=()=>{s.p--;load()};$('next').onclick=()=>{s.p++;load()};document.querySelectorAll('[data-sort]').forEach(b=>b.onclick=()=>{s.dir=s.sort===b.dataset.sort&&s.dir==='asc'?'desc':'asc';s.sort=b.dataset.sort;s.p=1;load()});load()</script>`);
    if (path === '/overview') return frame(T.overview, `<p><button id="range" aria-haspopup="dialog">${displayDate('2026-11-24')}${T.rangeJoin}${displayDate('2026-11-30')}</button></p><div id="pick" role="dialog" aria-label="${T.pickDate}" hidden style="border:1px solid #888;padding:8px;display:inline-block"></div><div id="cards" aria-busy="true"><p>${T.orders} <b id="orders">…</b></p><p>${T.sales} <b id="money">…</b></p></div><script>
const $=i=>document.getElementById(i);let from='2026-11-24',to='2026-11-30',month=new Date(Date.UTC(2026,11,1)),half='';
let request=0;async function load(){const mine=++request;$('cards').setAttribute('aria-busy','true');const r=await(await fetch('/api/sum?from='+from+'&to='+to)).json();if(mine!==request)return;orders.textContent=r.orders;money.textContent=r.money;$('cards').setAttribute('aria-busy','false')}
function draw(){const y=month.getUTCFullYear(),m=month.getUTCMonth(),first=(new Date(Date.UTC(y,m,1)).getUTCDay()+6)%7,n=new Date(Date.UTC(y,m+1,0)).getUTCDate();let h='<button id="back" aria-label="${T.previousMonth}">‹</button> <b>'+month.toLocaleDateString('${locale}',{year:'numeric',month:'long',timeZone:'UTC'})+'</b> <button id="on" aria-label="${T.nextMonth}">›</button><table role="grid"><tr>'+${JSON.stringify(T.weekdays)}.map(d=>'<th>'+d+'</th>').join('')+'</tr><tr>'+'<td></td>'.repeat(first);
for(let d=1;d<=n;d++){const iso=y+'-'+String(m+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');h+='<td role="gridcell" data-day="'+iso+'" aria-label="'+iso+'" style="cursor:pointer'+(iso===half?';background:#cfe':'')+'">'+d+'</td>';if((first+d)%7===0)h+='</tr><tr>'}pick.innerHTML=h+'</tr></table>'+(half?'<p>${T.endDate}</p>':'<p>${T.startDate}</p>');back.onclick=()=>{month=new Date(Date.UTC(y,m-1,1));draw()};on.onclick=()=>{month=new Date(Date.UTC(y,m+1,1));draw()}}
const showDate=d=>${lang === 'zh' ? 'd' : "new Date(d).toLocaleDateString('en-US',{dateStyle:'medium',timeZone:'UTC'})"};
range.onclick=()=>{pick.hidden=!pick.hidden;half='';draw()};pick.addEventListener('click',e=>{const d=e.target.dataset.day;if(!d)return;if(!half){half=d;draw();return}[from,to]=[half,d].sort();half='';pick.hidden=true;range.dataset.from=from;range.dataset.to=to;range.textContent=showDate(from)+'${T.rangeJoin}'+showDate(to);load()});load()</script>`);
    if (path === '/trend') return frame(T.salesTrend, `<div style="position:relative;width:840px"><canvas id="c" width="840" height="320" role="img" aria-label="${T.salesChart}"></canvas><div id="tip" role="tooltip" hidden style="position:absolute;background:#222;color:#fff;padding:6px 10px;pointer-events:none"></div></div><script>
const data=${JSON.stringify(world.days.map(d => [d.day, money(d.cents), d.cents]))},g=c.getContext('2d'),X=i=>40+i*(760/(data.length-1)),most=Math.max(...data.map(d=>d[2])),Y=v=>290-250*v/most;g.strokeStyle='#0b57d0';g.lineWidth=2;g.beginPath();data.forEach((d,i)=>g[i?'lineTo':'moveTo'](X(i),Y(d[2])));g.stroke();g.fillText('0',10,292);g.fillText((most/${lang === 'zh' ? 1e6 : 1e5}).toFixed(0)+'${T.chartUnit}',4,44);
c.onmousemove=e=>{const i=Math.round((e.offsetX-40)/(760/(data.length-1)));if(!data[i]||Math.abs(X(i)-e.offsetX)>25){tip.hidden=true;return}tip.hidden=false;tip.textContent=data[i][0]+' ${T.sales} '+data[i][1];tip.style.left=Math.min(X(i)+10,640)+'px';tip.style.top='20px'};c.onmouseleave=()=>{tip.hidden=true}</script>`);
    if (path === '/exports') return frame(T.export, `<p><button id="make">${T.prepare}</button> <span id="state" role="status"></span></p><p id="files"></p><p><button id="blob">${T.exportPage}</button></p><script>
make.onclick=async()=>{state.textContent=${JSON.stringify(T.preparing)};make.disabled=true;const r=await(await fetch('/api/export',{method:'POST'})).json();state.textContent=${JSON.stringify(T.ready)};files.innerHTML='<a href="'+r.csv+'">${T.orders}.csv</a> <a href="'+r.xlsx+'">${T.orders}.xlsx</a>'};
document.getElementById('blob').onclick=async()=>{const t=await(await fetch('/api/plain.csv')).text(),a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\\ufeff'+t],{type:'text/csv'}));a.download=decodeURIComponent('${encodeURIComponent(files.pageCsv)}');a.click()}</script>`);
    const table = list => [this.HEAD, ...list.map(this.rowOf)];
    if (path === '/api/export' && req.method === 'POST') { receipt('export'); await sleep(1500); return send('json', { csv: '/files/orders.csv', xlsx: '/files/orders.xlsx' }); }
    if (path === '/api/plain.csv') { receipt('blob'); return send('csv', writeCsv(table(world.orders.slice(0, 20))).slice(1)); }
    const file = /^\/files\/orders\.(csv|xlsx)$/.exec(path)?.[1]; if (!file) return false;
    if (cookies.sid !== 'ok') return page('403', `<h1>${T.signInFirst}</h1>`, { status: 403 });
    receipt('file', { file }); const headers = { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(files.orders)}.${file}` };
    return file === 'csv' ? send('csv', writeCsv(table(world.orders)), { headers }) : send('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', writeXlsx(table(world.orders)), { headers });
  },
};
