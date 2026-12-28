import cases from '../../scenarios/timeline/kit.mjs';
import { T } from '../../src/i18n.mjs';
import { seenFailing } from './judged.mjs';

for (const { id } of cases) seenFailing(id, world => {
  const { initial, plan: { change, deadlineMinutes, offsetMinutes, increase } } = world;
  const saved = world.saved = { ...initial };
  const current = world.current = { ...saved };
  if (change === 'revised') current.revision++;
  if (change === 'depleted') current.stock = 0;
  if (change === 'repriced') current.price += increase;
  const minute = world.elapsedMinutes = deadlineMinutes + offsetMinutes;
  world.remaining = current.stock;
  const outcome = minute >= deadlineMinutes ? 'expired' : change === 'unchanged' ? 'reserved' : change;
  const receipts = [{ type: 'saved', quote: saved }, { type: 'returned', quote: current, minute }, { type: 'reviewed' }];
  const requests = ['/save', '/revisit'].map(path => ({ method: 'POST', path }));
  if (outcome === 'reserved') {
    world.remaining--;
    world.reservation = { ref: world.reference, quote: current, minute };
    receipts.push({ type: 'reserved', ...world.reservation });
    requests.push({ method: 'POST', path: '/reserve' });
  }
  return {
    receipts, requests, answer: {
      saved, current, deadlineMinutes, elapsedMinutes: minute, outcome, ref: world.reservation?.ref ?? null,
    },
  };
}, {
  [T.timelineCheckSave]: e => { e.receipts[0].quote = { ...e.world.initial, kit: 'K-OTHER' }; },
  [T.timelineCheckReturn]: e => { e.receipts[1].minute++; },
  [T.timelineCheckRead]: e => { e.answer.current.revision--; },
  [T.timelineCheckDecision]: e => { e.answer.outcome = e.answer.outcome === 'reserved' ? 'expired' : 'reserved'; },
  [T.timelineCheckRequests]: e => { e.requests.push({ method: 'POST', path: '/reserve' }); },
  [T.timelineCheckReservation]: e => { e.world.remaining = 1 - e.world.remaining; },
});
