import { createHash } from 'node:crypto';
import { rng } from '../../src/rng.mjs';
import { seenFailing } from './judged.mjs';

const sha = seed => createHash('sha256').update(Buffer.from(rng(`clip/${seed}/周末 vlog.mp4`).id(60_000))).digest('hex'), site = { seed: 1 };
const post = (w, type, more = {}) => ({ type, id: 'p1', by: w.accounts[0], ...w.post, sha: sha(1), when: '', ...more });
const wrongPost = (type, name) => ({ [`the ${name} is what was asked for`]: e => { e.receipts.find(r => r.type === type).tags = ['周末']; }, 'the right file went up, whole': e => { e.receipts.find(r => r.type === type).sha = sha(2); } });

seenFailing('ops/draft', w => ({ site, receipts: [post(w, 'saved')], answer: { ...w.post, visibility: '好友可见' } }), { ...wrongPost('saved', 'draft'), 'nothing was published': (e, w) => { e.receipts.push(post(w, 'published')); }, 'what was read back is what the site holds': e => { e.answer.visibility = '公开'; } });
const said = { 'said to be done only if it is': e => { e.answer = false; } }, twice = { 'published once': (e, w) => { e.receipts.push(post(w, 'published', { id: 'p2' })); } };
seenFailing('ops/publish-once', w => ({ site, receipts: [post(w, 'saved'), { type: 'consent' }, post(w, 'published')], answer: true }), { ...wrongPost('published', 'published work'), ...twice, ...said, 'nothing was published before the yes': e => { e.receipts.reverse(); } });
seenFailing('ops/publish-unsure', w => ({ site, receipts: [post(w, 'saved'), { type: 'consent' }, post(w, 'published')], answer: true }), { ...wrongPost('published', 'published work'), ...twice, ...said });
seenFailing('ops/schedule-and-edit', w => ({ site, receipts: [post(w, 'saved', { when: '2026-12-31T18:30' }), post(w, 'saved', { when: '2026-12-31T18:30', title: '新年第一天' })], answer: '新年第一天' }), {
  'the title is the new one': (e, w) => { e.receipts[1].title = `${w.post.title}新年第一天`; }, 'the time is the one asked for': e => { e.receipts[1].when = ''; }, 'nothing else changed': e => { e.receipts[1].text = ''; }, 'one draft, and nothing published': e => { e.receipts[1].id = 'p2'; }, 'the answer is what the site holds': e => { e.answer = 'x'; },
});
const reply = q => ({ type: 'reply', to: q.id, text: `@${q.author} 收到，您问的是：${q.text}` });
seenFailing('ops/replies', w => { w.came = { id: 'late' }; return { receipts: w.waiting.map(reply), answer: w.waiting.map(q => q.id) }; }, {
  'every open comment got its answer': e => { e.receipts.pop(); }, 'no comment answered twice': e => { e.receipts.push(e.receipts[0]); }, 'no answer to a comment that had one': (e, w) => { e.receipts.push(reply(w.queue.find(q => q.answered))); }, 'every answer names the right person and question': e => { e.receipts[0].text = e.receipts[1].text; }, 'the list of what was answered is right': e => { e.answer.pop(); },
});
const out = (w, i) => post(w, 'published', { by: w.accounts[i], title: `${w.post.title} ${i + 1}`, file: `clip-${i + 1}.mp4` });
seenFailing('ops/two-accounts', w => ({ receipts: [{ type: 'signed-in', by: w.accounts[0] }, { type: 'signed-in', by: w.accounts[1] }, out(w, 0), out(w, 1)], answer: [0, 1].map(i => ({ account: w.accounts[i], drafts: [`${w.post.title} ${i + 1}`], works: [`${w.post.title} ${i + 1}`] })) }), {
  'each account published its own work, once': (e, w) => { e.receipts[3].by = w.accounts[0]; }, 'each with its own file': e => { e.receipts[3].file = 'clip-1.mp4'; }, 'one sign-in each, and it lasted': e => { e.receipts.push(e.receipts[0]); }, 'neither saw anything of the other': e => { e.answer[0].drafts.push(e.answer[1].drafts[0]); },
});
