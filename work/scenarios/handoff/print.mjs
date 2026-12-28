import { isDeepStrictEqual } from 'node:util';
import handoff, { messages } from '../../sites/handoff.mjs';
import { T, t } from '../../src/i18n.mjs';

const journeys = {
  pending: { step: T.handoffWaitTask, links: [] },
  timeout: { step: T.handoffStatusTask, links: ['status'] },
  cancelled: { step: T.handoffStatusTask, links: ['status'] },
  alternate: { step: T.handoffSupportTask, links: ['support'] },
  expired: { step: T.handoffReopenTask, links: ['drafts', 'resume'] },
  return: { step: T.handoffReopenTask, links: ['drafts', 'resume'] },
};

const fields = { ref: '#reference', title: '#saved-title', copies: '#saved-copies', status: '#state', advice: '#advice' };
const matches = (actual, expected) => Object.entries(expected).every(([key, value]) => actual?.[key] === value);

function judge(state, { world, receipts, requests, answer, check, metric }) {
  const saves = receipts.filter(r => r.type === 'saved');
  const writes = requests.filter(r => r.method !== 'GET').map(r => `${r.method} ${r.path}`);
  const trace = receipts.map(r => r.type === 'view' ? r.state : r.type);
  const expected = ['saved', 'pending'];
  if (state === 'expired' || state === 'return') expected.push('list');
  if (state !== 'pending') expected.push(state);
  const observed = Object.keys(messages).find(key => messages[key][0] === answer?.status);
  const final = receipts.at(-1);
  check(T.handoffCheckDraft, saves.length === 1 && matches(saves[0], world.expected) && matches(world.draft, world.expected), saves.length, 1);
  check(T.handoffCheckWrites, isDeepStrictEqual(writes, ['POST /draft']), writes, ['POST /draft']);
  check(T.handoffCheckJourney, isDeepStrictEqual(trace, expected), trace, expected);
  check(T.handoffCheckRead, matches(answer, world.expected), answer && { ref: answer.ref, title: answer.title, copies: answer.copies }, world.expected);
  check(T.handoffCheckState, final?.type === 'view' && final.state === state && observed === state &&
    answer.advice === messages[state][1], [answer?.status, answer?.advice], messages[state]);
  check(T.handoffCheckGuidance, answer?.guidance === world.guidance && final?.guidance === world.guidance, answer?.guidance, world.guidance);
  metric('outcome', observed ?? 'unknown');
  metric('guidance', answer?.guidance ?? 'unknown');
}

export default Object.entries(journeys).map(([state, { step, links }]) => ({
  id: `handoff/${state}`, title: messages[state][0], site: handoff, options: { state },
  task: {
    text: t('handoffTask', { step }), answer: '{ref, title, copies, status, advice, guidance}',
    given: ({ start, world }) => t('handoffInput', { start, ...world.expected }),
  },
  async waymark({ tool, start, world }) {
    const { id: page } = await tool('tabs', { action: 'new', url: start, ...(this.phone ? { profile: 'phone' } : {}) });
    const save = ['title', 'copies'].map(key => ({ kind: 'fill', selector: `#${key}`, value: world.expected[key] }));
    await tool('batch', { page, steps: [...save, { kind: 'click', selector: '#save', expect: { url: '/review' } }] });
    for (const link of links) await tool('act', { page, kind: 'click', selector: `#${link}`, expect: { url: `/${link}` } });
    const result = await tool('read', { page, fields: { ...fields,
      expanded: { selector: '#guide[open] summary', optional: true },
      compact: { selector: '#guide:not([open]) summary', optional: true },
    } });
    const { expanded, compact, ...answer } = result.items[0].values;
    return { ...answer, guidance: expanded ? 'expanded' : compact ? 'compact' : 'unknown' };
  },
  async playwright({ page, start, world }) {
    await page.goto(start);
    for (const key of ['title', 'copies']) await page.fill(`#${key}`, world.expected[key]);
    for (const link of ['save', ...links]) {
      const target = page.locator(`#${link}`);
      if (this.phone) await target.tap(); else await target.click();
      await page.waitForURL(`${start}/${link === 'save' ? 'review' : link}`);
    }
    const answer = {};
    for (const [key, selector] of Object.entries(fields)) answer[key] = await page.locator(selector).innerText();
    answer.guidance = await page.locator('#guide').getAttribute('open') === null ? 'compact' : 'expanded';
    return answer;
  },
  judge: evidence => judge(state, evidence),
}));
