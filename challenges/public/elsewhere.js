// The pages beside a challenge: an inbox with made-up mail and a second device that shows codes. Both only ask the range what there is.
const h = (tag, props = {}, ...kids) => { const [name, ...cls] = tag.split('.'), el = document.createElement(name); if (cls.length) el.className = cls.join(' '); for (const [k, v] of Object.entries(props)) if (v !== null) el.setAttribute(k, v); el.append(...kids.filter(k => k !== null)); return el; };
const get = async path => (await fetch(path)).json(), { words: T } = await get('/list'), main = document.querySelector('main'), list = h('ul.items'), none = h('p.lead', { role: 'status' }), clock = h('p.clock');
main.append(h('h1', {}, document.title), clock, none, list);
const time = ms => new Date(ms).toLocaleTimeString(document.documentElement.lang);

async function inbox() {
  const { mails } = await get('/inbox/list'), here = new Set([...list.children].map(li => li.dataset.id)); none.textContent = mails.length ? '' : T.inboxEmpty;
  // What is there stays as it is, opened or not; only new mail is put in, the newest on top.
  for (const m of [...mails].reverse()) if (!here.has(m.id)) { const li = h('li', { 'data-id': m.id, 'data-at': m.at }, h('details', {}, h('summary', {}, h('strong', {}, m.subject), h('span', {}, `${m.from} · ${time(m.at)}`)), h('p', {}, m.text))), after = [...list.children].find(x => Number(x.dataset.at) <= m.at) ?? null; list.insertBefore(li, after); }
}
async function device() {
  const { codes, clock: now } = await get('/device/codes'); none.textContent = codes.length ? '' : T.deviceEmpty; clock.textContent = now ? `${T.deviceClock}: ${time(now)}` : '';
  list.replaceChildren(...codes.map(c => h('li', {}, h('strong', {}, c.name), h('p.code', {}, c.code), h('progress', { max: c.period, value: c.left, 'aria-hidden': 'true' }), h('small', {}, T.left.replace('{n}', c.left)))));
}
const show = { inbox, device }[main.id]; await show(); setInterval(() => show().catch(() => {}), 1000);
