// Server-rendered pages. Participants read Chinese, so the copy is Chinese.
import { KIND_TITLES } from '../tasks/index.mjs';
import { CONSENT_VERSION, MIN_GROUPS } from './config.mjs';

export const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const embed = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');

/** `collect`: page data for the recorder. Without it the page carries no collecting script at all. */
export function layout({ title, body, collect, scripts = [], head = '', nav = '' }) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow, noarchive"><title>${esc(title)}</title>
<link rel="stylesheet" href="/s/style.css">${head}
${collect ? `<script type="application/json" id="arena-data">${embed(collect)}</script><script src="/s/${collect.raw ? 'record' : 'recorder'}.js"></script>` : ''}
${scripts.map(s => `<script src="${s}" defer></script>`).join('')}</head>
<body><header class="bar"><a class="brand" href="/">北礁测试站</a>${nav}</header><main id="app">${body}</main></body></html>`;
}

const sessionNav = '<nav><a href="/start">任务列表</a><a href="/mine">我的数据</a><a href="/withdraw">撤回</a></nav>';

/** Lets the page take away what marks.js left in the browser. */
export const FORGET = { head: '<meta name="arena-forget">', scripts: ['/s/fp/marks.js'] };

export const landing = forget => layout({ title: '北礁测试站', ...(forget ? FORGET : {}), body: `<section class="sheet narrow"><h1>这里只对受邀的人开放</h1>
<p>这是一个受邀参与的研究测试网站。请用发给你的邀请链接打开。没有邀请链接时，本站不记录任何访问数据。</p></section>` });

export const problem = (title, text) => layout({ title, body: `<section class="sheet narrow"><h1>${esc(title)}</h1><p>${esc(text)}</p></section>` });

const COLLECTED = [
  ['浏览器和设备', '网页不用问你就能读到的一切：浏览器的版本和功能、系统、语言、时区、屏幕、显卡、处理器核数、内存大小的档位、字体、朗读语音、键盘布局、电量、画布和声音的绘制结果，以及浏览器是否被自动化工具控制。要弹窗问你才能用的（位置、摄像头、麦克风、剪贴板、通知）一律不碰。'],
  ['操作过程', '浏览器报告的所有操作：鼠标、触摸、滚动、按键、切换窗口，连同时间、位置和力度。按键只记“字母、数字、退格”这样的类别，不记按了哪个键；你输入、选中、复制、粘贴的文字都不记，只记有多长。'],
  ['手机的晃动', '如果你用手机，会记录它的加速度和转动，不记录位置。'],
  ['网络', '加密连接和每个请求的原始样子、先后和时间，能看出操作系统、浏览器和线路类型。IP 只保存前三段（例如 203.0.113.0/24）和所属运营商编号，不保存完整地址。'],
  ['电脑的快慢', '在你的浏览器里做几秒钟的小计算和小绘图，记下用了多久。'],
  ['下次再来', '在你的浏览器里放一个只有本站能看到的记号，你再来时看它还在不在。撤回时一起清掉。']
];

export function consent({ token, invite, count, participant, resume, canStart, reason, hasData, retentionDays, forget }) {
  const rows = COLLECTED.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  const start = resume ? '<p class="notice" role="status">你在这个浏览器里已经开始了。</p><p><a class="button primary" id="resume" href="/start">继续</a></p>' : canStart ? `<form method="post" action="/consent" class="consent"><input type="hidden" name="token" value="${esc(token)}"><input type="hidden" name="client_epoch" id="client-epoch">
<label class="check"><input type="checkbox" name="agree" value="yes" id="agree" required><span>我看过上面的说明，同意在这次测试中记录这些数据</span></label>
<label class="check"><input type="checkbox" name="generate" value="yes" id="generate"><span>可选：也同意用我的鼠标、触摸、滚动和按键节奏，训练模仿真人动作的模型</span></label>
<button class="primary" id="consent-go">同意并开始</button></form>` : `<p class="notice" role="status">${esc(reason)}</p>`;
  const withdraw = hasData || !canStart ? `<section class="sheet"><h2>撤回并删除</h2><p>参与编号 ${esc(invite.participant_id)} 的全部数据会立即从本机删除，这个链接也随之失效。</p>
<form method="post" action="/withdraw"><input type="hidden" name="token" value="${esc(token)}"><label class="check"><input type="checkbox" name="sure" value="yes" required id="sure"><span>我确定要删除，删除后无法恢复</span></label><button class="danger" id="withdraw-go">删除我的数据</button></form></section>` : '';
  return layout({ title: '参与说明', head: forget ? FORGET.head : '', scripts: ['/s/consent.js', ...(forget ? FORGET.scripts : [])], body: `<section class="sheet"><h1>开始前，请先看看会记录什么</h1>
