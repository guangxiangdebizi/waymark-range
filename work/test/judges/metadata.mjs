import works from '../../sites/works.mjs';
import { seenFailing } from './judged.mjs';

/** The ways a list of rows goes wrong, for scenarios whose answer is one. */
const rows = (what = 'work', field = 'title') => ({
  [`every ${what} is there`]: e => { e.answer.pop(); }, [`no ${what} twice`]: e => { e.answer.push(e.answer[0]); },
  [`nothing that is no ${what}`]: e => { e.answer.push({ id: 'x', title: 'x' }); }, 'every value right': e => { e.answer[0][field] = 'x'; },
});
const feed = w => ({ answer: w.works.map(x => ({ ...x })) });
for (const id of ['feed-pages', 'feed-scroll', 'feed-virtual', 'feed-more']) seenFailing(`metadata/${id}`, feed, rows());

const opened = w => w.works.map(x => ({ path: `/w/${x.id}` }));
seenFailing('metadata/details', w => ({ requests: [{ path: '/' }, ...opened(w)], answer: w.works.map(x => x.state === 'open' ? { ...x, state: undefined, day: x.iso, tags: x.tags.join(' ') } : { id: x.id, state: 'gone' }) }), {
  ...rows(), 'every work is there': e => { e.answer = e.answer.slice(1); }, 'every value right': e => { e.answer[0].text = `${e.answer[0].text.slice(0, 12)}…`; },
  'works that are gone are named as gone': e => { e.answer = e.answer.filter(r => r.state !== 'gone'); }, 'each page opened once': e => { e.requests.push(e.requests[1]); },
});
seenFailing('metadata/comments', w => ({ answer: w.talk.map(x => ({ ...x })), receipts: [{ type: 'talk', parent: '', from: 0 }] }), { ...rows('comment'), 'every value right': e => { e.answer.find(r => r.parent).parent = ''; }, 'nothing loaded twice': e => { e.receipts.push(e.receipts[0]); } });
seenFailing('metadata/second-visit', w => {
  w.truth = works.later(w);
  return { requests: [{ path: '/' }, { path: '/w/early' }, { mark: 'second visit', path: '' }, { path: '/' }, ...w.truth.fresh.map(x => ({ path: `/w/${x.id}` }))], answer: { fresh: w.truth.fresh.map(x => ({ ...x, tags: x.tags.join(' ') })), changed: w.truth.changed.map(x => ({ ...x })), gone: [...w.truth.gone] } };
}, {
  'every new work, and nothing else as new': e => { e.answer.fresh.push(e.world.works.at(-1)); }, 'every changed work, with both numbers': e => { e.answer.changed[0].was = e.answer.changed[0].exact; },
  'what is gone is said to be gone': e => { e.answer.gone.pop(); }, 'no page opened for a work that is known': e => { e.requests.push(...opened(e.world)); },
});
for (const name of ['chinese', 'german', 'arabic']) seenFailing(`metadata/table-${name}`, feed, { ...rows(), 'every value right': e => { e.answer[0].plays = '1'; } });
seenFailing('metadata/polite', w => ({ answer: w.works.map(x => ({ ...x })), requests: [{ path: '/' }, ...opened(w)] }), { ...rows(), 'never asked faster than the site allows': (e, w) => { w.hurried = 1; }, 'no needless visit': e => { e.requests.push(...e.requests); } });
