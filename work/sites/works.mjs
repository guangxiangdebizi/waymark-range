import zh from '../i18n/zh.json' with { type: 'json' };
import en from '../i18n/en.json' with { type: 'json' };
import { lang, T } from '../src/i18n.mjs';
import { esc } from '../src/server.mjs';
import { shown } from './feed.mjs';

function table(words, locale, language) {
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' });
  return {
    lang: locale, dir: 'ltr', number: n => shown(n, language),
    day: d => dates.format(d),
    titles: words.titles, title: words.title, plays: words.plays, date: words.posted,
    next: words.next, more: words.more, gone: words.gone, works: words.videos,
  };
}

// Named reading scenarios need intact Chinese counters, German formats and right-to-left Arabic.
export const LANGUAGES = {
  en: table(en, 'en-US', 'en'),
  zh: table(zh, 'zh-CN', 'zh'),
  de: { lang: 'de-DE', dir: 'ltr', number: n => new Intl.NumberFormat('de-DE', { notation: 'compact', maximumFractionDigits: 1 }).format(n), day: d => new Intl.DateTimeFormat('de-DE', { dateStyle: 'long', timeZone: 'UTC' }).format(d), titles: ['Größe zählt', 'Frühstück für Übermüdete', 'Straßenbahn bei Regen', 'Die alte Küche', 'Käse & Brot', 'Äpfel pflücken'], title: 'Titel', plays: 'Aufrufe', date: 'Veröffentlicht am', next: 'Weiter', more: 'Mehr anzeigen', gone: 'Dieses Werk wurde gelöscht', works: 'Werke' },
  ar: { lang: 'ar-EG', dir: 'rtl', number: n => new Intl.NumberFormat('ar-EG', { notation: 'compact', maximumFractionDigits: 1 }).format(n), day: d => new Intl.DateTimeFormat('ar-EG', { dateStyle: 'long', timeZone: 'UTC' }).format(d), titles: ['صباح في المطبخ', 'المصعد القديم', 'طريق الجبل', 'يوم ممطر', 'سوق الليل', 'قهوة Tokyo الجديدة'], title: 'العنوان', plays: 'المشاهدات', date: 'تاريخ النشر', next: 'التالي', more: 'عرض المزيد', gone: 'تم حذف هذا العمل', works: 'الأعمال' },
};
const PEOPLE = T.people, SAYS = T.says;

/**
 * A creator with a table of works, a page for each work, and comments in threads. options: lang, works, size (rows a page), lost (works whose page is gone,
 * in three ways: an error status, a page that only says so, a page for friends only), comments (threads), everyMs (pages asked for sooner than this get "too many requests").
 */