<p>这是一项研究：看看一个普通网站能从访问者那里得知哪些信息，以及真人和自动化程序的操作有什么不同。你会完成 ${count} 个小任务，大约需要 ${Math.max(5, count * 2)} 分钟。</p>
<dl class="collected">${rows}</dl>
<h2>用来做什么</h2><p>用来研究怎样分辨真人和自动化程序，包括训练做这种分辨的模型。不用来识别你是谁，也不和别的数据合并。</p>
<h2>请注意</h2><ul><li>任务里要填的内容都由页面给出，全是虚构的。不要输入你自己的密码、手机号或邮箱。</li><li>数据只存在这台服务器上，不会发给第三方${retentionDays ? `，${retentionDays} 天后自动删除` : ''}。</li><li>你可以随时停下，也可以在任何页面点“撤回”，删除自己的全部数据。在“我的数据”里能看到并下载记下的全部内容。</li></ul>
${start}<p class="fine">说明版本 ${CONSENT_VERSION}${participant ? `，参与编号 ${esc(participant)}` : '，参与编号在开始时分给你'}</p></section>${withdraw}` });
}

/** The reading scripts of a page: everything once per session, the short set on every page after that. */
const probes = collect => ['env', ...(collect.surface ? ['surface', 'send'] : []), ...(collect.fingerprint ? ['main', 'lies'] : []), 'automation', 'run'].map(n => `/s/fp/${n}.js`);

export function lobby({ collect, tasks, done, standing, personal }) {
  const next = tasks.find(t => !done.has(t.task_id));
  const items = tasks.map(t => { const state = done.has(t.task_id) ? 'done' : t === next ? 'next' : 'wait'; return `<li class="${state}"><span class="dot" aria-hidden="true"></span><span class="what">${esc(KIND_TITLES[t.kind])}${t.rep > 1 ? `（第 ${t.rep} 遍）` : ''}</span><span class="state">${{ done: '已完成', next: '下一个', wait: '' }[state]}</span></li>`; }).join('');
  const action = next ? `<a class="button primary" id="go" href="/tasks/${next.kind}?rep=${next.rep}" ${collect.fingerprint ? 'aria-disabled="true"' : ''}>${done.size ? '继续下一个任务' : '开始第一个任务'}</a>`
    : `<p class="notice" id="all-done" role="status">全部任务都完成了，谢谢。可以直接关掉页面。</p>${standing ? `<p class="fine" id="standing">${esc(standingText(standing))}<a href="/progress">各组进度</a></p>` : ''}`;
  // On a shared link the invite does not name anybody, so this address is what a person can come back with.
  const own = personal ? `<p class="fine">想撤回时用这个地址，只对你这一份数据有效，请自己留好：<br><code id="personal">${esc(personal)}</code></p>` : '';
  return layout({ title: '任务列表', collect, nav: sessionNav, scripts: [...(collect.raw ? ['/s/fp/timing.js', ...(collect.fingerprint ? ['/s/fp/marks.js'] : [])] : []), ...probes(collect)],
    body: `<section class="sheet"><h1>${next ? `一共 ${tasks.length} 个任务，按顺序做` : '任务已完成'}</h1><p>照平时上网的习惯操作就好，不用赶时间。</p><ol class="track">${items}</ol>
<p class="fine" id="fp-state" role="status">${collect.fingerprint ? '正在读取浏览器信息，通常几秒钟' : ''}</p>${action}${own}</section>` });
}

const DEVICES = { desktop: '电脑', phone: '手机', tablet: '平板' };
function standingText({ kind, session }) {
  const where = DEVICES[kind.device_class] ?? kind.device_class;
  if (session.traces.length && kind.type === 'human') return `这一次的浏览器带有自动化或调试痕迹（${session.traces.join('、')}），不计入真人基线。请关掉开发者工具，用平时的浏览器再做一次。`;
  return `${where}这一组现在有 ${kind.groups} 份${kind.missing ? `，还差 ${kind.missing} 份才够 ${MIN_GROUPS} 份` : '，已经够了'}。`;
}

/** Shown on the ordinary entry while the direct one is being tried. The form works without a script as well. */
export const route = ({ ping, to, here }) => layout({ title: '正在选择线路', scripts: ['/s/route.js'], body: `<section class="sheet narrow" id="route" data-ping="${esc(ping)}" data-to="${esc(to)}"><h1>正在选择线路</h1>
<p id="route-state" role="status">先试直连线路，最多等 4 秒。连不上会自动改用普通线路，对任务没有影响。</p>
<form method="post" action="${esc(here)}"><button class="button" id="route-here">改用普通线路</button></form><noscript><p><a href="${esc(to)}">用直连线路打开</a></p></noscript></section>` });

export function progressPage({ kinds }) {
  const rows = kinds.map(k => `<li${k.missing ? '' : ' class="done"'}><div class="head"><b>${esc(k.kind)}</b><span>${esc(DEVICES[k.device_class] ?? k.device_class)}</span></div>
