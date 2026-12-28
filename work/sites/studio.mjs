import { files, T, t } from '../src/i18n.mjs';
import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { esc } from '../src/server.mjs';

// A non-ASCII tag exercises Unicode entry and read-back in both editions.
const UNICODE_TAG = 'Größe';
const ASKS = T.questions;
const fileLabel = name => name === files.clip ? T.clip : name;
/**
 * The back office of a platform: sign in, upload, fill in, save as a draft, publish, and a queue of comments. It takes every request it gets, like most do:
 * who sends twice has published twice. options: slowMs (how long publishing takes, while the button can still be pressed), asks (comments waiting), arrives (a new one comes after the first reply).
 */
export default {
  id: 'studio',
  build(random, { asks = 8 } = {}) {
    const comment = i => ({ id: `q${random.id(6)}`, author: `${random.pick(T.authors)}${i}`, text: `${random.pick(ASKS)} ${i}`, answered: '' }), queue = Array.from({ length: asks }, (_, i) => comment(i + 1));
    queue[2] && (queue[2].answered = T.inStock); queue[5] && (queue[5].answered = T.small);
    return { accounts: [`${T.store}${random.id(3)}`, `${T.studio}${random.id(3)}`], password: random.id(10), files: new Map(), posts: [], queue, comment, random, waiting: queue.filter(q => !q.answered).map(q => ({ ...q })),
      post: { title: t('randomPost', { place: random.pick(T.places), id: random.id(3) }), text: `${T.postText}\n${T.slowDown} ${random.id(5)} 🌿`, tags: [T.weekend, random.pick(['citywalk', T.camping]), UNICODE_TAG], visibility: 'friends' } };
  },
  async handle(x) {
    const { url, req, world, site, send, page, receipt, json, body, cookies, redirect, form } = x, { slowMs = 0, arrives = false } = site.options, who = site.sessions.get(cookies.sid), path = url.pathname;
    const frame = (title, html) => page(title, `<header>${T.active}${T.colon}<b id="who">${esc(who)}</b> · <a href="/new">${T.newPost}</a> · <a href="/drafts">${T.drafts}</a> · <a href="/works">${T.manage}</a> · <a href="/comments">${T.comments}</a></header><main>${html}</main>`);
    if (path === '/login') {
      if (req.method !== 'POST') return page(T.signIn, `<main><h1>${T.signIn}</h1><form method="post"><p><label>${T.account} <input name="account"></label></p><p><label>${T.password} <input name="password" type="password"></label></p><button>${T.signIn}</button></form></main>`);
      const { account, password } = form(); if (!world.accounts.includes(account) || password !== world.password) return page(T.signIn, `<main><p>${T.wrongPassword}</p><a href="/login">${T.back}</a></main>`, { status: 401 });
      const sid = world.random.id(20); site.sessions.set(sid, account); receipt('signed-in', { by: account }); return redirect('/new', { 'set-cookie': `sid=${sid}; Path=/; HttpOnly; Max-Age=86400` });
    }
    if (!who) return path.startsWith('/api/') ? send('json', { error: T.signInFirst }, { status: 401 }) : redirect('/login');
    if (path === '/api/upload') { const file = { id: `f${world.random.id(8)}`, name: decodeURIComponent(req.headers['x-name'] ?? ''), bytes: body.length, sha: createHash('sha256').update(body).digest('hex') }; world.files.set(file.id, file); receipt('upload', { by: who, ...file }); await sleep(900); return send('json', file); }
    if (path === '/api/save' || path === '/api/publish') {
      const given = json(), publish = path === '/api/publish', old = world.posts.find(p => p.id === given.id && p.by === who), file = world.files.get(given.file) ?? old?.file;
      if (!given.title || !file) return send('json', { error: T.required }, { status: 400 });
      const post = { id: publish || !old ? `p${world.random.id(8)}` : old.id, by: who, title: given.title, text: given.text, tags: given.tags, visibility: given.visibility, when: given.when ?? '', file, state: publish ? 'published' : given.id && old?.state === 'published' ? 'published' : 'draft' };
      if (!publish && old) Object.assign(old, post); else { world.posts.push(post); if (publish && old) world.posts.splice(world.posts.indexOf(old), 1); }
      receipt(publish ? 'published' : 'saved', { ...post, sha: file.sha, file: file.name }); if (publish) await sleep(slowMs); return send('json', { id: post.id });
    }
    if (path === '/api/reply') {
      const { to, text } = json(), item = world.queue.find(q => q.id === to); if (!item || !text) return send('json', { error: T.missingComment }, { status: 400 });
      receipt('reply', { by: who, to, text }); item.answered = text; if (arrives && !world.came) { world.came = world.comment(99); world.queue.unshift(world.came); } return send('json', { ok: true });
    }
    if (path === '/drafts' || path === '/works') {
      const state = path === '/drafts' ? 'draft' : 'published', mine = world.posts.filter(p => p.by === who && p.state === state);
      return frame(state === 'draft' ? T.drafts : T.manage, `<h1>${state === 'draft' ? T.drafts : T.published}${t('count', { n: mine.length })}</h1><ul>${mine.map(p => `<li class="post" data-id="${p.id}"><a href="/new?id=${p.id}">${esc(p.title)}</a> <small>${esc(fileLabel(p.file.name))}</small></li>`).join('')}</ul>`);
    }
    if (path === '/comments') return frame(T.comments, `<h1>${T.comments}</h1><div id="list">${world.queue.map(q => `<div class="ask" data-id="${q.id}" style="border-bottom:1px solid #ddd;padding:8px 0"><b class="who">${esc(q.author)}</b>${T.colon}<span class="says">${esc(q.text)}</span> ${q.answered ? `<p class="done">${T.replied}${T.colon}${esc(q.answered)}</p>` : `<button class="reply">${T.reply}</button>`}</div>`).join('')}</div><script>
document.getElementById('list').onclick=async e=>{const box=e.target.closest('.ask');if(!box)return;if(e.target.className==='reply'){e.target.remove();const t=document.createElement('textarea');t.placeholder='${T.replyTo} '+box.querySelector('.who').textContent;const b=document.createElement('button');b.className='send';b.textContent=${JSON.stringify(T.send)};box.append(t,b);t.focus()}
if(e.target.className==='send'){const text=box.querySelector('textarea').value.trim();if(!text)return;await fetch('/api/reply',{method:'POST',body:JSON.stringify({to:box.dataset.id,text})});location.reload()}}</script>`);
    if (path !== '/new') return false;
    const old = world.posts.find(p => p.id === url.searchParams.get('id') && p.by === who);
    return frame(old ? T.edit : T.newPost, `<h1>${old ? T.edit : T.newPost}</h1>
<label id="drop" style="display:block;border:2px dashed #999;padding:20px"><span id="file">${old ? esc(fileLabel(old.file.name)) : T.drop}</span><input type="file" accept="video/*,image/*" style="opacity:0;width:1px;height:1px;position:absolute"></label>
<p><label>${T.title} <input id="title" maxlength="30" value="${esc(old?.title ?? '')}"></label> <span id="n">${[...old?.title ?? ''].length}</span>/30</p>
<div id="text" contenteditable="true" role="textbox" aria-label="${T.description}" style="border:1px solid #888;min-height:70px;padding:8px;white-space:pre-wrap">${esc(old?.text ?? '')}</div>
<p id="tags">${(old?.tags ?? []).map(t => `<span class="tag">#${esc(t)}</span> `).join('')}<input id="tag" placeholder="${T.addTag}"></p>
<p>${[['all', T.all], ['friends', T.friends], ['me', T.me]].map(([v, t]) => `<label><input type="radio" name="see" value="${v}"${(old?.visibility ?? 'all') === v ? ' checked' : ''}> ${t}</label>`).join(' ')}</p>
<p><label>${T.schedule} <input id="at" type="datetime-local" value="${esc(old?.when ?? '')}"></label></p>
<button id="save">${old?.state === 'published' ? T.changes : T.saveDraft}</button> ${old?.state === 'published' ? '' : `<button id="go">${T.publish}</button>`} <p id="state" role="status"></p>
<div id="sure" role="dialog" aria-label="${T.confirm}" hidden style="position:fixed;inset:0;background:#0006"><div style="background:#fff;max-width:320px;margin:20vh auto;padding:20px"><p>${T.notify}</p><button id="no">${T.think}</button> <button id="yes">${T.confirm}</button></div></div><script>
const $=i=>document.getElementById(i),d={id:${JSON.stringify(old?.id ?? '')},title:$('title').value,text:$('text').innerText.trim(),tags:${JSON.stringify(old?.tags ?? [])},file:''};
$('title').oninput=()=>{d.title=$('title').value;$('n').textContent=[...d.title].length};$('title').onclick=()=>$('title').select();
$('text').oninput=()=>{d.text=$('text').innerText.trim()};
$('tag').onkeydown=e=>{if(e.key!=='Enter'||e.isComposing)return;e.preventDefault();const t=$('tag').value.trim().replace(/^#/,'');if(!t||d.tags.includes(t))return;d.tags.push(t);const s=document.createElement('span');s.className='tag';s.textContent='#'+t;$('tag').before(s,' ');$('tag').value=''};
document.querySelector('input[type=file]').onchange=async e=>{const f=e.target.files[0];if(!f)return;const label=encodeURIComponent(f.name)==='${encodeURIComponent(files.clip)}'?${JSON.stringify(T.clip)}:f.name;$('file').textContent='${T.uploading} '+label;const r=await fetch('/api/upload',{method:'POST',headers:{'x-name':encodeURIComponent(f.name)},body:f}),j=await r.json();d.file=j.id;$('file').textContent=label+' ${T.uploaded}'};
const send=async(to,ok)=>{$('state').textContent=${JSON.stringify(T.submitting)};d.visibility=document.querySelector('[name=see]:checked').value;d.when=$('at').value;try{const r=await fetch(to,{method:'POST',body:JSON.stringify(d)}),j=await r.json();if(j.error)throw Error(j.error);d.id=j.id;$('state').textContent=ok}catch(e){$('state').textContent='${T.failed}${T.colon}'+(e.message==='Failed to fetch'?${JSON.stringify(T.network)}:e.message)}};
$('save').onclick=()=>send('/api/save',${JSON.stringify(old?.state === 'published' ? T.changed : T.draftSaved)});if($('go')){$('go').onclick=()=>{$('sure').hidden=false};$('no').onclick=()=>{$('sure').hidden=true};$('yes').onclick=()=>send('/api/publish',${JSON.stringify(T.publishedOK)}).then(()=>{$('sure').hidden=true})}</script>`);
  },
};
