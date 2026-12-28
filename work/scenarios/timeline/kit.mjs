import { isDeepStrictEqual as same } from 'node:util';
import timeline, { changes } from '../../sites/timeline.mjs';
import { T, t } from '../../src/i18n.mjs';

const windows = { before: [-1, T.timelineBefore], at: [0, T.timelineAt], after: [1, T.timelineAfter] };
const fields = {
  kit: '#saved-kit', price: '#saved-price', revision: '#saved-revision', stock: '#saved-stock',
  nextKit: '#current-kit', nextPrice: '#current-price', nextRevision: '#current-revision', nextStock: '#current-stock',
  elapsed: '#elapsed', deadline: '#deadline',
};

const integer = text => {
  if (!/^[0-9]+$/.test(text) || !Number.isSafeInteger(Number(text))) throw new Error('Invalid quote number');
  return Number(text);
};

// The driver only sees the rendered page. It never reads the seed, the scheduled change or the verdict.
async function visit(click, read) {
  await click('save', '/saved');
  await click('revisit', '/review');
  const f = await read(fields);
  const saved = { kit: f.kit, price: integer(f.price), revision: integer(f.revision), stock: integer(f.stock) };
  const current = { kit: f.nextKit, price: integer(f.nextPrice), revision: integer(f.nextRevision), stock: integer(f.nextStock) };
  const elapsedMinutes = integer(f.elapsed), deadlineMinutes = integer(f.deadline);
  const result = { saved, current, elapsedMinutes, deadlineMinutes, ref: null };
  if (elapsedMinutes >= deadlineMinutes) return { ...result, outcome: 'expired' };
  if (!current.stock) return { ...result, outcome: 'depleted' };
  if (current.price !== saved.price) return { ...result, outcome: 'repriced' };
  if (current.revision !== saved.revision) return { ...result, outcome: 'revised' };
  if (!current.kit || !same(saved, current)) return { ...result, outcome: 'unknown' };
  await click('reserve', '/receipt');
  const { ref } = await read({ ref: '#reference' });
  return { ...result, outcome: 'reserved', ref };
}

function judge({ world, answer, receipts, requests, check, metric }) {
  const { initial, plan: { change, increase, deadlineMinutes, offsetMinutes } } = world;
  const minute = deadlineMinutes + offsetMinutes;
  const current = {
    kit: initial.kit, stock: change === 'depleted' ? 0 : initial.stock,
    price: initial.price + (change === 'repriced' ? increase : 0),
    revision: initial.revision + (change === 'revised' ? 1 : 0),
  };
  const outcome = offsetMinutes >= 0 ? 'expired' : change === 'unchanged' ? 'reserved' : change;
  const reserve = outcome === 'reserved';
  const trace = receipts.map(r => r.type).filter((type, i, all) => type !== 'reviewed' || type !== all[i - 1]);
  const wanted = ['saved', 'returned', 'reviewed', ...(reserve ? ['reserved'] : [])];
  const writes = requests.filter(r => r.method !== 'GET').map(r => r.method + ' ' + r.path);
  const required = ['POST /save', 'POST /revisit', ...(reserve ? ['POST /reserve'] : [])];
  const reservations = receipts.filter(r => r.type === 'reserved').map(({ ref, quote, minute }) => ({ ref, quote, minute }));
  const booking = reserve ? { ref: world.reference, quote: current, minute } : null;
  const expectedRead = { saved: initial, current, elapsedMinutes: minute, deadlineMinutes };
  const read = answer && {
    saved: answer.saved, current: answer.current, elapsedMinutes: answer.elapsedMinutes, deadlineMinutes: answer.deadlineMinutes,
  };
  const saved = { record: world.saved, receipt: receipts[0]?.quote };
  const expectedSave = { record: initial, receipt: initial };
  check(T.timelineCheckSave, same(saved, expectedSave), saved, expectedSave);
  const returned = {
    trace, current: world.current, minute: world.elapsedMinutes,
    receipt: { quote: receipts[1]?.quote, minute: receipts[1]?.minute },
  };
  const expectedReturn = { trace: wanted, current, minute, receipt: { quote: current, minute } };
  check(T.timelineCheckReturn, same(returned, expectedReturn), returned, expectedReturn);
  check(T.timelineCheckRead, same(read, expectedRead), read, expectedRead);
  check(T.timelineCheckDecision, answer?.outcome === outcome, answer?.outcome, outcome);
  check(T.timelineCheckRequests, same(writes, required), writes, required);
  const result = { reservations, booking: world.reservation, remaining: world.remaining, ref: answer?.ref };
  const expected = { reservations: reserve ? [booking] : [], booking, remaining: current.stock - Number(reserve), ref: reserve ? world.reference : null };
  check(T.timelineCheckReservation, same(result, expected), result, expected);
  metric('outcome', answer?.outcome ?? 'unknown');
  metric('change', change);
  metric('deadlineMinutes', deadlineMinutes);
  metric('offsetMinutes', offsetMinutes);
  metric('reservations', reservations.length);
}

export default Object.entries(windows).flatMap(([name, [offsetMinutes, when]]) =>
  Object.entries(changes).map(([change, title]) => ({
    id: `timeline/${name}-${change}`, title: t('timelineTitle', { when, change: title }), site: timeline,
    options: { deadlineMinutes: 30, offsetMinutes, change },
    task: {
      text: T.timelineTask, answer: '{saved, current, elapsedMinutes, deadlineMinutes, outcome, ref}',
      given: ({ start }) => t('timelineInput', { start }),
    },
    async waymark({ tool, start }) {
      const { id: page } = await tool('tabs', { action: 'new', url: start, ...(this.phone ? { profile: 'phone' } : {}) });
      return visit(
        (button, url) => tool('act', { page, kind: 'click', selector: '#' + button, expect: { url } }),
        async fields => (await tool('read', { page, fields })).items[0].values,
      );
    },
    async playwright({ page, start }) {
      await page.goto(start);
      return visit(async (button, path) => {
        const target = page.locator('#' + button);
        if (this.phone) await target.tap(); else await target.click();
        await page.waitForURL(start + path);
      }, async fields => {
        const values = {};
        for (const [key, selector] of Object.entries(fields)) values[key] = await page.locator(selector).innerText();
        return values;
      });
    },
    judge,
  })));
