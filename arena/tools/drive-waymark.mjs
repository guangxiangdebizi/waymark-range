// Does the desktop tasks of one session through a running Waymark, by its MCP tools, without a language model.
// The steps are fixed, so runs with different Waymark settings differ only in how Waymark carries them out.
//
//   node tools/drive-waymark.mjs --url <invite link> [--mcp http://127.0.0.1:9590/mcp] [--profile name]
//
// Waymark must trust the site's certificate. The paces between steps are Waymark's own.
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
  if (r.isError || value.ok === false) throw new Error(`${name} ${JSON.stringify(args)}: ${text.slice(0, 400)}`);
  return value;
}
await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'arena-driver', version: '0.5.0' } });
await rpc('notifications/initialized', {}, true);

const page = (await tool('tabs', { action: 'new', url: o.url, ...(o.profile ? { profile: o.profile } : {}) })).id;
const act = (kind, selector, more = {}) => tool('act', { page, kind, selector, ...more }), wait = selector => tool('wait', { page, selector, timeout: 30000 }), read = async () => (await tool('read', { page, limit: 20000 })).text;
/** "label\nvalue" pairs as the page shows them. */
const brief = text => { const lines = text.split('\n').map(l => l.trim()).filter(Boolean); return key => lines[lines.lastIndexOf(key) + 1]; };
/** The page's own choices are labels around radio buttons: click the one with this text. */
const pick = (scope, text) => tool('act', { page, kind: 'click', find: { selector: `${scope} label`, text, exact: true } });

const solve = {
  async form() {
    const want = brief(await read());
    await act('type', '#username', { value: want('用户名') }); await act('press', '#username', { key: 'Tab' }); await wait('#passphrase');
    await act('type', '#passphrase', { value: want('口令') }); await act('press', '#passphrase', { key: 'Tab' }); await wait('#city');
    await act('select', '#city', { value: want('所在城市') }); await wait('#plan');
    await pick('#plan', want('套餐')); await wait('#nickname');
    await act('type', '#nickname', { value: want('昵称') }); await act('press', '#nickname', { key: 'Tab' }); await wait('#note');
    await act('type', '#note', { value: want('备注') }); await act('press', '#note', { key: 'Tab' }); await wait('#agree');
    await act('click', '#agree'); await act('click', '#submit');
  },
  async search() {
    const want = brief(await read());
    await act('type', '#query', { value: want('先搜索') }); await act('click', '#search-go');
    for (let n = 0; n < 3; n++) {
      await wait('.hit'); const lines = (await read()).split('\n').map(l => l.trim()).filter(Boolean), titles = lines.map((l, i) => [l, lines[i + 1]]).filter(([l]) => / [A-Z]{2}-\d/.test(l));
      const at = titles.findIndex(([t, tone]) => t.includes(want('要找的型号')) && tone === want('颜色'));
      if (at >= 0) { await act('click', `.hits li:nth-child(${at + 1}) .hit`); break; }
      await act('click', '#next-page');
    }
    await wait('#choose'); await act('click', '#choose');
  },
  async read() {
    const text = await read(), answers = [/每(.)秒亮一次/, /小艇每个(周.)来一次/, /用了很多年的(.{2})。/].map(re => re.exec(text)[1]);
    for (let n = 0; n < 4; n++) await tool('act', { page, kind: 'scroll', dy: 400 });
    await act('click', '#to-quiz'); await wait('#quiz');
    for (const [i, a] of answers.entries()) await pick(`#quiz fieldset:nth-of-type(${i + 1})`, a);
    await act('click', '#submit');
  },
  async shop() {
    const want = brief(await read());
    await tool('act', { page, kind: 'click', find: { selector: '.good', text: want('商品') } }); await wait('#product');
    await pick('#product', want('颜色')); await pick('#product', want('尺寸')); await act('click', '#more'); await act('click', '#more'); await act('click', '#add'); await wait('#checkout');
    await pick('#checkout', want('送到')); await act('click', '#order');
  },
  async slider() {
    // How far to go is on the page as a picture only; the driver reads the slot's place from its style.
    for (let n = 1; n <= 3; n++) {
      await tool('wait', { page, text: `第 ${n} 次`, timeout: 10000 });
      const r = await tool('evaluate', { page, expression: '(() => { const a = document.querySelector(".slot").getBoundingClientRect(), b = document.querySelector("#knob").getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, dx: a.left - b.left }; })()' }), { x, y, dx } = r.result ?? r.value;
      await tool('act', { page, kind: 'drag', from: { x, y }, dx, dy: 0 });
    }
  },
  async drag() {
    const home = { 水果: ['苹果', '香蕉', '葡萄'], 文具: ['铅笔', '尺子', '橡皮'], 乐器: ['钢琴', '竹笛', '吉他'], 家具: ['椅子', '书桌', '衣柜'] };
    const r = await tool('evaluate', { page, expression: '(() => ({ cards: [...document.querySelectorAll(".token")].map(c => c.textContent), bins: [...document.querySelectorAll(".bin")].map(b => { const r = b.getBoundingClientRect(); return [b.firstElementChild.textContent, r.left + r.width / 2, r.bottom - 16]; }) }))()' }), { cards, bins } = r.result ?? r.value;
    for (const [i, word] of cards.entries()) {
      const bin = bins.find(b => home[b[0]].includes(word)), at = await tool('evaluate', { page, expression: `(() => { const r = document.querySelector("#c${i + 1}").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()` });
      await tool('act', { page, kind: 'drag', from: at.result ?? at.value, to: { x: Math.round(bin[1]), y: Math.round(bin[2]) } });
    }
    await act('click', '#submit');
  }
};

await act('click', '#agree'); await act('click', '#consent-go'); await wait('html[data-arena-ready]');
for (;;) {
  if ((await read()).includes('任务已完成')) break;
  await act('click', '#go'); await wait('#task .sheet');
  const kind = new URL((await tool('read', { page, limit: 100 })).url).pathname.split('/')[2], started = Date.now();
  if (!solve[kind]) throw new Error(`no steps for "${kind}"; make the invite with --device desktop`);
  await solve[kind](); await wait('#outcome');
  console.log(`${kind}: ${/全部正确/.test(await read()) ? 'right' : 'wrong'}, ${Math.round((Date.now() - started) / 100) / 10} s`);
  await act('click', '#next'); await wait('html[data-arena-ready]');
}
await tool('tabs', { action: 'close', page }).catch(() => {});
console.log(`done; see "arena list" on ${origin}`);
