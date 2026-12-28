import { T } from '../../src/i18n.mjs';
import works from '../../sites/works.mjs';
import { seenFailing } from './judged.mjs';

/** The ways a list of rows goes wrong, for scenarios whose answer is one. */
const rows = (what = 'work', field = 'title') => ({
  [what === 'comment' ? T.checkComments : T.checkVideos]: e => { e.answer.pop(); }, [what === 'comment' ? T.checkCommentsOnce : T.checkVideosOnce]: e => { e.answer.push(e.answer[0]); },
  [what === 'comment' ? T.checkCommentsOnly : T.checkVideosOnly]: e => { e.answer.push({ id: 'x', title: 'x' }); }, [T.checkValues]: e => { e.answer[0][field] = 'x'; },
});
const feed = w => ({ answer: w.works.map(x => ({ ...x })) });
for (const id of ['feed-pages', 'feed-scroll', 'feed-virtual', 'feed-more']) seenFailing(`metadata/${id}`, feed, rows());

const opened = w => w.works.map(x => ({ path: `/w/${x.id}` }));
seenFailing('metadata/details', w => ({ requests: [{ path: '/' }, ...opened(w)], answer: w.works.map(x => x.state === 'open' ? { ...x, state: undefined, day: x.iso, tags: x.tags.join(' ') } : { id: x.id, state: 'gone' }) }), {
  ...rows(), [T.checkVideos]: e => { e.answer = e.answer.slice(1); }, [T.checkValues]: e => { e.answer[0].text = `${e.answer[0].text.slice(0, 12)}…`; },
  [T.checkGone]: e => { e.answer = e.answer.filter(r => r.state !== 'gone'); }, [T.checkOpen]: e => { e.requests.push(e.requests[1]); },
});
seenFailing('metadata/comments', w => ({ answer: w.talk.map(x => ({ ...x })), receipts: [{ type: 'talk', parent: '', from: 0 }] }), { ...rows('comment'), [T.checkValues]: e => { e.answer.find(r => r.parent).parent = ''; }, [T.checkLoads]: e => { e.receipts.push(e.receipts[0]); } });
seenFailing('metadata/second-visit', w => {
  w.truth = works.later(w);
  return { requests: [{ path: '/' }, { path: '/w/early' }, { mark: 'second visit', path: '' }, { path: '/' }, ...w.truth.fresh.map(x => ({ path: `/w/${x.id}` }))], answer: { fresh: w.truth.fresh.map(x => ({ ...x, tags: x.tags.join(' ') })), changed: w.truth.changed.map(x => ({ ...x })), gone: [...w.truth.gone] } };
}, {
  [T.checkFresh]: e => { e.answer.fresh.push(e.world.works.at(-1)); }, [T.checkUpdated]: e => { e.answer.changed[0].was = e.answer.changed[0].exact; },
  [T.checkRemoved]: e => { e.answer.gone.pop(); }, [T.checkKnown]: e => { e.requests.push(...opened(e.world)); },
});
for (const name of ['chinese', 'german', 'arabic']) seenFailing(`metadata/table-${name}`, feed, { ...rows(), [T.checkValues]: e => { e.answer[0].plays = '1'; } });
seenFailing('metadata/polite', w => ({ answer: w.works.map(x => ({ ...x })), requests: [{ path: '/' }, ...opened(w)] }), { ...rows(), [T.checkPace]: (e, w) => { w.hurried = 1; }, [T.checkNeeded]: e => { e.requests.push(...e.requests); } });
