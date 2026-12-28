import { texts, format as interpolate } from '../../i18n/index.mjs';
import { CONSENT_VERSION, MIN_GROUPS } from './config.mjs';

export const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const embed = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');

export function pagesFor(lang) {
  const d = texts[lang], htmlLang = lang === 'zh' ? 'zh-CN' : 'en';
  const format = (template, values) => interpolate(template, values, lang);

  /** `collect`: page data for the recorder. Without it the page carries no collecting script at all. */
  function layout({ title, body, collect, scripts = [], head = '', nav = '' }) {
    return `<!doctype html>
<html lang="${htmlLang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow, noarchive"><title>${esc(title)}</title>
<link rel="stylesheet" href="/s/style.css">${head}
${collect ? `<script type="application/json" id="arena-data">${embed(collect)}</script><script src="/s/${collect.raw ? 'record' : 'recorder'}.js"></script>` : ''}
${scripts.map(s => `<script src="${s}" defer></script>`).join('')}</head>
<body><header class="bar"><a class="brand" href="/">${d.site}</a>${nav}</header><main id="app">${body}</main></body></html>`;
  }

  const sessionNav = `<nav><a href="/start">${d.list}</a><a href="/mine">${d.mine}</a><a id="nav-withdraw" href="/withdraw">${d.withdraw}</a></nav>`;

  /** Lets the page take away what marks.js left in the browser. */
  const FORGET = { head: '<meta name="arena-forget">', scripts: ['/s/fp/marks.js'] };

  const landing = forget => layout({ title: d.site, ...(forget ? FORGET : {}), body: `<section class="sheet narrow"><h1>${d.private}</h1>
<p>${d.landing}</p></section>` });

  function problem(key) {
    const [title, text] = d.errors[key];
    return layout({ title, body: `<section class="sheet narrow"><h1>${esc(title)}</h1><p>${esc(text)}</p></section>` });
  }

  function consent({ token, invite, count, participant, resume, canStart, reason, hasData, retentionDays, forget }) {
    const rows = d.collected.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    const start = resume ? `<p class="notice" role="status">${d.started}</p><p><a class="button primary" id="resume" href="/start">${d.resume}</a></p>` : canStart ? `<form method="post" action="/consent" class="consent"><input type="hidden" name="lang" value="${lang}"><input type="hidden" name="token" value="${esc(token)}"><input type="hidden" name="client_epoch" id="client-epoch">
<label class="check"><input type="checkbox" name="agree" value="yes" id="agree" required><span>${d.agree}</span></label>
<label class="check"><input type="checkbox" name="generate" value="yes" id="generate"><span>${d.generate}</span></label>
<button class="primary" id="consent-go">${d.start}</button></form>` : `<p class="notice" role="status">${esc(reason)}</p>`;
    const withdraw = hasData || !canStart ? `<section class="sheet"><h2>${d.deleteTitle}</h2><p>${format(d.removeInvite, { id: esc(invite.participant_id) })}</p>
<form method="post" action="/withdraw"><input type="hidden" name="lang" value="${lang}"><input type="hidden" name="token" value="${esc(token)}"><label class="check"><input type="checkbox" name="sure" value="yes" required id="sure"><span>${d.sure}</span></label><button class="danger" id="withdraw-go">${d.delete}</button></form></section>` : '';
    return layout({ title: d.consent, head: forget ? FORGET.head : '', scripts: ['/s/consent.js', ...(forget ? FORGET.scripts : [])], body: `<section class="sheet"><h1>${d.before}</h1>
<p>${format(d.intro, { count, minutes: Math.max(5, count * 2) })}</p>
<dl class="collected">${rows}</dl>
<h2>${d.use}</h2><p>${d.purpose}</p>
<h2>${d.notice}</h2><ul><li>${d.fiction}</li><li>${d.storage}${retentionDays ? format(d.days, { days: retentionDays }) : ''}${d.period}</li><li>${d.rights}</li></ul>
${start}<p class="fine">${format(d.version, { version: CONSENT_VERSION })}${participant ? format(d.participant, { id: esc(participant) }) : d.assigned}</p></section>${withdraw}` });
  }

  /** The reading scripts of a page: everything once per session, the short set on every page after that. */
  const probes = collect => ['env', ...(collect.surface ? ['surface', 'send'] : []), ...(collect.fingerprint ? ['main', 'lies'] : []), 'automation', 'run'].map(n => `/s/fp/${n}.js`);

  function lobby({ collect, tasks, done, standing, personal }) {
    const next = tasks.find(t => !done.has(t.task_id));
    const items = tasks.map(t => { const state = done.has(t.task_id) ? 'done' : t === next ? 'next' : 'wait'; return `<li class="${state}"><span class="dot" aria-hidden="true"></span><span class="what">${esc(d.titles[t.kind])}${t.rep > 1 ? format(d.rep, { n: t.rep }) : ''}</span><span class="state">${{ done: d.done, next: d.next, wait: '' }[state]}</span></li>`; }).join('');
    const action = next ? `<a class="button primary" id="go" href="/tasks/${next.kind}?rep=${next.rep}" ${collect.fingerprint ? 'aria-disabled="true"' : ''}>${done.size ? d.continue : d.first}</a>`
      : `<p class="notice" id="all-done" role="status">${d.thanks}</p>${standing ? `<p class="fine" id="standing">${esc(standingText(standing))}<a href="/progress">${d.progress}</a></p>` : ''}`;
    // On a shared link the invite does not name anybody, so this address is what a person can come back with.
    const own = personal ? `<p class="fine">${d.keep}<br><code id="personal">${esc(personal)}</code></p>` : '';
    return layout({ title: d.list, collect, nav: sessionNav, scripts: [...(collect.raw ? ['/s/fp/timing.js', ...(collect.fingerprint ? ['/s/fp/marks.js'] : [])] : []), ...probes(collect)],
      body: `<section class="sheet"><h1>${next ? format(d.tasks, { n: tasks.length }) : d.finished}</h1><p>${d.pace}</p><ol class="track">${items}</ol>
<p class="fine" id="fp-state" role="status">${collect.fingerprint ? d.reading : ''}</p>${action}${own}</section>` });
  }

  function standingText({ kind, session }) {
    const where = d.devices[kind.device_class] ?? kind.device_class;
    if (session.traces.length && kind.type === 'human') return format(d.excluded, { traces: session.traces.join(d.join) });
    return `${format(d.standing, { where, n: kind.groups })}${kind.missing ? format(d.shortfall, { n: kind.missing, min: MIN_GROUPS }) : d.enough}${d.period}${lang === 'en' ? ' ' : ''}`;
  }

  /** Shown on the ordinary entry while the direct one is being tried. The form works without a script as well. */
  const route = ({ ping, to, here }) => layout({ title: d.route, scripts: ['/s/route.js'], body: `<section class="sheet narrow" id="route" data-fallback="${d.fallback}" data-ping="${esc(ping)}" data-to="${esc(to)}"><h1>${d.route}</h1>
<p id="route-state" role="status">${d.trying}</p>
<form method="post" action="${esc(here)}"><button class="button" id="route-here">${d.ordinary}</button></form><noscript><p><a href="${esc(to)}">${d.openDirect}</a></p></noscript></section>` });

  function progressPage({ kinds }) {
    const rows = kinds.map(k => `<li${k.missing ? '' : ' class="done"'}><div class="head"><b>${esc(k.kind)}</b><span>${esc(d.devices[k.device_class] ?? k.device_class)}</span></div>
<progress max="${k.needed}" value="${Math.min(k.groups, k.needed)}">${k.groups}</progress><div class="count">${format(d.groups, { n: k.groups })}${k.missing ? format(d.missing, { n: k.missing }) : d.reached}</div>
<p class="fine">${format(d.stats, { starts: k.sessions, ends: k.complete })}${k.excluded ? format(d.skipped, { n: k.excluded }) : ''}${format(d.direct, { n: k.direct })}${k.type === 'agent' ? `${d.separator}${k.machines ? format(d.machines, { n: k.machines }) : d.unknown}` : ''}</p></li>`).join('');
    return layout({ title: d.progress, nav: sessionNav, body: `<section class="sheet"><h1>${format(d.minimum, { n: MIN_GROUPS })}</h1><p>${d.baseline}</p><ul class="kinds" id="progress">${rows}</ul></section>` });
  }

  const task = ({ collect, instance }) => layout({
    title: d.titles[instance.kind], collect, nav: sessionNav, scripts: [...probes(collect), '/s/tasks/common.js', `/s/tasks/${instance.kind}.js`],
    head: `<script type="application/json" id="task-spec">${embed({ kind: instance.kind, task_id: instance.task_id, rep: instance.rep, spec: instance.spec, ui: d.ui })}</script>`,
    body: `<div id="task"></div><noscript>${d.javascript}</noscript>`
  });

  function withdrawPage({ participant, shared }) {
    return layout({ title: d.withdraw, nav: sessionNav, body: `<section class="sheet narrow"><h1>${d.deleteTitle}</h1><p>${format(d.remove, { id: esc(participant) })}${shared ? '' : d.invalidated}</p>
<form method="post" action="/withdraw"><label class="check"><input type="checkbox" name="sure" value="yes" required id="sure"><span>${d.sure}</span></label><button class="danger" id="withdraw-go">${d.delete}</button></form></section>` });
  }

  const withdrawn = (n, shared) => layout({ title: d.removed, ...FORGET, body: `<section class="sheet narrow"><h1>${d.removedTitle}</h1><p id="withdrawn">${format(d.deleted, { n })}${shared ? '' : d.invalid}${d.thank}</p></section>` });

  const short = v => { const t = typeof v === 'string' ? v : JSON.stringify(v); return t.length > 160 ? `${t.slice(0, 160)}…` : t; };

  function mine({ summary, raw }) {
    const groups = summary.groups.map(g => `<details${g.mismatches ? ' open' : ''}><summary>${esc(d.categories[g.category] ?? g.category)}<span class="count">${format(d.items, { n: g.rows.length })}${g.mismatches ? format(d.mismatch, { n: g.mismatches }) : ''}</span></summary>
<table><tbody>${g.rows.map(r => `<tr${r.mismatch ? ' class="mismatch"' : ''}><th scope="row">${esc(r.name)}</th><td>${r.values.map(v => `<div><span class="ctx">${esc(v.where.join(d.join))}</span> <code>${esc(short(v.value))}</code></div>`).join('')}</td></tr>`).join('')}</tbody></table></details>`).join('');
    const events = Object.entries(summary.events).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<li><b>${format(d.itemCount, { n })}</b> ${esc(k)}</li>`).join('');
    return layout({ title: d.mine, nav: sessionNav, body: `<section class="sheet"><h1>${format(d.distinct, { n: summary.distinct })}</h1><p>${format(d.details, { items: summary.items, events: summary.eventTotal })}</p>${raw ? `<p id="raw">${format(d.raw, { realms: raw.realms, parts: raw.parts, events: raw.events })}<a href="/mine/data" download="my-data.json">${d.download}</a></p>` : ''}${groups}<h2>${d.events}</h2><ul class="events">${events || `<li>${d.none}</li>`}</ul></section>` });
  }

  const framePage = parent => `<!doctype html><html lang="${htmlLang}"><head><meta charset="utf-8"><title>${d.frame}</title><script src="/s/fp/env.js"></script><script src="/s/fp/exclusions.js"></script><script src="/s/fp/surface.js"></script><script src="/s/fp/frame.js" data-parent="${esc(parent)}"></script></head><body></body></html>`;
  return { landing, problem, consent, lobby, route, progressPage, task, withdrawPage, withdrawn, mine, framePage };
}
