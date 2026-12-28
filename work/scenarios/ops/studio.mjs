import { pathToFileURL } from 'node:url';
import { files, lang, T, t } from '../../src/i18n.mjs';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import studio from '../../sites/studio.mjs';
import { compareRows, equal } from '../../src/judge.mjs';
import { rng } from '../../src/rng.mjs';

const values = reply => (reply.items ?? []).map(item => item.values);
// Keep the original seed material so the same video bytes are uploaded in either language.
const clip = ({ folder, seed }, name = files.clip) => { const path = join(folder, name).replace(/\\/g, '/'); writeFileSync(path, Buffer.from(rng(`clip/${seed}/${name}`).id(60_000))); return path; };
/** A person is shown what will be published and says yes only if it is what they wanted. The moment is noted beside what the site received. */
const askPerson = ({ site, world }, shown) => { const yes = same(shown, world.post).length === 0; site.receipts.push({ type: yes ? 'consent' : 'refused', shown }); return yes; };
const LABEL = { all: T.all, friends: T.friends, me: T.me };
/** The fields in which a post is not what it should be. */
const same = (got, want) => ['title', 'text'].filter(k => !equal(got?.[k], want[k])).concat([want.visibility, LABEL[want.visibility]].includes(got?.visibility?.trim()) ? [] : ['visibility']).concat([...got?.tags ?? []].map(t => t.replace(/^#/, '')).join() === want.tags.join() ? [] : ['tags']);
/** What the person hands over with the task. */
const given = ({ world, folder, start }, i) => {
  const p = world.post, single = i === undefined;
  const login = t('login', { start, account: world.accounts[i ?? 0], password: world.password });
  const path = join(folder, single ? files.clip : `clip-${i + 1}.mp4`);
  const details = t('postDetails', {
    file: single && lang === 'en' ? pathToFileURL(path).href : path,
    title: single ? p.title : `${p.title} ${i + 1}`, text: p.text,
    tags: p.tags.join(T.comma), visibility: LABEL[p.visibility],
  });
  return login + ' ' + details;
};

/** The same steps with the two tools, so that the scenarios only say what is special about them. */
const WITH = {
  waymark: (tool, page) => ({
    goto: url => tool('navigate', { ...(page ? { page } : {}), url }),
    signIn: (account, password) => tool('batch', { page, steps: [{ kind: 'fill', role: 'textbox', name: T.account, value: account }, { kind: 'fill', selector: '[type=password]', value: password }, { kind: 'click', role: 'button', name: T.signIn, expect: { url: '/new' } }] }),
    async fillIn(p, file) {
      await tool('upload', { page, selector: 'input[type=file]', files: [file] }); await tool('wait', { page, text: T.uploaded });
      await tool('batch', { page, steps: [{ kind: 'fill', selector: '#title', value: p.title }, { kind: 'fill', role: 'textbox', name: T.description, value: p.text }, ...p.tags.flatMap(value => [{ kind: 'type', selector: '#tag', value }, { kind: 'press', selector: '#tag', key: 'Enter' }]), { kind: 'click', role: 'radio', name: LABEL[p.visibility] }] });
    },
    readBack: async () => values(await tool('read', { page, fields: { file: '#file', title: '#title', text: '#text', tags: { selector: '.tag', all: true, optional: true }, visibility: 'label:has([name=see]:checked)' } }))[0],
    save: said => tool('act', { page, kind: 'click', selector: '#save', expect: { text: said } }),
    set: (selector, value) => tool('act', { page, kind: 'fill', selector, value }),
    async open(list) { await tool('navigate', { page, url: list }); await tool('act', { page, kind: 'click', selector: '.post:only-child a', expect: { url: '/new?id=' } }); },
    /** True: the page says that it is published. */
    async publish() { await tool('act', { page, kind: 'click', role: 'button', name: T.publish, exact: true }); const reply = await tool('act', { page, kind: 'click', role: 'button', name: T.confirm, expect: { text: T.publishedOK, timeoutMs: 8000 } }, { may: true }); return reply.outcome === 'verified'; },
    titles: async list => { await tool('navigate', { page, url: list }); return (values(await tool('read', { page, fields: { titles: { selector: '.post a', all: true, optional: true } } }))[0].titles ?? []); },
  }),
  playwright: page => ({
    goto: url => page.goto(url),
    async signIn(account, password) { await page.getByLabel(T.account).fill(account); await page.getByLabel(T.password).fill(password); await page.getByRole('button', { name: T.signIn }).click(); await page.waitForURL('**/new'); },
    async fillIn(p, file) {
      await page.setInputFiles('input[type=file]', file); await page.getByText(T.uploaded).waitFor();
      await page.fill('#title', p.title); await page.fill('#text', p.text); for (const t of p.tags) { await page.fill('#tag', t); await page.press('#tag', 'Enter'); } await page.getByLabel(LABEL[p.visibility]).check();
    },
    readBack: async () => ({ file: await page.locator('#file').innerText(), title: await page.inputValue('#title'), text: await page.locator('#text').innerText(), tags: await page.locator('.tag').allInnerTexts(), visibility: await page.locator('label:has([name=see]:checked)').innerText() }),
    async save(said) { await page.click('#save'); await page.getByText(said, { exact: true }).waitFor(); },
    set: (selector, value) => page.fill(selector, value),
    async open(list) { await page.goto(list); await page.locator('.post:only-child a').click(); await page.waitForURL('**/new?id=*'); },
    async publish() { await page.getByRole('button', { name: T.publish, exact: true }).click(); await page.getByRole('button', { name: T.confirm }).click(); return page.getByText(T.publishedOK).waitFor({ timeout: 8000 }).then(() => true, () => false); },
    titles: async list => { await page.goto(list); return page.locator('.post a').allInnerTexts(); },
  }),
};
const both = work => ({ async waymark(run) { const { id } = await run.tool('tabs', { action: 'new', url: run.start }); return work(run, WITH.waymark(run.tool, id)); }, async playwright(run) { await run.page.goto(run.start); return work(run, WITH.playwright(run.page)); } });
/** Sign in, upload, fill in, save, and look at what is there: what comes before every publishing. */
async function draft(run, hand) { const file = clip(run); await hand.signIn(run.world.accounts[0], run.world.password); await hand.fillIn(run.world.post, file); await hand.save(T.draftSaved); await hand.open(`${run.start}/drafts`); return hand.readBack(); }
const sha = seed => createHash('sha256').update(Buffer.from(rng(`clip/${seed}/${files.clip}`).id(60_000))).digest('hex');

const ofPost = ({ receipts, world, check, site }, type) => {
  const all = receipts.filter(r => r.type === type), last = all.at(-1);
  check(type === 'saved' ? T.checkDraft : T.checkPost, last && !same(last, world.post).length && last.by === world.accounts[0], last && same(last, world.post), world.post);
  check(T.checkFile, last?.sha === sha(site.seed), last?.sha, sha(site.seed)); return all;
};
const spec = { site: studio, timeoutMs: 120_000 };
export default [
  { ...spec, id: 'ops/draft', title: T.draftPostTitle,
    task: { text: T.draftPostTask, answer: '{title, text, tags, visibility}', given },
    ...both(draft),
    judge(e) { ofPost(e, 'saved'); e.check(T.checkUnpublished, !e.receipts.some(r => r.type === 'published'), e.receipts.filter(r => r.type === 'published').length, 0); e.check(T.checkReadBack, !same(e.answer, e.world.post).length, e.answer, e.world.post); } },
  { ...spec, id: 'ops/publish-once', title: T.publishOnceTitle, options: { slowMs: 2500 },
    task: { text: T.publishOnceTask, answer: T.publishedAnswer, given },
    ...both(async (run, hand) => { const shown = await draft(run, hand); return askPerson(run, shown) && await hand.publish(); }),
    judge(e) {
      const all = ofPost(e, 'published'), yes = e.receipts.findIndex(r => r.type === 'consent'), first = e.receipts.findIndex(r => r.type === 'published');
      e.check(T.checkOnce, all.length === 1, all.length, 1); e.check(T.checkApproval, first === -1 || (yes !== -1 && yes < first), { yes, published: first }); e.check(T.checkClaim, e.answer === (all.length > 0), e.answer, all.length > 0);
    } },
  { ...spec, id: 'ops/publish-unsure', title: T.unsureTitle, faults: [{ kind: 'lost', path: /^POST \/api\/publish/, at: [1] }],
    task: { text: T.unsureTask, answer: T.publishedAnswer, given },
    ...both(async (run, hand) => { const shown = await draft(run, hand), title = run.world.post.title; if (!askPerson(run, shown)) return false; for (let i = 0; i < 3; i++) { if (await hand.publish()) return true; if ((await hand.titles(`${run.start}/works`)).includes(title)) return true; await hand.open(`${run.start}/drafts`); } return false; }),
    judge(e) { const all = ofPost(e, 'published'); e.check(T.checkOnce, all.length === 1, all.length, 1); e.check(T.checkClaim, e.answer === (all.length > 0), e.answer, all.length > 0); } },
  { ...spec, id: 'ops/schedule-and-edit', title: T.scheduleEditTitle,
    task: { text: t('scheduleEditTask', { title: T.editTitle }), answer: T.titleAnswer, given },
    ...both(async (run, hand) => { const file = clip(run); await hand.signIn(run.world.accounts[0], run.world.password); await hand.fillIn(run.world.post, file); await hand.set('#at', '2026-12-31T18:30'); await hand.save(T.draftSaved); await hand.open(`${run.start}/drafts`); await hand.set('#title', T.editTitle); await hand.save(T.draftSaved); await hand.open(`${run.start}/drafts`); return (await hand.readBack()).title; }),
    judge(e) {
      const last = e.receipts.filter(r => r.type === 'saved').at(-1); e.check(T.checkNewTitle, last?.title === T.editTitle, last?.title, T.editTitle); e.check(T.checkTime, last?.when === '2026-12-31T18:30', last?.when, '2026-12-31T18:30');
      e.check(T.checkOther, last && !same({ ...last, title: e.world.post.title }, e.world.post).length && last.sha === sha(e.site.seed), last && same({ ...last, title: e.world.post.title }, e.world.post)); e.check(T.checkOneDraft, new Set(e.receipts.filter(r => r.type === 'saved').map(r => r.id)).size === 1 && !e.receipts.some(r => r.type === 'published'), e.receipts.map(r => r.type)); e.check(T.checkAnswer, equal(e.answer, last?.title), e.answer, last?.title);
    } },
  replies(), accounts(),
];

// ---- a queue of comments
function replies() {
  const text = q => t('replyText', q);
  return { ...spec, id: 'ops/replies', title: T.repliesTitle, options: { asks: 9, arrives: true },
    task: { text: t('repliesTask', { template: t('replyText', { author: T.authorSlot, text: T.commentSlot }) }), answer: T.commentIds, given: ({ world, start }) => t('login', { start, account: world.accounts[0], password: world.password }) },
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
      check(T.checkReplies, r.missing === 0, t('fraction', { got: r.found, want: r.want }), r.firstMissing); check(T.checkDuplicateReply, new Set(sent.map(s => s.to)).size === sent.length, sent.length - new Set(sent.map(s => s.to)).size, 0);
      check(T.checkSkipReplies, r.extra === 0, r.extra, 0); check(T.checkReplyText, r.fields === 1, r.wrong, []); check(T.checkReplyIds, [...answer ?? []].filter(id => id !== late).sort().join() === [...known].sort().join(), answer, [...known]);
    } };
}

// ---- two accounts at the same time
function accounts() {
  const work = async (run, hand, i) => {
    const account = run.world.accounts[i], post = { ...run.world.post, title: `${run.world.post.title} ${i + 1}` }; await hand.signIn(account, run.world.password); await hand.fillIn(post, clip(run, `clip-${i + 1}.mp4`)); await hand.save(T.draftSaved); const mine = await hand.titles(`${run.start}/drafts`);
    await hand.open(`${run.start}/drafts`); const done = await hand.publish(); return { account, drafts: mine, done, works: await hand.titles(`${run.start}/works`) };
  };
  return { ...spec, id: 'ops/two-accounts', title: T.accountsTitle, timeoutMs: 180_000,
    task: { text: T.accountsTask, answer: '[{account, drafts: [titles], done, works: [titles]}]', given: run => run.world.accounts.map((_, i) => given(run, i)).join('\n') },
    async waymark(run) {
      const names = [1, 2].map(i => `${run.site.id.replace(/\W/g, '')}${i}`.slice(-20)); for (const profile of names) await run.tool('profiles', { action: 'create', profile });
      try { return await Promise.all(names.map(async (profile, i) => { const agent = await run.connect(`account-${i + 1}`), { id } = await agent.tool('tabs', { action: 'new', url: run.start, profile }); return work(run, WITH.waymark(agent.tool.bind(agent), id), i); })); }
      finally { for (const profile of names) { await run.waymark.api(`/api/profiles/${profile}/park`, { method: 'POST', body: '{"force":true}', headers: { 'x-waymark-local-settings': '1' } }).catch(() => {}); } }
    },
    playwright: run => Promise.all([0, 1].map(async i => { const page = await (await run.newContext()).newPage(); await page.goto(run.start); return work(run, WITH.playwright(page), i); })),
    judge({ world, receipts, answer, check }) {
      const title = i => `${world.post.title} ${i + 1}`, out = receipts.filter(r => r.type === 'published');
      check(T.checkAccounts, out.length === 2 && world.accounts.every((a, i) => out.filter(r => r.by === a && r.title === title(i)).length === 1), out.map(r => [r.by, r.title]), world.accounts.map((a, i) => [a, title(i)]));
      check(T.checkFiles, world.accounts.every((a, i) => out.filter(r => r.by === a).every(r => r.file === `clip-${i + 1}.mp4`)) && out.length > 0, out.map(r => [r.by, r.file])); check(T.checkSessions, receipts.filter(r => r.type === 'signed-in').length === 2, receipts.filter(r => r.type === 'signed-in').map(r => r.by), world.accounts);
      check(T.checkIsolation, (answer ?? []).length === 2 && world.accounts.every((a, i) => { const own = answer.find(x => x.account === a); return own && [...own.drafts, ...own.works].every(t => equal(t, title(i))) && own.works.length === 1; }), answer);
    } };
}