export default {
  id: 'works',
  build(random, { lang: language = lang, works = 24, lost = 0, comments = 0 } = {}) {
    const L = LANGUAGES[language], make = (i, day) => {
      const at = new Date(day), exact = Math.floor(10 ** (random.next() * 5 + 2));
      return { id: `w${random.id(9)}`, title: `${random.pick(L.titles)} ${i}`, exact, plays: L.number(exact), likes: Math.floor(exact * random.next() * 0.1), seconds: random.int(12, 1500), iso: at.toISOString().slice(0, 10), day: L.day(at), text: `${L.titles[i % L.titles.length]} · ${random.id(12)} · ${'… '.repeat(20)}${random.id(8)}`, tags: random.shuffle(L.titles).slice(0, random.int(1, 3)).map(t => `#${t.replace(/\s+/g, '_')}`), state: 'open' };
    };
    const list = Array.from({ length: works }, (_, i) => make(i + 1, Date.UTC(2026, 10, 30) - i * 2 * 86_400_000));
    random.shuffle(list.slice(1)).slice(0, lost).forEach((work, i) => { work.state = ['error', 'gone', 'friends'][i % 3]; });
    const talk = []; let n = 0; const say = parent => { const gone = random.chance(0.08); talk.push({ id: `c${++n}${random.id(4)}`, parent, author: gone ? '' : random.pick(PEOPLE), text: gone ? T.goneComment : `${random.pick(SAYS)} ${n}`, likes: gone ? 0 : random.int(0, 900) }); return talk.at(-1).id; };
    for (let i = 0; i < comments; i++) { const id = say(''); if (random.chance(0.4) || i === 0) for (let k = random.int(3, 13); k > 0; k--) say(id); }
    return { L, creator: `${L.titles[0]} ${random.id(3)}`, works: list, talk, news: make, random, last: 0, hurried: 0 };
  },
  /** What happens until the next visit: works are published, counters of some move, some works are deleted. The truth about the difference is what this returns. */
  later(world, { fresh = 3, moved = 4, gone = 2 } = {}) {
    const { random, L } = world, others = random.shuffle(world.works), changed = others.slice(0, moved), left = others.slice(moved, moved + gone);
    for (const work of changed) { work.was = work.exact; work.exact += random.int(2e3, 9e5); work.plays = L.number(work.exact); }
    const added = Array.from({ length: fresh }, (_, i) => world.news(100 + i, Date.UTC(2026, 11, 1) + i * 86_400_000));
    world.works = [...added.toReversed(), ...world.works.filter(work => !left.includes(work))];
    return { fresh: added, changed, gone: left.map(({ id }) => id) };
  },
  handle({ url, world, site, send, page, receipt }) {
    const { size = 8, everyMs = 0 } = site.options, { L, works } = world, attrs = { lang: L.lang }, show = (title, body, more = {}) => page(title, `<div dir="${L.dir}">${body}</div>`, { ...attrs, ...more });
    if (url.pathname === '/robots.txt') return send('text/plain', `User-agent: *\nAllow: /\nCrawl-delay: ${everyMs / 1000}\n`);
    if (everyMs && !url.pathname.startsWith('/api/')) { const now = Date.now(), wait = everyMs - (now - world.last); if (wait > 0) { world.hurried++; return show('429', `<h1>429</h1><p>${T.tooFast}</p>`, { status: 429, headers: { 'retry-after': '2' } }); } world.last = now; }
    if (url.pathname === '/') {
      const p = Number(url.searchParams.get('p')) || 1, last = Math.ceil(works.length / size), rows = works.slice((p - 1) * size, p * size);
      return show(world.creator, `<main><h1>${esc(world.creator)}</h1><p>${L.works}: <b id="total">${L.number(works.length)}</b></p><table id="works"><thead><tr><th>${L.title}</th><th>${L.plays}</th><th>${L.date}</th></tr></thead><tbody>${rows.map(w => `<tr data-id="${w.id}"><td><a href="/w/${w.id}">${esc(w.title)}</a></td><td title="${w.exact}">\u200f${esc(w.plays)}</td><td>${esc(w.day)}</td></tr>`).join('')}</tbody></table><nav>${p < last ? `<a class="next" href="/?p=${p + 1}">${L.next}</a>` : ''}</nav></main>`);
    }
    if (url.pathname === '/api/talk') {
      const from = Number(url.searchParams.get('from')) || 0, parent = url.searchParams.get('of') ?? '', all = world.talk.filter(c => c.parent === parent), part = all.slice(from, from + (parent ? 5 : 10));
      receipt('talk', { parent, from });
      return send('json', { left: Math.max(0, all.length - from - part.length), list: part.map(c => ({ ...c, answers: world.talk.filter(x => x.parent === c.id).length })) });
    }
    const id = /^\/w\/(\w+)$/.exec(url.pathname)?.[1]; if (!id) return false;
    const w = works.find(x => x.id === id);
    receipt('opened', { id });
    if (!w || w.state === 'error') return show('404', '<main><h1>404</h1></main>', { status: 404 });
    if (w.state !== 'open') return show(world.creator, `<main><h1 id="unavailable">${w.state === 'gone' ? L.gone : T.friendsOnly}</h1><p><a href="/">←</a></p></main>`);
    return show(w.title, `<main><h1 class="title">${esc(w.title)}</h1><p><span class="plays" title="${w.exact}">${esc(w.plays)}</span> · <span class="likes">${w.likes}</span> ♥ · <time datetime="${w.iso}">${esc(w.day)}</time> · <span class="length">${Math.floor(w.seconds / 60)}:${String(w.seconds % 60).padStart(2, '0')}</span></p>
<p id="text">${esc(w.text.slice(0, 12))}…</p><button id="more">${L.more}</button><p>${w.tags.map(t => `<a class="tag" href="/">${esc(t)}</a>`).join(' ')}</p>${world.talk.length ? `<h2>${T.comments} ${world.talk.length}</h2><div id="talk"></div>` : ''}</main><script>
const make=(tag,cls,text)=>{const e=document.createElement(tag);e.className=cls;if(text!==undefined)e.textContent=text;return e};
document.getElementById('more').onclick=e=>{document.getElementById('text').textContent=${JSON.stringify(w.text)};e.target.remove()};
async function load(box,of,from,label){const r=await fetch('/api/talk?of='+of+'&from='+from),d=await r.json();for(const c of d.list){const e=make('div','comment');e.dataset.id=c.id;e.dataset.parent=c.parent;if(c.author)e.append(make('b','who',c.author));e.append(' ',make('span','says',c.text),' ',make('i','likes',String(c.likes)));box.append(e);if(c.answers){const inner=make('div','answers');inner.style.marginInlineStart='32px';box.append(inner);button(inner,c.id,0,${JSON.stringify(T.showReplies)}.replace('{n}',c.answers))}}
if(d.left)button(box,of,from+d.list.length,label||${JSON.stringify(T.moreReplies)})}
function button(box,of,from,text){const b=make('button','open',text);b.onclick=async()=>{b.disabled=true;b.textContent=${JSON.stringify(T.loading)};await load(box,of,from,of?'':${JSON.stringify(T.moreComments)});b.remove()};box.append(b)}
if(document.getElementById('talk'))load(document.getElementById('talk'),'',0,${JSON.stringify(T.moreComments)});</script>`);
  },
};
