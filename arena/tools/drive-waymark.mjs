// Does the desktop tasks of one session through a running Waymark, by its MCP tools, without a language model.
// The steps are fixed, so runs with different Waymark settings differ only in how Waymark carries them out.
//
//   node tools/drive-waymark.mjs --url <invite link> [--mcp http://127.0.0.1:9590/mcp] [--profile name]
//
// Waymark must trust the site's certificate. The paces between steps are Waymark's own.
import { controls } from './task-controls.mjs';
import { parseArgs } from 'node:util';

const { values: o } = parseArgs({ options: { url: { type: 'string' }, mcp: { type: 'string', default: 'http://127.0.0.1:9590/mcp' }, profile: { type: 'string' } } });
if (!o.url) { console.error('--url is required'); process.exit(1); }
const origin = new URL(o.url).origin;

// ---- a small MCP client (Streamable HTTP) ----
let id = 0, session = null;
async function rpc(method, params, notify = false) {
  const res = await fetch(o.mcp, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(session ? { 'mcp-session-id': session } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', method, params, ...(notify ? {} : { id: ++id }) }) });
  session = res.headers.get('mcp-session-id') ?? session;
  if (notify) return null;
  const text = await res.text(), last = text.trimStart().startsWith('{') ? text : text.split('\n').filter(l => l.startsWith('data:')).at(-1)?.slice(5);
  const reply = JSON.parse(last ?? '{}');
  if (reply.error) throw new Error(`${method}: ${reply.error.message}`);
  return reply.result;
}
async function tool(name, args) {
  const r = await rpc('tools/call', { name, arguments: args }), text = r.content.map(c => c.text ?? '').join('\n'), json = /\{[\s\S]*\}/.exec(text)?.[0];
  let value; try { value = JSON.parse(json); } catch { value = { text }; }
  if (r.isError || value.ok === false) throw new Error(`Waymark tool failed: ${name}${args.kind ? ' ' + args.kind : ''}`);
  return value;
}
await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'arena-driver', version: '0.5.0' } });
await rpc('notifications/initialized', {}, true);

const page = (await tool('tabs', { action: 'new', url: o.url, ...(o.profile ? { profile: o.profile } : {}) })).id;
const act = (kind, selector, more = {}) => tool('act', { page, kind, selector, ...more }), wait = selector => tool('wait', { page, selector, timeout: 30000 });
async function evaluate(expression) {
  const r = await tool('evaluate', { page, expression });
  return r.result ?? r.value;
}

const solve = {
  async form(want) {
    await act('type', '#username', { value: want.username }); await act('press', '#username', { key: 'Tab' }); await wait('#passphrase');
    await act('type', '#passphrase', { value: want.passphrase }); await act('press', '#passphrase', { key: 'Tab' }); await wait('#city');
    await act('select', '#city', { value: want.city }); await wait('#plan');
    await act('click', want.planId); await wait('#nickname');
    await act('type', '#nickname', { value: want.nickname }); await act('press', '#nickname', { key: 'Tab' }); await wait('#note');
    await act('type', '#note', { value: want.note }); await act('press', '#note', { key: 'Tab' }); await wait('#agree');
    await act('click', '#agree'); await act('click', '#submit');
  },
  async search(want) {
    await act('type', '#query', { value: want.query }); await act('click', '#search-go');
    for (let n = 0; n < 3; n++) {
      await wait('.hit');
      if (await evaluate(`Boolean(document.querySelector(${JSON.stringify(want.hit)}))`)) { await act('click', want.hit); break; }
      const first = await evaluate("document.querySelector('.hit').id");
      await act('click', '#next-page'); await wait(`.hits li:first-child .hit:not(#${first})`);
    }
    await wait('#choose'); await act('click', '#choose');
  },
  async read(answers) {
    for (let n = 0; n < 4; n++) await tool('act', { page, kind: 'scroll', dy: 400 });
    await act('click', '#to-quiz'); await wait('#quiz');
    for (const id of answers) await act('click', id);
    await act('click', '#submit');
  },
  async shop(want) {
    await act('click', want.product); await wait('#product');
    await act('click', want.color); await act('click', want.size); await act('click', '#more'); await act('click', '#more'); await act('click', '#add'); await wait('#checkout');
    await act('click', want.address); await act('click', '#order');
  },
  async slider() {
    // How far to go is on the page as a picture only; the driver reads the slot's place from its style.
    for (let n = 1; n <= 3; n++) {
      await wait(`#track[data-round="${n}"]`);
      const r = await tool('evaluate', { page, expression: '(() => { const a = document.querySelector(".slot").getBoundingClientRect(), b = document.querySelector("#knob").getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, dx: a.left - b.left }; })()' }), { x, y, dx } = r.result ?? r.value;
      await tool('act', { page, kind: 'drag', from: { x, y }, dx, dy: 0 });
    }
  },
  async drag(cards) {
    const point = selector => evaluate(`(() => { const r = document.querySelector("${selector}").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    for (const { card, bin } of cards) {
      await tool('act', { page, kind: 'drag', from: await point(card), to: await point(bin) });
    }
    await act('click', '#submit');
  }
};

await act('click', '#agree'); await act('click', '#consent-go'); await wait('html[data-arena-ready]');
for (;;) {
  if (await evaluate("Boolean(document.getElementById('all-done'))")) break;
  await act('click', '#go'); await wait('#task .sheet');
  const { kind, spec, lang } = await evaluate(`(() => ({ ...JSON.parse(document.getElementById('task-spec').textContent), lang: document.documentElement.lang.split('-')[0] }))()`), started = Date.now();
  if (!solve[kind]) throw new Error(`no steps for "${kind}"; make the invite with --device desktop`);
  await solve[kind](controls(kind, spec, lang)); await wait('#outcome');
  console.log(`${kind}: ${await evaluate("document.getElementById('outcome').dataset.ok") === 'true' ? 'right' : 'wrong'}, ${Math.round((Date.now() - started) / 100) / 10} s`);
  await act('click', '#next'); await wait('html[data-arena-ready]');
}
await tool('tabs', { action: 'close', page }).catch(() => {});
console.log(`done; see "arena list" on ${origin}`);