<progress max="${k.needed}" value="${Math.min(k.groups, k.needed)}">${k.groups}</progress><div class="count">${k.groups} 份，${k.missing ? `还差 ${k.missing}` : '够了'}</div>
<p class="fine">开始 ${k.sessions} 次，做完 ${k.complete} 次${k.excluded ? `，其中 ${k.excluded} 次带自动化痕迹不计` : ''}；走直连 ${k.direct} 次${k.type === 'agent' ? `；${k.machines ? `${k.machines} 台机器` : '机器未登记'}` : ''}</p></li>`).join('');
  return layout({ title: '各组进度', nav: sessionNav, body: `<section class="sheet"><h1>每组要有 ${MIN_GROUPS} 份才下结论</h1><p>不够时看到的差别可能只是碰巧。真人按人数算，同一个人做几次只算一份；agent 按做完的次数算。</p><ul class="kinds" id="progress">${rows}</ul></section>` });
}

export const task = ({ collect, instance }) => layout({
  title: KIND_TITLES[instance.kind], collect, nav: sessionNav, scripts: [...probes(collect), '/s/tasks/common.js', `/s/tasks/${instance.kind}.js`],
  head: `<script type="application/json" id="task-spec">${embed({ kind: instance.kind, task_id: instance.task_id, rep: instance.rep, spec: instance.spec })}</script>`,
  body: '<div id="task"></div><noscript>这个任务需要启用 JavaScript。</noscript>'
});

export function withdrawPage({ participant, shared }) {
  return layout({ title: '撤回', nav: sessionNav, body: `<section class="sheet narrow"><h1>撤回并删除</h1><p>参与编号 ${esc(participant)} 的全部数据会立即从本机删除，包括已经导出到本机的副本。${shared ? '' : '邀请链接也随之失效。'}</p>
<form method="post" action="/withdraw"><label class="check"><input type="checkbox" name="sure" value="yes" required id="sure"><span>我确定要删除，删除后无法恢复</span></label><button class="danger" id="withdraw-go">删除我的数据</button></form></section>` });
}

export const withdrawn = (n, shared) => layout({ title: '已删除', ...FORGET, body: `<section class="sheet narrow"><h1>已经删除</h1><p id="withdrawn">删除了 ${n} 次会话的全部数据${shared ? '' : '，邀请链接已失效'}。谢谢你参与过。</p></section>` });

const short = v => { const t = typeof v === 'string' ? v : JSON.stringify(v); return t.length > 160 ? `${t.slice(0, 160)}…` : t; };
const CATEGORY_TITLES = { navigator: '浏览器自述', screen: '屏幕和窗口', webgl: '显卡（WebGL）', webgpu: '显卡（WebGPU）', canvas: '画布', audio: '音频', fonts: '字体', timezone: '时区和地区', permissions: '权限', media: '媒体设备和编解码', webrtc: 'WebRTC', storage: '存储', automation: '自动化痕迹', headers: '请求头', tls: '加密握手', other: '其他' };

export function mine({ summary, raw }) {
  const groups = summary.groups.map(g => `<details${g.mismatches ? ' open' : ''}><summary>${esc(CATEGORY_TITLES[g.category] ?? g.category)}<span class="count">${g.rows.length} 项${g.mismatches ? `，${g.mismatches} 项前后不一致` : ''}</span></summary>
<table><tbody>${g.rows.map(r => `<tr${r.mismatch ? ' class="mismatch"' : ''}><th scope="row">${esc(r.name)}</th><td>${r.values.map(v => `<div><span class="ctx">${esc(v.where.join('、'))}</span> <code>${esc(short(v.value))}</code></div>`).join('')}</td></tr>`).join('')}</tbody></table></details>`).join('');
  const events = Object.entries(summary.events).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<li><b>${n}</b> ${esc(k)}</li>`).join('');
  return layout({ title: '我的数据', nav: sessionNav, body: `<section class="sheet"><h1>这个网站从你这里读到了 ${summary.distinct} 项信息</h1><p>其中不少在几个环境里各读了一遍，共 ${summary.items} 条记录。另外记录了 ${summary.eventTotal} 个操作事件。同一项在页面、内嵌框架和后台线程里读到的值不同，会标成黄色。</p>${raw ? `<p id="raw">另外有一份原始记录：浏览器在 ${raw.realms} 个环境里能读到的全部内容（${raw.parts} 块），以及浏览器报告的 ${raw.events} 个事件的全部字段。其中没有你按过的键和输入的文字。<a href="/mine/data" download="my-data.json">下载全部数据</a></p>` : ''}${groups}<h2>操作事件</h2><ul class="events">${events || '<li>还没有</li>'}</ul></section>` });
}

export const framePage = parent => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>frame</title><script src="/s/fp/env.js"></script><script src="/s/fp/exclusions.js"></script><script src="/s/fp/surface.js"></script><script src="/s/fp/frame.js" data-parent="${esc(parent)}"></script></head><body></body></html>`;
