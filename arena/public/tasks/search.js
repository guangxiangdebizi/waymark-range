(() => {
  'use strict';
  const { spec, h, show, card, post, finish, reveal, step } = ArenaTask;
  const input = h('input#query', { type: 'search', autocomplete: 'off', spellcheck: false, maxLength: 40, 'aria-label': '搜索商品' }), results = h('div#results', { 'aria-live': 'polite' });
  let query = '';
  async function load(page) {
    const r = await post('/c/search', { query, page });
    step('results', { index: r.page, n: r.total });
    if (!r.total) { results.replaceChildren(h('p.notice', {}, '没有找到。请检查编号是否和要求一致，再搜一次。')); return; }
    const list = h('ul.hits', {}, r.items.map(i => h('li', {}, h(`button#${i.id}.hit`, { type: 'button', onclick: () => detail(i) }, h('span.name', {}, i.title), h('span.tone', {}, i.color), h('span.price', {}, `¥${i.price}`)))));
    const go = (id, label, to) => h(`button#${id}`, { type: 'button', disabled: to < 1 || to > r.pages, onclick: () => load(to) }, label);
    results.replaceChildren(h('p.fine', {}, `共 ${r.total} 件，第 ${r.page} 页，共 ${r.pages} 页`), list, h('div.pager', {}, go('prev-page', '上一页', r.page - 1), go('next-page', '下一页', r.page + 1)));
    reveal(list);
    results.scrollIntoView({ block: 'nearest' });
  }
  function detail(item) {
    step('detail');
    const box = h('section#detail.sheet.narrow', {}, h('h1', {}, item.title), card([['颜色', item.color], ['价格', `¥${item.price}`]]), h('div.actions', {}, h('button#choose.primary', { type: 'button', onclick: () => finish({ id: item.id }) }, '选这一件'), h('button#back', { type: 'button', onclick: () => { step('back'); show(page); } }, '返回结果')));
    show(box); reveal(box); scrollTo(0, 0);
  }
  const page = h('section.sheet', {}, h('h1', {}, '搜索并选中指定的商品'), card([['先搜索', spec.query], ['要找的型号', spec.model], ['颜色', spec.color]]), h('form.searchbar', { onsubmit: e => { e.preventDefault(); query = input.value; load(1); } }, input, h('button#search-go.primary', {}, '搜索')), results);
  show(page);
})();
