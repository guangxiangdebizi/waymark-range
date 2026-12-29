import { Challenge } from '/client.js';

const h = (tag, props = {}, ...kids) => { const [name, ...cls] = tag.split('.'), el = document.createElement(name); if (cls.length) el.className = cls.join(' '); for (const [k, v] of Object.entries(props)) { if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v !== false && v !== null) el.setAttribute(k, v === true ? '' : v); } el.append(...kids.filter(k => k !== null)); return el; };
const post = async (path, body) => { const got = await fetch(path, { method: 'POST', body: JSON.stringify(body) }), data = await got.json(); if (!got.ok) throw new Error(data.error); return data; };
const main = document.getElementById('study'), lang = document.documentElement.lang.startsWith('zh') ? 'zh' : 'en', T = (await (await fetch(`/list?lang=${lang}`)).json()).words;
const show = (...kids) => { main.replaceChildren(...kids); main.querySelector('h1')?.focus(); }, title = text => h('h1', { tabindex: '-1' }, text);

/** The code is kept for this tab only, so that a reload goes on where it stopped and the next person at this computer starts anew. */
let who = sessionStorage.getItem('who');
const leave = async () => { if (who) await post('/study/withdraw', { who }); sessionStorage.removeItem('who'); who = null; show(title(T['study.gone']), h('p', {}, T['study.goneText'])); };

/** Deleting cannot be undone, and the button stands where a thumb rests: it asks once more. */
const leaving = () => { const button = h('button.quiet', { type: 'button', onclick: () => { button.replaceWith(sure); sure.querySelector('button').focus(); } }, T['study.withdraw']), sure = h('span.row', { role: 'group' }, h('span', {}, T['study.sure']), h('button', { type: 'button', onclick: () => sure.replaceWith(button) }, T['study.keep']), h('button.danger', { type: 'button', onclick: leave }, T['study.delete'])); return button; };

function ask() {
  const agree = h('input', { type: 'checkbox', id: 'agree' }), traces = h('input', { type: 'checkbox', id: 'traces' }), go = h('button.go', { type: 'button', disabled: true, onclick: async () => { ({ who } = await post('/study/join', { consent: T['study.version'], traces: traces.checked, lang, device: matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse' })); sessionStorage.setItem('who', who); next(); } }, T['study.start']);
  agree.addEventListener('change', () => { go.disabled = !agree.checked; });
  show(title(T['study.title']), ...T['study.about'].split('\n').map(p => h('p', {}, p)), h('ul.plain', {}, ...T['study.points'].split('\n').map(p => h('li', {}, p))), h('label.tick', {}, agree, h('span', {}, T['study.agree'])), h('label.tick', {}, traces, h('span', {}, T['study.traces'])), go);
}
async function next() {
  const now = await post('/study/next', { who });
  if (now.done) { show(title(T['study.thanks']), h('p', {}, T['study.code']), h('p.code', {}, who), leaving()); return; }
  const slot = h('div.slot'), after = h('div.after', { hidden: true }), box = new Challenge(slot, { onpass: over, onclosed: over });
  let ended = false; async function over() { if (ended) return; ended = true; rate(); }
  const skip = h('button.quiet', { type: 'button', onclick: async () => { if (ended) return; ended = true; await post('/study/skip', { who, i: now.i }); rate(); } }, T['study.skip']);
  const rate = () => { slot.replaceChildren(); skip.hidden = true; after.hidden = false; after.replaceChildren(h('p.ask', {}, T['study.effort']), h('div.effort', { role: 'group' }, ...[1, 2, 3, 4, 5].map(n => h('button', { type: 'button', 'aria-label': `${n} ${n === 1 ? T['study.easy'] : n === 5 ? T['study.hard'] : ''}`.trim(), onclick: async () => { await post('/study/effort', { who, i: now.i, effort: n }); next(); } }, `${n}`))), h('div.ends', { 'aria-hidden': 'true' }, h('span', {}, `1 ${T['study.easy']}`), h('span', {}, `5 ${T['study.hard']}`)), h('button.quiet', { type: 'button', onclick: next }, T['study.noAnswer'])); after.querySelector('button').focus(); };
  show(h('p.lead', {}, `${now.i + 1} / ${now.of}`), slot, skip, after, h('div.small', {}, leaving()));
  await box.ask({ study: who }); for (const b of slot.querySelectorAll('[data-do]')) b.hidden = true;
}
if (who) next().catch(() => { sessionStorage.removeItem('who'); ask(); }); else ask();
