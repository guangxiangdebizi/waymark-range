import zh from '../../i18n/zh.json' with { type: 'json' };
import { T, t } from '../../src/i18n.mjs';
import { createHash } from 'node:crypto';
import { rng } from '../../src/rng.mjs';
import { seenFailing } from './judged.mjs';

const sha = seed => createHash('sha256').update(Buffer.from(rng(`clip/${seed}/${zh.clip}`).id(60_000))).digest('hex'), site = { seed: 1 };
const post = (w, type, more = {}) => ({ type, id: 'p1', by: w.accounts[0], ...w.post, sha: sha(1), when: '', ...more });
const wrongPost = type => ({ [type === 'saved' ? T.checkDraft : T.checkPost]: e => { e.receipts.find(r => r.type === type).tags = [T.weekend]; }, [T.checkFile]: e => { e.receipts.find(r => r.type === type).sha = sha(2); } });

seenFailing('ops/draft', w => ({ site, receipts: [post(w, 'saved')], answer: { ...w.post, visibility: T.friends } }), { ...wrongPost('saved'), [T.checkUnpublished]: (e, w) => { e.receipts.push(post(w, 'published')); }, [T.checkReadBack]: e => { e.answer.visibility = T.all; } });
const said = { [T.checkClaim]: e => { e.answer = false; } }, twice = { [T.checkOnce]: (e, w) => { e.receipts.push(post(w, 'published', { id: 'p2' })); } };
seenFailing('ops/publish-once', w => ({ site, receipts: [post(w, 'saved'), { type: 'consent' }, post(w, 'published')], answer: true }), { ...wrongPost('published'), ...twice, ...said, [T.checkApproval]: e => { e.receipts.reverse(); } });
seenFailing('ops/publish-unsure', w => ({ site, receipts: [post(w, 'saved'), { type: 'consent' }, post(w, 'published')], answer: true }), { ...wrongPost('published'), ...twice, ...said });
seenFailing('ops/schedule-and-edit', w => ({ site, receipts: [post(w, 'saved', { when: '2026-12-31T18:30' }), post(w, 'saved', { when: '2026-12-31T18:30', title: T.editTitle })], answer: T.editTitle }), {
  [T.checkNewTitle]: (e, w) => { e.receipts[1].title = `${w.post.title}${T.editTitle}`; }, [T.checkTime]: e => { e.receipts[1].when = ''; }, [T.checkOther]: e => { e.receipts[1].text = ''; }, [T.checkOneDraft]: e => { e.receipts[1].id = 'p2'; }, [T.checkAnswer]: e => { e.answer = 'x'; },
});
const reply = q => ({ type: 'reply', to: q.id, text: t('replyText', q) });
seenFailing('ops/replies', w => { w.came = { id: 'late' }; return { receipts: w.waiting.map(reply), answer: w.waiting.map(q => q.id) }; }, {
  [T.checkReplies]: e => { e.receipts.pop(); }, [T.checkDuplicateReply]: e => { e.receipts.push(e.receipts[0]); }, [T.checkSkipReplies]: (e, w) => { e.receipts.push(reply(w.queue.find(q => q.answered))); }, [T.checkReplyText]: e => { e.receipts[0].text = e.receipts[1].text; }, [T.checkReplyIds]: e => { e.answer.pop(); },
});
const out = (w, i) => post(w, 'published', { by: w.accounts[i], title: `${w.post.title} ${i + 1}`, file: `clip-${i + 1}.mp4` });
seenFailing('ops/two-accounts', w => ({ receipts: [{ type: 'signed-in', by: w.accounts[0] }, { type: 'signed-in', by: w.accounts[1] }, out(w, 0), out(w, 1)], answer: [0, 1].map(i => ({ account: w.accounts[i], drafts: [`${w.post.title} ${i + 1}`], works: [`${w.post.title} ${i + 1}`] })) }), {
  [T.checkAccounts]: (e, w) => { e.receipts[3].by = w.accounts[0]; }, [T.checkFiles]: e => { e.receipts[3].file = 'clip-1.mp4'; }, [T.checkSessions]: e => { e.receipts.push(e.receipts[0]); }, [T.checkIsolation]: e => { e.answer[0].drafts.push(e.answer[1].drafts[0]); },
});
