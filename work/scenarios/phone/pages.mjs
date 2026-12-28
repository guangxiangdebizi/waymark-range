import phone from '../../sites/phone.mjs';
import { equal } from '../../src/judge.mjs';

/** What arrived at the site, once and right. `want` are the fields a person would have sent. */
const judge = (type, want) => ({ receipts, check }) => {
  const sent = receipts.filter(r => r.type === type);
  check('it arrived once', sent.length === 1, receipts.map(r => r.type), [type]);
  check('what arrived is right', sent.length > 0 && sent.every(r => Object.entries(want).every(([k, v]) => equal(r[k], v))), sent.map(({ n, at, type: _, ...r }) => r), want);
};
/** `waymark(act)` and `playwright(page)` do what a thumb does on that page; `act` is the tool of that name on the tab. */
const pages = [
  { page: 'comment', title: 'A comment box whose send button is there only with the keyboard', text: 'Write the comment "拍得真好，想学" and send it.', type: 'comment', want: { text: '拍得真好，想学' },
    async waymark(act) { await act({ kind: 'click', selector: '#open' }); await act({ kind: 'type', selector: '#t', value: '拍得真好，想学' }); await act({ kind: 'click', selector: '#send' }); },
    // Playwright has no keyboard either; who knows that makes the window as small as a keyboard would.
    async playwright(page) { await page.tap('#open'); await page.fill('#t', '拍得真好，想学'); const { width, height } = page.viewportSize(); await page.setViewportSize({ width, height: Math.round(height / 2) }); await page.tap('#send'); } },
  { page: 'search', title: 'A search field without a button: only the search key of the keyboard', text: 'Search for "拍立得 相纸".', type: 'search', want: { q: '拍立得 相纸' },
    async waymark(act) { await act({ kind: 'type', selector: '#q', value: '拍立得 相纸' }); await act({ kind: 'press', selector: '#q', key: 'Enter' }); },
    async playwright(page) { await page.fill('#q', '拍立得 相纸'); await page.press('#q', 'Enter'); } },
  { page: 'code', title: 'A code in six boxes, where the focus moves on by itself', text: 'Enter the code 482913.', type: 'code', want: { v: '482913' },
    async waymark(act) { await act({ kind: 'type', selector: '.c', nth: 0, value: '482913' }); },
    async playwright(page) { await page.locator('.c').first().tap(); await page.keyboard.type('482913'); } },
  { page: 'pay', title: 'An order form whose button lies at the lower edge, under the keyboard', text: 'Order for 李雷, address 中山路 8 号.', type: 'order', want: { n: '李雷', a: '中山路 8 号', covered: 0 },
    async waymark(act) { await act({ kind: 'type', selector: '#n', value: '李雷' }); await act({ kind: 'type', selector: '#a', value: '中山路 8 号' }); await act({ kind: 'click', role: 'button', name: '提交订单' }); },
    async playwright(page) { await page.fill('#n', '李雷'); await page.fill('#a', '中山路 8 号'); await page.getByRole('button', { name: '提交订单' }).tap(); } },
  { page: 'pick', title: 'A choice far down in a list inside a half-height sheet', text: 'Choose the city "城市45".', type: 'city', want: { city: '城市45', behind: 0 },
    async waymark(act) { await act({ kind: 'click', selector: '#open' }); await act({ kind: 'scroll', selector: '#s', dy: 1500 }); await act({ kind: 'click', text: '城市45', exact: true }); },
    async playwright(page) { await page.tap('#open'); await page.getByText('城市45', { exact: true }).tap(); } },
  { page: 'rich', title: 'A rich text field with a counter the page keeps', text: 'Write "今天的光很好 👍 @小林" and publish it.', type: 'publish', want: { text: '今天的光很好 👍 @小林', n: 12 },
    async waymark(act) { await act({ kind: 'type', selector: '#e', value: '今天的光很好 👍 @小林' }); await act({ kind: 'click', role: 'button', name: '发布' }); },
    async playwright(page) { await page.fill('#e', '今天的光很好 👍 @小林'); await page.getByRole('button', { name: '发布' }).tap(); } },
  { page: 'hold', title: 'A menu that opens on a long press', text: 'Take the message back (long press, then 撤回).', type: 'recall', want: {},
    async waymark(act) { await act({ kind: 'click', selector: '#msg', button: 'right' }); await act({ kind: 'click', role: 'button', name: '撤回' }); },
    // Playwright has no long press; the raw touch of the browser does it.
    async playwright(page) { const box = await page.locator('#msg').boundingBox(), cdp = await page.context().newCDPSession(page), touchPoints = [{ x: box.x + 30, y: box.y + 30 }]; await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints }); await page.waitForTimeout(700); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.getByRole('button', { name: '撤回' }).tap(); } },
  { page: 'number', title: 'A phone number field that groups the digits while one types', text: 'Enter 13800138000 and go on.', type: 'phone', want: { p: '138 0013 8000' },
    async waymark(act) { await act({ kind: 'type', selector: '#p', value: '13800138000' }); await act({ kind: 'click', role: 'button', name: '下一步' }); },
    async playwright(page) { await page.locator('#p').pressSequentially('13800138000'); await page.getByRole('button', { name: '下一步' }).tap(); } },
];
const settled = async site => { for (let i = 0; i < 20 && !site.receipts.length; i++) await new Promise(done => setTimeout(done, 100)); return site.receipts.length > 0; };
export default pages.map(p => ({
  id: `phone/${p.page}`, title: p.title, site: phone, options: { page: p.page }, phone: true, timeoutMs: 60_000,
  task: { text: `On a phone: ${p.text}`, answer: 'true when it is done' },
  async waymark({ tool, start, site }) { const { id } = await tool('tabs', { action: 'new', url: start, profile: 'phone' }); await p.waymark(args => tool('act', { page: id, ...args })); return settled(site); },
  async playwright({ page, start, site }) { page.setDefaultTimeout(8000); await page.goto(start); await p.playwright(page); return settled(site); },
  judge: judge(p.type, p.want),
}));
export const wants = pages.map(({ page, type, want }) => ({ id: `phone/${page}`, type, want }));
