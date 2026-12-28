import { seenFailing } from './judged.mjs';

const refund = o => ({ type: 'refund', no: o.no, amount: o.amount, reason: o.reason, note: o.note });
const paid = { 'every refund went out': e => { e.receipts.splice(e.receipts.findLastIndex(r => r.type === 'refund'), 1); }, 'none went out twice': e => { e.receipts.push(e.receipts[0]); }, 'each with the right amount, reason and note': e => { e.receipts[0].amount = 1; }, 'nothing else was done': e => { e.receipts.push({ type: 'closed-shop' }); } };
const first = (w, n) => w.orders.slice(0, n).map(refund), finished = { 'it is finished in the end': e => { e.answer.status = 'failed'; } };
for (const id of ['sop/learn', 'sop/learn-by-names']) seenFailing(id, w => ({ receipts: first(w, 5), answer: [true, true] }), { ...paid, 'the script did both and says so': e => { e.answer[1] = false; } });
seenFailing('sop/learn-beside-others', w => ({ receipts: first(w, 5), sites: [{}, { receipts: first(w, 3) }], answer: [true, true] }), { ...paid, 'the script did both and says so': e => { e.answer[1] = false; }, 'nothing was done on the site of the other agent but its own work': e => { e.sites[1].receipts.push(e.sites[1].receipts[0]); } });
seenFailing('sop/new-look', w => ({ receipts: first(w, 5), answer: { ok: true } }), { ...paid, 'the script did it by itself': e => { e.answer.ok = false; } });
seenFailing('sop/new-meaning', w => ({ receipts: first(w, 4), answer: { ok: false, where: 'fill textbox "退款金额（元）"' } }), { ...paid, 'it says that it stopped, and where': e => { e.answer = { ok: true, where: '' }; } });
seenFailing('sop/recipe', w => ({ receipts: first(w, 3), answer: { status: 'succeeded' } }), { ...paid, ...finished });
seenFailing('sop/interrupted-recipe', w => ({ receipts: [...first(w, 3), { type: 'killed' }, { type: 'found', status: 'interrupted' }, ...first(w, 6).slice(3)], answer: { status: 'succeeded' } }), { ...paid, ...finished, 'it was really interrupted in the middle': e => { e.receipts = [...e.receipts.filter(r => r.type === 'refund'), ...e.receipts.filter(r => r.type !== 'refund')]; }, 'after the start the run is shown as interrupted': e => { e.receipts.find(r => r.type === 'found').status = 'running'; } });
