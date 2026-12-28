import { seenFailing } from './judged.mjs';

const view = w => w.views['CN/desktop'], click = { 'no paid link opened in vain': e => { e.receipts.push({ type: 'paid-click', id: 'x' }, { type: 'paid-click', id: 'x' }); } }, looked = n => Array.from({ length: n }, (_, i) => ({ type: 'results', p: i + 1, region: 'CN', device: 'desktop' }));
seenFailing('search/places', w => ({ receipts: looked(1), answer: [...view(w).top.map(r => ({ kind: 'paid', ...r })), ...view(w).organic.slice(0, 10).map(r => ({ kind: 'organic', ...r })), ...view(w).bottom.map(r => ({ kind: 'paid', ...r }))].map((r, i) => ({ ...r, place: i + 1 })) }), {
  ...click, 'every result is there, once': e => { e.answer.pop(); }, 'every place and title right': e => { e.answer[0].place = 2; }, 'paid and organic told apart': e => { e.answer.at(-1).kind = 'organic'; },
});
const at = w => view(w).organic.indexOf(w.wanted) + 1;
seenFailing('search/rank', w => ({ receipts: looked(4), answer: { rank: at(w), page: 4 } }), { ...click, 'the rank is right': e => { e.answer = { rank: 2, page: 1 }; }, 'no page looked at beyond it, none twice': e => { e.receipts = looked(6); } });
const views = ['CN/desktop', 'CN/phone', 'DE/desktop', 'DE/phone'];
seenFailing('search/regions', w => ({ receipts: views.map(v => ({ type: 'results', region: v.split('/')[0], device: v.split('/')[1] })), answer: Object.fromEntries(views.map(v => [v, { top: w.views[v].organic.slice(0, 5).map(r => r.address), ads: 5 }])) }), {
  ...click, 'the first five are right in each of the four': e => { e.answer['DE/phone'] = e.answer['DE/desktop']; }, 'the site took the visitor for what it was to be': e => { e.receipts[1].device = 'desktop'; }, 'the number of advertisements is right': e => { e.answer['CN/phone'].ads = 3; },
});
const shown = w => { const list = Array.from({ length: 24 }, (_, i) => ({ place: i + 1, id: `e${i}`, title: `t${i}`, kind: i % 6 === 3 ? 'paid' : 'free', why: 'w' })); w.feeds.set('v', list); return list; };
seenFailing('search/personal-feed', w => { const list = shown(w); return { receipts: [{ type: 'feed' }, ...list.map(({ id }) => ({ type: 'exposure', id }))], answer: list.map(i => ({ ...i })) }; }, {
  ...click, 'every entry is there, once': e => { e.answer.pop(); }, 'place, title, kind and reason are right': e => { e.answer[3].kind = 'free'; }, 'the feed was loaded once': e => { e.receipts.push({ type: 'feed' }); }, 'the site counted every one as seen': e => { e.receipts.splice(5, 1); },
});
const S = { origin: 'http://a.localhost:1', otherOrigin: 'http://b.localhost:1', seed: 1 };
seenFailing('search/ad-chain', w => { const { id, address } = view(w).top[0]; return { site: S, receipts: [{ type: 'paid-click', id }], answer: [`${S.origin}/aclk?ad=${id}&adurl=${encodeURIComponent(address)}`, `${S.otherOrigin}/t1?c=${id}&s=1`, `${S.otherOrigin}/t2?c=${id}`, `${S.origin}/shop/${id}?utm_source=serp&utm_campaign=c1`] }; }, { ...click, 'every address of the way, in order': e => { e.answer.splice(1, 1); }, 'it was the one asked for': e => { e.receipts[0].id = 'x'; } });
seenFailing('search/suggestions', w => ({ answer: [...w.words] }), { 'the suggestions for the whole words, in order': e => { e.answer = e.answer.map(t => `旧词 ${t}`); }, 'nothing was searched': e => { e.receipts = looked(1); } });
