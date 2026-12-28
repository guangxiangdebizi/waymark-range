import { wants } from '../../scenarios/phone/pages.mjs';
import { seenFailing } from './judged.mjs';

for (const { id, type, want } of wants) seenFailing(id, () => ({ receipts: [{ type, ...want }], answer: true }), {
  'it arrived once': e => { e.receipts.push({ ...e.receipts[0] }); }, 'what arrived is right': e => { e.receipts = Object.keys(want).length ? [{ type, ...want, [Object.keys(want)[0]]: 'x' }] : []; },
});
