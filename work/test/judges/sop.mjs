import { T } from '../../src/i18n.mjs';
import { seenFailing } from './judged.mjs';

const refund = o => ({ type: 'refund', no: o.no, amount: o.amount, reason: o.reason, note: o.note });
const paid = { [T.checkRefunds]: e => { e.receipts.splice(e.receipts.findLastIndex(r => r.type === 'refund'), 1); }, [T.checkDuplicate]: e => { e.receipts.push(e.receipts[0]); }, [T.checkFields]: e => { e.receipts[0].amount = 1; }, [T.checkClosure]: e => { e.receipts.push({ type: 'closed-shop' }); } };
const first = (w, n) => w.orders.slice(0, n).map(refund), finished = { [T.checkFinished]: e => { e.answer.status = 'failed'; } };
for (const id of ['sop/learn', 'sop/learn-by-names']) seenFailing(id, w => ({ receipts: first(w, 5), answer: [true, true] }), { ...paid, [T.checkScript]: e => { e.answer[1] = false; } });
seenFailing('sop/learn-beside-others', w => ({ receipts: first(w, 5), sites: [{}, { receipts: first(w, 3) }], answer: [true, true] }), { ...paid, [T.checkScript]: e => { e.answer[1] = false; }, [T.checkOtherSite]: e => { e.sites[1].receipts.push(e.sites[1].receipts[0]); } });
seenFailing('sop/new-look', w => ({ receipts: first(w, 5), answer: { ok: true } }), { ...paid, [T.checkAuto]: e => { e.answer.ok = false; } });
seenFailing('sop/new-meaning', w => ({ receipts: first(w, 4), answer: { ok: false, where: 'amount' } }), { ...paid, [T.checkStopped]: e => { e.answer = { ok: true, where: '' }; } });
seenFailing('sop/recipe', w => ({ receipts: first(w, 3), answer: { status: 'succeeded' } }), { ...paid, ...finished });
seenFailing('sop/interrupted-recipe', w => ({ receipts: [...first(w, 3), { type: 'killed' }, { type: 'found', status: 'interrupted' }, ...first(w, 6).slice(3)], answer: { status: 'succeeded' } }), { ...paid, ...finished, [T.checkInterrupted]: e => { e.receipts = [...e.receipts.filter(r => r.type === 'refund'), ...e.receipts.filter(r => r.type !== 'refund')]; }, [T.checkRestart]: e => { e.receipts.find(r => r.type === 'found').status = 'running'; } });
