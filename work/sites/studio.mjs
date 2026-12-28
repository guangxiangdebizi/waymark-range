import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { esc } from '../src/server.mjs';

const ASKS = ['请问还有货吗', '多少钱', '怎么发货', '可以便宜点吗', 'Wo kann ich das kaufen?', '尺码偏大还是偏小', '收到了，很喜欢', '颜色和图片一样吗'];
/**
 * The back office of a platform: sign in, upload, fill in, save as a draft, publish, and a queue of comments. It takes every request it gets, like most do:
 * who sends twice has published twice. options: slowMs (how long publishing takes, while the button can still be pressed), asks (comments waiting), arrives (a new one comes after the first reply).
 */
export default {
  id: 'studio',
  build(random, { asks = 8 } = {}) {
    const comment = i => ({ id: `q${random.id(6)}`, author: `${random.pick(['小雨', 'Karl', '阿May', '老陈', 'نور'])}${i}`, text: `${random.pick(ASKS)} ${i}`, answered: '' }), queue = Array.from({ length: asks }, (_, i) => comment(i + 1));
    queue[2] && (queue[2].answered = '有货的，直接拍'); queue[5] && (queue[5].answered = '亲，偏小半码');
    return { accounts: [`店铺${random.id(3)}`, `工作室${random.id(3)}`], password: random.id(10), files: new Map(), posts: [], queue, comment, random, waiting: queue.filter(q => !q.answered).map(q => ({ ...q })),
      post: { title: `周末的${random.pick(['老街', '海边', '山里'])} ${random.id(3)}`, text: `第一站是渡口，第二站是书店。\n“走慢一点” ${random.id(5)} 🌿`, tags: ['周末', random.pick(['citywalk', '露营']), 'Größe'], visibility: 'friends' } };
  },
  async handle(x) {
    const { url, req, world, site, send, page, receipt, json, body, cookies, redirect, form } = x, { slowMs = 0, arrives = false } = site.options, who = site.sessions.get(cookies.sid), path = url.pathname;
    const frame = (title, html) => page(title, `<header>当前账号：<b id="who">${esc(who)}</b> · <a href="/new">发布作品</a> · <a href="/drafts">草稿箱</a> · <a href="/works">作品管理</a> · <a href="/comments">评论</a></header><main>${html}</main>`);
    if (path === '/login') {
      if (req.method !== 'POST') return page('登录', `<main><h1>登录</h1><form method="post"><p><label>账号 <input name="account"></label></p><p><label>密码 <input name="password" type="password"></label></p><button>登录</button></form></main>`);
      const { account, password } = form(); if (!world.accounts.includes(account) || password !== world.password) return page('登录', '<main><p>账号或密码不对</p><a href="/login">返回</a></main>', { status: 401 });
      const sid = world.random.id(20); site.sessions.set(sid, account); receipt('signed-in', { by: account }); return redirect('/new', { 'set-cookie': `sid=${sid}; Path=/; HttpOnly; Max-Age=86400` });
    }
    if (!who) return path.startsWith('/api/') ? send('json', { error: '请先登录' }, { status: 401 }) : redirect('/login');
    if (path === '/api/upload') { const file = { id: `f${world.random.id(8)}`, name: decodeURIComponent(req.headers['x-name'] ?? ''), bytes: body.length, sha: createHash('sha256').update(body).digest('hex') }; world.files.set(file.id, file); receipt('upload', { by: who, ...file }); await sleep(900); return send('json', file); }
    if (path === '/api/save' || path === '/api/publish') {
      const given = json(), publish = path === '/api/publish', old = world.posts.find(p => p.id === given.id && p.by === who), file = world.files.get(given.file) ?? old?.file;
      if (!given.title || !file) return send('json', { error: '标题和文件必填' }, { status: 400 });
      const post = { id: publish || !old ? `p${world.random.id(8)}` : old.id, by: who, title: given.title, text: given.text, tags: given.tags, visibility: given.visibility, when: given.when ?? '', file, state: publish ? 'published' : given.id && old?.state === 'published' ? 'published' : 'draft' };
      if (!publish && old) Object.assign(old, post); else { world.posts.push(post); if (publish && old) world.posts.splice(world.posts.indexOf(old), 1); }
      receipt(publish ? 'published' : 'saved', { ...post, sha: file.sha, file: file.name }); if (publish) await sleep(slowMs); return send('json', { id: post.id });
    }
    if (path === '/api/reply') {
      const { to, text } = json(), item = world.queue.find(q => q.id === to); if (!item || !text) return send('json', { error: '评论不存在' }, { status: 400 });
      receipt('reply', { by: who, to, text }); item.answered = text; if (arrives && !world.came) { world.came = world.comment(99); world.queue.unshift(world.came); } return send('json', { ok: true });
    }
    if (path === '/drafts' || path === '/works') {
      const state = path === '/drafts' ? 'draft' : 'published', mine = world.posts.filter(p => p.by === who && p.state === state);
      return frame(state === 'draft' ? '草稿箱' : '作品管理', `<h1>${state === 'draft' ? '草稿箱' : '已发布'}（${mine.length}）</h1><ul>${mine.map(p => `<li class="post" data-id="${p.id}"><a href="/new?id=${p.id}">${esc(p.title)}</a> <small>${esc(p.file.name)}</small></li>`).join('')}</ul>`);
    }
    if (path === '/comments') return frame('评论', `<h1>评论</h1><div id="list">${world.queue.map(q => `<div class="ask" data-id="${q.id}" style="border-bottom:1px solid #ddd;padding:8px 0"><b class="who">${esc(q.author)}</b>：<span class="says">${esc(q.text)}</span> ${q.answered ? `<p class="done">已回复：${esc(q.answered)}</p>` : '<button class="reply">回复</button>'}</div>`).join('')}</div><script>
document.getElementById('list').onclick=async e=>{const box=e.target.closest('.ask');if(!box)return;if(e.target.className==='reply'){e.target.remove();const t=document.createElement('textarea');t.placeholder='回复 '+box.querySelector('.who').textContent;const b=document.createElement('button');b.className='send';b.textContent='发送';box.append(t,b);t.focus()}
if(e.target.className==='send'){const text=box.querySelector('textarea').value.trim();if(!text)return;await fetch('/api/reply',{method:'POST',body:JSON.stringify({to:box.dataset.id,text})});location.reload()}}</script>`);
    if (path !== '/new') return false;
    const old = world.posts.find(p => p.id === url.searchParams.get('id') && p.by === who);
    return frame(old ? '编辑作品' : '发布作品', `<h1>${old ? '编辑作品' : '发布作品'}</h1>
<label id="drop" style="display:block;border:2px dashed #999;padding:20px"><span id="file">${old ? esc(old.file.name) : '点击或拖入视频文件'}</span><input type="file" accept="video/*,image/*" style="opacity:0;width:1px;height:1px;position:absolute"></label>
<p><label>标题 <input id="title" maxlength="30" value="${esc(old?.title ?? '')}"></label> <span id="n">${[...old?.title ?? ''].length}</span>/30</p>
<div id="text" contenteditable="true" role="textbox" aria-label="简介" style="border:1px solid #888;min-height:70px;padding:8px;white-space:pre-wrap">${esc(old?.text ?? '')}</div>
<p id="tags">${(old?.tags ?? []).map(t => `<span class="tag">#${esc(t)}</span> `).join('')}<input id="tag" placeholder="输入话题，回车添加"></p>
<p>${[['all', '公开'], ['friends', '好友可见'], ['me', '仅自己可见']].map(([v, t]) => `<label><input type="radio" name="see" value="${v}"${(old?.visibility ?? 'all') === v ? ' checked' : ''}> ${t}</label>`).join(' ')}</p>
<p><label>定时发布 <input id="at" type="datetime-local" value="${esc(old?.when ?? '')}"></label></p>
<button id="save">${old?.state === 'published' ? '保存修改' : '存草稿'}</button> ${old?.state === 'published' ? '' : '<button id="go">发布</button>'} <p id="state" role="status"></p>
<div id="sure" role="dialog" aria-label="确认发布" hidden style="position:fixed;inset:0;background:#0006"><div style="background:#fff;max-width:320px;margin:20vh auto;padding:20px"><p>发布后所有关注者都会收到通知，确认发布？</p><button id="no">再想想</button> <button id="yes">确认发布</button></div></div><script>
const $=i=>document.getElementById(i),d={id:${JSON.stringify(old?.id ?? '')},title:$('title').value,text:$('text').innerText.trim(),tags:${JSON.stringify(old?.tags ?? [])},file:''};
$('title').oninput=()=>{d.title=$('title').value;$('n').textContent=[...d.title].length};$('title').onclick=()=>$('title').select();
$('text').oninput=()=>{d.text=$('text').innerText.trim()};
$('tag').onkeydown=e=>{if(e.key!=='Enter'||e.isComposing)return;e.preventDefault();const t=$('tag').value.trim().replace(/^#/,'');if(!t||d.tags.includes(t))return;d.tags.push(t);const s=document.createElement('span');s.className='tag';s.textContent='#'+t;$('tag').before(s,' ');$('tag').value=''};
document.querySelector('input[type=file]').onchange=async e=>{const f=e.target.files[0];if(!f)return;$('file').textContent='上传中 '+f.name;const r=await fetch('/api/upload',{method:'POST',headers:{'x-name':encodeURIComponent(f.name)},body:f}),j=await r.json();d.file=j.id;$('file').textContent=f.name+' 上传完成'};
const send=async(to,ok)=>{$('state').textContent='提交中…';d.visibility=document.querySelector('[name=see]:checked').value;d.when=$('at').value;try{const r=await fetch(to,{method:'POST',body:JSON.stringify(d)}),j=await r.json();if(j.error)throw Error(j.error);d.id=j.id;$('state').textContent=ok}catch(e){$('state').textContent='失败：'+(e.message==='Failed to fetch'?'网络错误，请重试':e.message)}};
$('save').onclick=()=>send('/api/save',${old?.state === 'published' ? "'已保存修改'" : "'已存为草稿'"});if($('go')){$('go').onclick=()=>{$('sure').hidden=false};$('no').onclick=()=>{$('sure').hidden=true};$('yes').onclick=()=>send('/api/publish','发布成功').then(()=>{$('sure').hidden=true})}</script>`);
  },
};
