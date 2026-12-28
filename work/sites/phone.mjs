import { T, t } from '../src/i18n.mjs';
/** Small pages as phone sites build them. Each records on the server what was really sent. `kb` counts how often the page saw its visible height shrink, as a phone's keyboard does. */
const js = body => `<script>window.kb=0;const V=visualViewport,H0=V.height;V.addEventListener('resize',()=>{if(V.height<H0-120)kb++});const post=(type,data)=>fetch('/did',{method:'POST',body:JSON.stringify({type,kb,...data})});${body}</script>`;
const sheet = `<style>#s{position:fixed;left:0;right:0;bottom:0;height:56vh;background:#fff;border-top:2px solid #888;display:none;overflow:auto;padding:12px}#s.on{display:block}#m{position:fixed;inset:0;background:#0006;display:none}#m.on{display:block}</style>`;
const PAGES = {
  // The send button is shown only while the keyboard is open, as in many comment boxes.
  comment: `<main><p>${T.article}</p><button id="open">${T.say}</button></main>${sheet}<div id="m"></div><div id="s"><textarea id="t" rows="3" style="width:90%" placeholder="${T.kind}"></textarea><p id="hint">${T.tap}</p><button id="send" hidden>${T.send}</button></div>${js(`const s=document.getElementById('s');open.onclick;document.getElementById('open').onclick=()=>{s.classList.add('on');m.classList.add('on');t.focus()};V.addEventListener('resize',()=>{send.hidden=!(V.height<H0-120)});send.onclick=()=>post('comment',{text:t.value})`)}`,
  // No button at all: the search key of the keyboard is the only way.
  search: `<main><form id="f" action="javascript:void 0"><input id="q" type="search" enterkeyhint="search" placeholder="${T.searchProducts}" style="width:80%"></form><ul id="r"></ul></main>${js(`let c=0;q.addEventListener('compositionend',()=>c++);f.onsubmit=e=>{e.preventDefault();post('search',{q:q.value,compositions:c})}`)}`,
  // Six boxes; the focus goes on by itself.
  code: `<main><p>${T.code}</p><div id="b">${'<input inputmode="numeric" maxlength="1" size="1" class="c">'.repeat(6)}</div></main>${js(`const c=[...document.querySelectorAll('.c')];c.forEach((x,i)=>{x.oninput=()=>{if(x.value&&c[i+1])c[i+1].focus();const v=c.map(y=>y.value).join('');if(v.length===6)post('code',{v})};x.onkeydown=e=>{if(e.key==='Backspace'&&!x.value&&c[i-1])c[i-1].focus()}})`)}`,
  // The button at the lower edge lies under the keyboard while one types.
  pay: `<main style="height:1400px"><label>${T.recipient} <input id="n"></label><br><br><label>${T.address} <input id="a"></label></main><div style="position:fixed;left:0;right:0;bottom:0;padding:10px;background:#eee"><button id="go" style="width:100%">${T.placeOrder}</button></div>${js(`let covered=0;go.addEventListener('pointerdown',()=>{const r=go.getBoundingClientRect();if(r.top>=V.offsetTop+V.height)covered++});go.onclick=()=>post('order',{n:n.value,a:a.value,covered})`)}`,
  // A list inside a half-height sheet; the page behind it must not move.
  pick: `<main style="height:3000px"><button id="open">${T.chooseCity}</button><p id="v"></p></main>${sheet}<div id="m"></div><div id="s"><h3>${T.city}</h3>${Array.from({ length: 60 }, (_, i) => `<p class="o" data-city="${i + 1}" style="padding:10px;margin:0">${t('cityName', { n: i + 1 })}</p>`).join('')}</div>${js(`document.getElementById('open').onclick=()=>{s.classList.add('on');m.classList.add('on')};document.querySelectorAll('.o').forEach(o=>o.onclick=()=>{post('city',{city:o.textContent,behind:Math.round(scrollY)});s.classList.remove('on');m.classList.remove('on')})`)}`,
  // A rich text field with a counter kept by the page, as frameworks do it.
  rich: `<main><div id="e" contenteditable="true" style="min-height:90px;border:1px solid #888;padding:8px"></div><p><b id="n">0</b>/50</p><button id="ok" disabled>${T.publish}</button></main>${js(`let busy=false;const up=()=>{if(busy)return;n.textContent=[...e.innerText.trim()].length;ok.disabled=!+n.textContent};e.addEventListener('compositionstart',()=>busy=true);e.addEventListener('compositionend',()=>{busy=false;up()});e.addEventListener('input',up);ok.onclick=()=>post('publish',{text:e.innerText.trim(),n:+n.textContent})`)}`,
  // Long press opens the menu.
  hold: `<main><p id="msg" style="padding:24px;background:#eef;user-select:none">${T.message}</p><div id="menu" hidden><button id="del">${T.recall}</button></div></main>${js(`let h;msg.addEventListener('touchstart',()=>{h=setTimeout(()=>{menu.hidden=false},500)});msg.addEventListener('touchend',()=>clearTimeout(h));msg.addEventListener('contextmenu',x=>x.preventDefault());del.onclick=()=>post('recall',{})`)}`,
  // A field that formats what is typed, in groups of four.
  number: `<main><input id="p" inputmode="tel" placeholder="${T.mobile}"><button id="ok">${T.continue}</button></main>${js(`p.oninput=()=>{const d=p.value.replace(/\\D/g,'').slice(0,11);p.value=d.replace(/^(\\d{3})(\\d{0,4})(\\d{0,4}).*/,(_,a,b,c)=>[a,b,c].filter(Boolean).join(' '))};ok.onclick=()=>post('phone',{p:p.value})`)}`,
};
export default {
  id: 'phone', pages: Object.keys(PAGES), build: () => ({}),
  handle({ url, req, json, receipt, send, page, site }) {
    if (url.pathname === '/did' && req.method === 'POST') { const { type, ...detail } = json(); receipt(type, detail); return send('json', { ok: true }); }
    const body = PAGES[url.pathname === '/' ? site.options.page : url.pathname.slice(1)]; return body ? page(T.phone, body) : false;
  },
};
