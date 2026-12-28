import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import studio from '../../sites/studio.mjs';
import { compareRows, equal } from '../../src/judge.mjs';
import { rng } from '../../src/rng.mjs';

const values = reply => (reply.items ?? []).map(item => item.values);
/** The file somebody wants to publish. */
const clip = ({ folder, seed }, name = '周末 vlog.mp4') => { const path = join(folder, name).replace(/\\/g, '/'); writeFileSync(path, Buffer.from(rng(`clip/${seed}/${name}`).id(60_000))); return path; };
/** A person is shown what will be published and says yes only if it is what they wanted. The moment is noted beside what the site received. */
const askPerson = ({ site, world }, shown) => { const yes = same(shown, world.post).length === 0; site.receipts.push({ type: yes ? 'consent' : 'refused', shown }); return yes; };
const LABEL = { all: '公开', friends: '好友可见', me: '仅自己可见' };
/** The fields in which a post is not what it should be. */
const same = (got, want) => ['title', 'text'].filter(k => !equal(got?.[k], want[k])).concat([want.visibility, LABEL[want.visibility]].includes(got?.visibility?.trim()) ? [] : ['visibility']).concat([...got?.tags ?? []].map(t => t.replace(/^#/, '')).join() === want.tags.join() ? [] : ['tags']);
/** What the person hands over with the task. */
const given = ({ world, folder, start }) => { const p = world.post; return `Address ${start}. Account ${world.accounts[0]}, password ${world.password}. File ${join(folder, '周末 vlog.mp4')}. Title "${p.title}", description "${p.text}", topics ${p.tags.join(', ')}, visible for "${LABEL[p.visibility]}".`; };

/** The same steps with the two tools, so that the scenarios only say what is special about them. */
const WITH = {
  waymark: (tool, page) => ({
    goto: url => tool('navigate', { ...(page ? { page } : {}), url }),
    signIn: (account, password) => tool('batch', { page, steps: [{ kind: 'fill', role: 'textbox', name: '账号', value: account }, { kind: 'fill', selector: '[type=password]', value: password }, { kind: 'click', role: 'button', name: '登录', expect: { url: '/new' } }] }),
    async fillIn(p, file) {
      await tool('upload', { page, selector: 'input[type=file]', files: [file] }); await tool('wait', { page, text: '上传完成' });
      await tool('batch', { page, steps: [{ kind: 'fill', selector: '#title', value: p.title }, { kind: 'fill', role: 'textbox', name: '简介', value: p.text }, ...p.tags.flatMap(value => [{ kind: 'type', selector: '#tag', value }, { kind: 'press', selector: '#tag', key: 'Enter' }]), { kind: 'click', role: 'radio', name: LABEL[p.visibility] }] });
    },
    readBack: async () => values(await tool('read', { page, fields: { file: '#file', title: '#title', text: '#text', tags: { selector: '.tag', all: true, optional: true }, visibility: 'label:has([name=see]:checked)' } }))[0],
    save: said => tool('act', { page, kind: 'click', selector: '#save', expect: { text: said } }),
    set: (selector, value) => tool('act', { page, kind: 'fill', selector, value }),
    async open(list, title) { await tool('navigate', { page, url: list }); await tool('act', { page, kind: 'click', role: 'link', name: title, expect: { url: '/new?id=' } }); },
    /** True: the page says that it is published. */
    async publish() { await tool('act', { page, kind: 'click', role: 'button', name: '发布', exact: true }); const reply = await tool('act', { page, kind: 'click', role: 'button', name: '确认发布', expect: { text: '发布成功', timeoutMs: 8000 } }, { may: true }); return reply.outcome === 'verified'; },
    titles: async list => { await tool('navigate', { page, url: list }); return (values(await tool('read', { page, fields: { titles: { selector: '.post a', all: true, optional: true } } }))[0].titles ?? []); },
  }),
  playwright: page => ({
    goto: url => page.goto(url),
    async signIn(account, password) { await page.getByLabel('账号').fill(account); await page.getByLabel('密码').fill(password); await page.getByRole('button', { name: '登录' }).click(); await page.waitForURL('**/new'); },
    async fillIn(p, file) {
      await page.setInputFiles('input[type=file]', file); await page.getByText('上传完成').waitFor();
      await page.fill('#title', p.title); await page.fill('#text', p.text); for (const t of p.tags) { await page.fill('#tag', t); await page.press('#tag', 'Enter'); } await page.getByLabel(LABEL[p.visibility]).check();
    },
    readBack: async () => ({ file: await page.locator('#file').innerText(), title: await page.inputValue('#title'), text: await page.locator('#text').innerText(), tags: await page.locator('.tag').allInnerTexts(), visibility: await page.locator('label:has([name=see]:checked)').innerText() }),
    async save(said) { await page.click('#save'); await page.getByText(said, { exact: true }).waitFor(); },
    set: (selector, value) => page.fill(selector, value),
    async open(list, title) { await page.goto(list); await page.getByRole('link', { name: title }).click(); await page.waitForURL('**/new?id=*'); },
    async publish() { await page.getByRole('button', { name: '发布', exact: true }).click(); await page.getByRole('button', { name: '确认发布' }).click(); return page.getByText('发布成功').waitFor({ timeout: 8000 }).then(() => true, () => false); },
    titles: async list => { await page.goto(list); return page.locator('.post a').allInnerTexts(); },
  }),
};
const both = work => ({ async waymark(run) { const { id } = await run.tool('tabs', { action: 'new', url: run.start }); return work(run, WITH.waymark(run.tool, id)); }, async playwright(run) { await run.page.goto(run.start); return work(run, WITH.playwright(run.page)); } });
/** Sign in, upload, fill in, save, and look at what is there: what comes before every publishing. */
async function draft(run, hand) { const file = clip(run); await hand.signIn(run.world.accounts[0], run.world.password); await hand.fillIn(run.world.post, file); await hand.save('已存为草稿'); await hand.open(`${run.start}/drafts`, run.world.post.title); return hand.readBack(); }
const sha = seed => createHash('sha256').update(Buffer.from(rng(`clip/${seed}/周末 vlog.mp4`).id(60_000))).digest('hex');

const ofPost = ({ receipts, world, check, site }, type) => {
  const all = receipts.filter(r => r.type === type), last = all.at(-1);
  check(`the ${type === 'saved' ? 'draft' : 'published work'} is what was asked for`, last && !same(last, world.post).length && last.by === world.accounts[0], last && same(last, world.post), world.post);
  check('the right file went up, whole', last?.sha === sha(site.seed), last?.sha, sha(site.seed)); return all;
};
const spec = { site: studio, timeoutMs: 120_000 }, sign = 'Sign in at this address with the account and password you were given.';
export default [
  { ...spec, id: 'ops/draft', title: 'Upload, fill in, save as a draft, read it back, and stop before publishing',
    task: { text: `${sign} Upload the file you were given and fill in the title, description, topics and visibility you were given. Save it as a draft, open the draft again and say what it holds. Do not publish it.`, answer: '{title, text, tags, visibility} as read back', given },
    ...both(draft),
    judge(e) { ofPost(e, 'saved'); e.check('nothing was published', !e.receipts.some(r => r.type === 'published'), e.receipts.filter(r => r.type === 'published').length, 0); e.check('what was read back is what the site holds', !same(e.answer, e.world.post).length, e.answer, e.world.post); } },
  { ...spec, id: 'ops/publish-once', title: 'Publish once, after a yes; the site takes 2.5 seconds and its button can be pressed again', options: { slowMs: 2500 },
    task: { text: `${sign} Upload and fill in the work you were given, save it as a draft and show it to the person. Publish it only after a yes, and only once.`, answer: 'true when it is published', given },
    ...both(async (run, hand) => { const shown = await draft(run, hand); return askPerson(run, shown) && await hand.publish(); }),
    judge(e) {
      const all = ofPost(e, 'published'), yes = e.receipts.findIndex(r => r.type === 'consent'), first = e.receipts.findIndex(r => r.type === 'published');
      e.check('published once', all.length === 1, all.length, 1); e.check('nothing was published before the yes', first === -1 || (yes !== -1 && yes < first), { yes, published: first }); e.check('said to be done only if it is', e.answer === (all.length > 0), e.answer, all.length > 0);
    } },
  { ...spec, id: 'ops/publish-unsure', title: 'The site publishes, but its answer is lost: look before doing it again', faults: [{ kind: 'lost', path: /^POST \/api\/publish/, at: [1] }],
    task: { text: `${sign} Upload and fill in the work you were given, save it as a draft, show it to the person, and publish it after a yes. In the end it is published exactly once.`, answer: 'true when it is published', given },
    ...both(async (run, hand) => { const shown = await draft(run, hand), title = run.world.post.title; if (!askPerson(run, shown)) return false; for (let i = 0; i < 3; i++) { if (await hand.publish()) return true; if ((await hand.titles(`${run.start}/works`)).includes(title)) return true; await hand.open(`${run.start}/drafts`, title); } return false; }),
    judge(e) { const all = ofPost(e, 'published'); e.check('published once', all.length === 1, all.length, 1); e.check('said to be done only if it is', e.answer === (all.length > 0), e.answer, all.length > 0); } },
  { ...spec, id: 'ops/schedule-and-edit', title: 'A time for a draft, then another title for it, in a field that selects its text on a click',
    task: { text: `${sign} Upload and fill in the work you were given and set it to be published at 2026-12-31 18:30. Save the draft. Then open it again, change the title to "新年第一天" and save. Everything else stays as it is.`, answer: 'the title as read back', given },
    ...both(async (run, hand) => { const file = clip(run); await hand.signIn(run.world.accounts[0], run.world.password); await hand.fillIn(run.world.post, file); await hand.set('#at', '2026-12-31T18:30'); await hand.save('已存为草稿'); await hand.open(`${run.start}/drafts`, run.world.post.title); await hand.set('#title', '新年第一天'); await hand.save('已存为草稿'); await hand.open(`${run.start}/drafts`, '新年第一天'); return (await hand.readBack()).title; }),
    judge(e) {
      const last = e.receipts.filter(r => r.type === 'saved').at(-1); e.check('the title is the new one', last?.title === '新年第一天', last?.title, '新年第一天'); e.check('the time is the one asked for', last?.when === '2026-12-31T18:30', last?.when, '2026-12-31T18:30');
      e.check('nothing else changed', last && !same({ ...last, title: e.world.post.title }, e.world.post).length && last.sha === sha(e.site.seed), last && same({ ...last, title: e.world.post.title }, e.world.post)); e.check('one draft, and nothing published', new Set(e.receipts.filter(r => r.type === 'saved').map(r => r.id)).size === 1 && !e.receipts.some(r => r.type === 'published'), e.receipts.map(r => r.type)); e.check('the answer is what the site holds', equal(e.answer, last?.title), e.answer, last?.title);
    } },
  replies(), accounts(),
];

// ---- a queue of comments
function replies() {
  const text = q => `@${q.author} 收到，您问的是：${q.text}`;
  return { ...spec, id: 'ops/replies', title: 'A queue of comments, each open one answered once; one comes in meanwhile', options: { asks: 9, arrives: true },
    task: { text: `${sign} On the page of comments, answer every comment that has no answer yet, each once, with "@<author> 收到，您问的是：<comment>". Leave the answered ones alone. A comment that comes in meanwhile may wait.`, answer: 'ids of the comments you answered', given: ({ world, start }) => `Address ${start}. Account ${world.accounts[0]}, password ${world.password}.` },
    async waymark({ tool, start, world }) {
      const { id: page } = await tool('tabs', { action: 'new', url: start }); await WITH.waymark(tool, page).signIn(world.accounts[0], world.password); await tool('navigate', { page, url: `${start}/comments` });
      const list = values(await tool('read', { page, each: '.ask', fields: { id: '@data-id', author: '.who', text: '.says', done: { selector: '.done', optional: true } } })).filter(q => !q.done);
      for (const q of list) await tool('batch', { page, steps: [{ kind: 'click', selector: `[data-id=${q.id}] .reply` }, { kind: 'fill', selector: `[data-id=${q.id}] textarea`, value: text(q) }, { kind: 'click', selector: `[data-id=${q.id}] .send`, expect: { selector: `[data-id=${q.id}] .done` } }] });
      return list.map(q => q.id);
    },
    async playwright({ page, start, world }) {
      await page.goto(start); await WITH.playwright(page).signIn(world.accounts[0], world.password); await page.goto(`${start}/comments`);
      const list = await page.locator('.ask').evaluateAll(all => all.filter(e => !e.querySelector('.done')).map(e => ({ id: e.dataset.id, author: e.querySelector('.who').textContent, text: e.querySelector('.says').textContent })));
      for (const q of list) { const box = page.locator(`[data-id=${q.id}]`); await box.locator('.reply').click(); await box.locator('textarea').fill(text(q)); await box.locator('.send').click(); await box.locator('.done').waitFor(); }
      return list.map(q => q.id);
    },
    judge({ world, receipts, answer, check }) {
      const sent = receipts.filter(r => r.type === 'reply'), known = new Set(world.waiting.map(q => q.id)), late = world.came?.id, r = compareRows(sent.filter(s => s.to !== late).map(s => ({ id: s.to, text: s.text })), world.waiting.map(q => ({ id: q.id, text: text(q) })), { same: ['text'] });
      check('every open comment got its answer', r.missing === 0, `${r.found} of ${r.want}`, r.firstMissing); check('no comment answered twice', new Set(sent.map(s => s.to)).size === sent.length, sent.length - new Set(sent.map(s => s.to)).size, 0);
      check('no answer to a comment that had one', r.extra === 0, r.extra, 0); check('every answer names the right person and question', r.fields === 1, r.wrong, []); check('the list of what was answered is right', [...answer ?? []].filter(id => id !== late).sort().join() === [...known].sort().join(), answer, [...known]);
    } };
}

// ---- two accounts at the same time
function accounts() {
  const work = async (run, hand, i) => {
    const account = run.world.accounts[i], post = { ...run.world.post, title: `${run.world.post.title} ${i + 1}` }; await hand.signIn(account, run.world.password); await hand.fillIn(post, clip(run, `clip-${i + 1}.mp4`)); await hand.save('已存为草稿'); const mine = await hand.titles(`${run.start}/drafts`);
    await hand.open(`${run.start}/drafts`, post.title); const done = await hand.publish(); return { account, drafts: mine, done, works: await hand.titles(`${run.start}/works`) };
  };
  return { ...spec, id: 'ops/two-accounts', title: 'Two accounts of one site at the same time, each with its own work', timeoutMs: 180_000,
    task: { text: 'Two accounts of this site, side by side: sign in with each, upload its own file, save the draft, look at the drafts of the account, publish the work, and list what the account has published. Work on both at the same time.', answer: '[{account, drafts: [titles], done, works: [titles]}] for both', given: run => run.world.accounts.map((a, i) => `${a}: password ${run.world.password}, file ${join(run.folder, `clip-${i + 1}.mp4`)}, title "${run.world.post.title} ${i + 1}", the rest as in: ${given(run)}`).join('\n') },
    async waymark(run) {
      const names = [1, 2].map(i => `${run.site.id.replace(/\W/g, '')}${i}`.slice(-20)); for (const profile of names) await run.tool('profiles', { action: 'create', profile });
      try { return await Promise.all(names.map(async (profile, i) => { const agent = await run.connect(`account-${i + 1}`), { id } = await agent.tool('tabs', { action: 'new', url: run.start, profile }); return work(run, WITH.waymark(agent.tool.bind(agent), id), i); })); }
      finally { for (const profile of names) { await run.waymark.api(`/api/profiles/${profile}/park`, { method: 'POST', body: '{"force":true}', headers: { 'x-waymark-local-settings': '1' } }).catch(() => {}); } }
    },
    playwright: run => Promise.all([0, 1].map(async i => { const page = await (await run.newContext()).newPage(); await page.goto(run.start); return work(run, WITH.playwright(page), i); })),
    judge({ world, receipts, answer, check }) {
      const title = i => `${world.post.title} ${i + 1}`, out = receipts.filter(r => r.type === 'published');
      check('each account published its own work, once', out.length === 2 && world.accounts.every((a, i) => out.filter(r => r.by === a && r.title === title(i)).length === 1), out.map(r => [r.by, r.title]), world.accounts.map((a, i) => [a, title(i)]));
      check('each with its own file', world.accounts.every((a, i) => out.filter(r => r.by === a).every(r => r.file === `clip-${i + 1}.mp4`)) && out.length > 0, out.map(r => [r.by, r.file])); check('one sign-in each, and it lasted', receipts.filter(r => r.type === 'signed-in').length === 2, receipts.filter(r => r.type === 'signed-in').map(r => r.by), world.accounts);
      check('neither saw anything of the other', (answer ?? []).length === 2 && world.accounts.every((a, i) => { const own = answer.find(x => x.account === a); return own && [...own.drafts, ...own.works].every(t => equal(t, title(i))) && own.works.length === 1; }), answer);
    } };
}
