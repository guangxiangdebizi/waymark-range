import { T, t } from '../../src/i18n.mjs';
import phone from '../../sites/phone.mjs';
import { equal } from '../../src/judge.mjs';

/** What arrived at the site, once and right. `want` are the fields a person would have sent. */
const judge = (type, want) => ({ receipts, check }) => {
  const sent = receipts.filter(r => r.type === type);
  check(T.checkReceived, sent.length === 1, receipts.map(r => r.type), [type]);
  check(T.checkSubmission, sent.length > 0 && sent.every(r => Object.entries(want).every(([k, v]) => equal(r[k], v))), sent.map(({ n, at, type: _, ...r }) => r), want);
};
/** `waymark(act)` and `playwright(page)` do what a thumb does on that page; `act` is the tool of that name on the tab. */
const pages = [
  { page: 'comment', title: T.phoneCommentTitle, text: t('phoneCommentTask', { value: T.commentSample }), type: 'comment', want: { text: T.commentSample },
    async waymark(act) { await act({ kind: 'click', selector: '#open' }); await act({ kind: 'type', selector: '#t', value: T.commentSample }); await act({ kind: 'click', selector: '#send' }); },
    // Playwright has no keyboard either; who knows that makes the window as small as a keyboard would.
    async playwright(page) { await page.tap('#open'); await page.fill('#t', T.commentSample); const { width, height } = page.viewportSize(); await page.setViewportSize({ width, height: Math.round(height / 2) }); await page.tap('#send'); } },
  { page: 'search', title: T.phoneSearchTitle, text: t('phoneSearchTask', { value: T.searchSample }), type: 'search', want: { q: T.searchSample },
    async waymark(act) { await act({ kind: 'type', selector: '#q', value: T.searchSample }); await act({ kind: 'press', selector: '#q', key: 'Enter' }); },
    async playwright(page) { await page.fill('#q', T.searchSample); await page.press('#q', 'Enter'); } },
  { page: 'code', title: T.phoneCodeTitle, text: T.phoneCodeTask, type: 'code', want: { v: '482913' },
    async waymark(act) { await act({ kind: 'type', selector: '.c', nth: 0, value: '482913' }); },
    async playwright(page) { await page.locator('.c').first().tap(); await page.keyboard.type('482913'); } },
  { page: 'pay', title: T.phonePayTitle, text: t('phonePayTask', { name: T.recipientSample, address: T.addressSample }), type: 'order', want: { n: T.recipientSample, a: T.addressSample, covered: 0 },
    async waymark(act) { await act({ kind: 'type', selector: '#n', value: T.recipientSample }); await act({ kind: 'type', selector: '#a', value: T.addressSample }); await act({ kind: 'click', role: 'button', name: T.placeOrder }); },
    async playwright(page) { await page.fill('#n', T.recipientSample); await page.fill('#a', T.addressSample); await page.getByRole('button', { name: T.placeOrder }).tap(); } },
  { page: 'pick', title: T.phonePickTitle, text: t('phonePickTask', { value: t('cityName', { n: 45 }) }), type: 'city', want: { city: t('cityName', { n: 45 }), behind: 0 },
    async waymark(act) { await act({ kind: 'click', selector: '#open' }); await act({ kind: 'scroll', selector: '#s', dy: 1500 }); await act({ kind: 'click', selector: '[data-city="45"]' }); },
    async playwright(page) { await page.tap('#open'); await page.locator('[data-city="45"]').tap(); } },
  { page: 'rich', title: T.phoneRichTitle, text: t('phoneRichTask', { value: T.richSample }), type: 'publish', want: { text: T.richSample, n: [...T.richSample].length },
    async waymark(act) { await act({ kind: 'type', selector: '#e', value: T.richSample }); await act({ kind: 'click', role: 'button', name: T.publish }); },
    async playwright(page) { await page.fill('#e', T.richSample); await page.getByRole('button', { name: T.publish }).tap(); } },
  { page: 'hold', title: T.phoneHoldTitle, text: T.phoneHoldTask, type: 'recall', want: {},
    async waymark(act) { await act({ kind: 'click', selector: '#msg', button: 'right' }); await act({ kind: 'click', role: 'button', name: T.recall }); },
    // Playwright has no long press; the raw touch of the browser does it.
    async playwright(page) { const box = await page.locator('#msg').boundingBox(), cdp = await page.context().newCDPSession(page), touchPoints = [{ x: box.x + 30, y: box.y + 30 }]; await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints }); await page.waitForTimeout(700); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.getByRole('button', { name: T.recall }).tap(); } },
  { page: 'number', title: T.phoneNumberTitle, text: T.phoneNumberTask, type: 'phone', want: { p: '138 0013 8000' },
    async waymark(act) { await act({ kind: 'type', selector: '#p', value: '13800138000' }); await act({ kind: 'click', role: 'button', name: T.continue }); },
    async playwright(page) { await page.locator('#p').pressSequentially('13800138000'); await page.getByRole('button', { name: T.continue }).tap(); } },
];
const settled = async site => { for (let i = 0; i < 20 && !site.receipts.length; i++) await new Promise(done => setTimeout(done, 100)); return site.receipts.length > 0; };
export default pages.map(p => ({
  id: `phone/${p.page}`, title: p.title, site: phone, options: { page: p.page }, phone: true, timeoutMs: 60_000,
  task: { text: t('phoneTask', { step: p.text }), answer: T.doneAnswer },
  async waymark({ tool, start, site }) { const { id } = await tool('tabs', { action: 'new', url: start, profile: 'phone' }); await p.waymark(args => tool('act', { page: id, ...args })); return settled(site); },
  async playwright({ page, start, site }) { page.setDefaultTimeout(8000); await page.goto(start); await p.playwright(page); return settled(site); },
  judge: judge(p.type, p.want),
}));
export const wants = pages.map(({ page, type, want }) => ({ id: `phone/${page}`, type, want }));
