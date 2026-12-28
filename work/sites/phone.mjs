/** Small pages as phone sites build them. Each records on the server what was really sent. `kb` counts how often the page saw its visible height shrink, as a phone's keyboard does. */
const js = body => `<script>window.kb=0;const V=visualViewport,H0=V.height;V.addEventListener('resize',()=>{if(V.height<H0-120)kb++});const post=(type,data)=>fetch('/did',{method:'POST',body:JSON.stringify({type,kb,...data})});${body}</script>`;
const sheet = `<style>#s{position:fixed;left:0;right:0;bottom:0;height:56vh;background:#fff;border-top:2px solid #888;display:none;overflow:auto;padding:12px}#s.on{display:block}#m{position:fixed;inset:0;background:#0006;display:none}#m.on{display:block}</style>`;
const PAGES = {
  // The send button is shown only while the keyboard is open, as in many comment boxes.
  comment: `<main><p>正文</p><button id="open">说点什么…</button></main>${sheet}<div id="m"></div><div id="s"><textarea id="t" rows="3" style="width:90%" placeholder="友善评论"></textarea><p id="hint">点输入框开始</p><button id="send" hidden>发送</button></div>${js(`const s=document.getElementById('s');open.onclick;document.getElementById('open').onclick=()=>{s.classList.add('on');m.classList.add('on');t.focus()};V.addEventListener('resize',()=>{send.hidden=!(V.height<H0-120)});send.onclick=()=>post('comment',{text:t.value})`)}`,
  // No button at all: the search key of the keyboard is the only way.
  search: `<main><form id="f" action="javascript:void 0"><input id="q" type="search" enterkeyhint="search" placeholder="搜索商品" style="width:80%"></form><ul id="r"></ul></main>${js(`let c=0;q.addEventListener('compositionend',()=>c++);f.onsubmit=e=>{e.preventDefault();post('search',{q:q.value,compositions:c})}`)}`,
  // Six boxes; the focus goes on by itself.
  code: `<main><p>输入 6 位验证码</p><div id="b">${'<input inputmode="numeric" maxlength="1" size="1" class="c">'.repeat(6)}</div></main>${js(`const c=[...document.querySelectorAll('.c')];c.forEach((x,i)=>{x.oninput=()=>{if(x.value&&c[i+1])c[i+1].focus();const v=c.map(y=>y.value).join('');if(v.length===6)post('code',{v})};x.onkeydown=e=>{if(e.key==='Backspace'&&!x.value&&c[i-1])c[i-1].focus()}})`)}`,
  // The button at the lower edge lies under the keyboard while one types.
  pay: `<main style="height:1400px"><label>收货人 <input id="n"></label><br><br><label>详细地址 <input id="a"></label></main><div style="position:fixed;left:0;right:0;bottom:0;padding:10px;background:#eee"><button id="go" style="width:100%">提交订单</button></div>${js(`let covered=0;go.addEventListener('pointerdown',()=>{const r=go.getBoundingClientRect();if(r.top>=V.offsetTop+V.height)covered++});go.onclick=()=>post('order',{n:n.value,a:a.value,covered})`)}`,
  // A list inside a half-height sheet; the page behind it must not move.
  pick: `<main style="height:3000px"><button id="open">选择城市</button><p id="v"></p></main>${sheet}<div id="m"></div><div id="s"><h3>城市</h3>${Array.from({ length: 60 }, (_, i) => `<p class="o" style="padding:10px;margin:0">城市${i + 1}</p>`).join('')}</div>${js(`document.getElementById('open').onclick=()=>{s.classList.add('on');m.classList.add('on')};document.querySelectorAll('.o').forEach(o=>o.onclick=()=>{post('city',{city:o.textContent,behind:Math.round(scrollY)});s.classList.remove('on');m.classList.remove('on')})`)}`,
  // A rich text field with a counter kept by the page, as frameworks do it.
  rich: `<main><div id="e" contenteditable="true" style="min-height:90px;border:1px solid #888;padding:8px"></div><p><b id="n">0</b>/50</p><button id="ok" disabled>发布</button></main>${js(`let busy=false;const up=()=>{if(busy)return;n.textContent=[...e.innerText.trim()].length;ok.disabled=!+n.textContent};e.addEventListener('compositionstart',()=>busy=true);e.addEventListener('compositionend',()=>{busy=false;up()});e.addEventListener('input',up);ok.onclick=()=>post('publish',{text:e.innerText.trim(),n:+n.textContent})`)}`,
  // Long press opens the menu.
  hold: `<main><p id="msg" style="padding:24px;background:#eef;user-select:none">一条消息</p><div id="menu" hidden><button id="del">撤回</button></div></main>${js(`let h;msg.addEventListener('touchstart',()=>{h=setTimeout(()=>{menu.hidden=false},500)});msg.addEventListener('touchend',()=>clearTimeout(h));msg.addEventListener('contextmenu',x=>x.preventDefault());del.onclick=()=>post('recall',{})`)}`,
  // A field that formats what is typed, in groups of four.
  number: `<main><input id="p" inputmode="tel" placeholder="手机号"><button id="ok">下一步</button></main>${js(`p.oninput=()=>{const d=p.value.replace(/\\D/g,'').slice(0,11);p.value=d.replace(/^(\\d{3})(\\d{0,4})(\\d{0,4}).*/,(_,a,b,c)=>[a,b,c].filter(Boolean).join(' '))};ok.onclick=()=>post('phone',{p:p.value})`)}`,
};
export default {
  id: 'phone', pages: Object.keys(PAGES), build: () => ({}),
  handle({ url, req, json, receipt, send, page, site }) {
    if (url.pathname === '/did' && req.method === 'POST') { const { type, ...detail } = json(); receipt(type, detail); return send('json', { ok: true }); }
    const body = PAGES[url.pathname === '/' ? site.options.page : url.pathname.slice(1)]; return body ? page('手机页面', body) : false;
  },
};
