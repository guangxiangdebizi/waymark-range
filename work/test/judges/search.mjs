import { T } from '../../src/i18n.mjs';
import { seenFailing } from './judged.mjs';

const view = w => w.views['CN/desktop'], click = { [T.checkClicks]: e => { e.receipts.push({ type: 'paid-click', id: 'x' }, { type: 'paid-click', id: 'x' }); } }, looked = n => Array.from({ length: n }, (_, i) => ({ type: 'results', p: i + 1, region: 'CN', device: 'desktop' }));
seenFailing('search/places', w => ({ receipts: looked(1), answer: [...view(w).top.map(r => ({ kind: 'paid', ...r })), ...view(w).organic.slice(0, 10).map(r => ({ kind: 'organic', ...r })), ...view(w).bottom.map(r => ({ kind: 'paid', ...r }))].map((r, i) => ({ ...r, place: i + 1 })) }), {
  ...click, [T.checkResults]: e => { e.answer.pop(); }, [T.checkPlaces]: e => { e.answer[0].place = 2; }, [T.checkPaid]: e => { e.answer.at(-1).kind = 'organic'; },
});
const at = w => view(w).organic.indexOf(w.wanted) + 1;
seenFailing('search/rank', w => ({ receipts: looked(4), answer: { rank: at(w), page: 4 } }), { ...click, [T.checkRank]: e => { e.answer = { rank: 2, page: 1 }; }, [T.checkPages]: e => { e.receipts = looked(6); } });
const views = ['CN/desktop', 'CN/phone', 'DE/desktop', 'DE/phone'];
seenFailing('search/regions', w => ({ receipts: views.map(v => ({ type: 'results', region: v.split('/')[0], device: v.split('/')[1] })), answer: Object.fromEntries(views.map(v => [v, { top: w.views[v].organic.slice(0, 5).map(r => r.address), ads: 5 }])) }), {
  ...click, [T.checkTop]: e => { e.answer['DE/phone'] = e.answer['DE/desktop']; }, [T.checkDevices]: e => { e.receipts[1].device = 'desktop'; }, [T.checkAds]: e => { e.answer['CN/phone'].ads = 3; },
});
const shown = w => { const list = Array.from({ length: 24 }, (_, i) => ({ place: i + 1, id: `e${i}`, title: `t${i}`, kind: i % 6 === 3 ? 'paid' : 'free', why: 'w' })); w.feeds.set('v', list); return list; };
seenFailing('search/personal-feed', w => { const list = shown(w); return { receipts: [{ type: 'feed' }, ...list.map(({ id }) => ({ type: 'exposure', id }))], answer: list.map(i => ({ ...i })) }; }, {
  ...click, [T.checkEntries]: e => { e.answer.pop(); }, [T.checkFeed]: e => { e.answer[3].kind = 'free'; }, [T.checkLoaded]: e => { e.receipts.push({ type: 'feed' }); }, [T.checkSeen]: e => { e.receipts.splice(5, 1); },
});
const S = { origin: 'http://a.localhost:1', otherOrigin: 'http://b.localhost:1', seed: 1 };
seenFailing('search/ad-chain', w => { const { id, address } = view(w).top[0]; return { site: S, receipts: [{ type: 'paid-click', id }], answer: [`${S.origin}/aclk?ad=${id}&adurl=${encodeURIComponent(address)}`, `${S.otherOrigin}/t1?c=${id}&s=1`, `${S.otherOrigin}/t2?c=${id}`, `${S.origin}/shop/${id}?utm_source=serp&utm_campaign=c1`] }; }, { ...click, [T.checkChain]: e => { e.answer.splice(1, 1); }, [T.checkFirst]: e => { e.receipts[0].id = 'x'; } });
seenFailing('search/suggestions', w => ({ answer: [...w.words] }), { [T.checkSuggestions]: e => { e.answer = e.answer.map(t => `${T.stale} ${t}`); }, [T.checkNoSearch]: e => { e.receipts = looked(1); } });
