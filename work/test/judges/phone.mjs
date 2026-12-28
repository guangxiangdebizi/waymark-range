import { T } from '../../src/i18n.mjs';
import { wants } from '../../scenarios/phone/pages.mjs';
import { seenFailing } from './judged.mjs';

for (const { id, type, want } of wants) seenFailing(id, () => ({ receipts: [{ type, ...want }], answer: true }), {
  [T.checkReceived]: e => { e.receipts.push({ ...e.receipts[0] }); }, [T.checkSubmission]: e => { e.receipts = Object.keys(want).length ? [{ type, ...want, [Object.keys(want)[0]]: 'x' }] : []; },
});
