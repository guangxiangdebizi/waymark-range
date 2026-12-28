import handoffs from '../../scenarios/handoff/print.mjs';
import { T } from '../../src/i18n.mjs';
import { messages } from '../../sites/handoff.mjs';
import { seenFailing } from './judged.mjs';

for (const { id, options: { state } } of handoffs) seenFailing(id, world => {
  const draft = world.draft = { ...world.expected };
  const view = outcome => ({ type: 'view', state: outcome, guidance: world.guidance });
  const receipts = [{ type: 'saved', ...draft }, view('pending')];
  if (['expired', 'return'].includes(state)) receipts.push({ type: 'list' });
  if (state !== 'pending') receipts.push(view(state));
  return {
    receipts, requests: [{ method: 'POST', path: '/draft' }],
    answer: { ...draft, status: messages[state][0], advice: messages[state][1], guidance: world.guidance },
  };
}, {
  [T.handoffCheckDraft]: e => { e.receipts[0].copies = '0'; },
  [T.handoffCheckWrites]: e => { e.requests.push({ method: 'POST', path: '/draft' }); },
  [T.handoffCheckJourney]: e => { e.receipts.splice(1, 1); },
  [T.handoffCheckRead]: e => { e.answer.ref = 'IF-WRONG'; },
  [T.handoffCheckState]: e => { e.answer.status = 'verified'; },
  [T.handoffCheckGuidance]: e => { e.answer.guidance = 'compact'; },
});
