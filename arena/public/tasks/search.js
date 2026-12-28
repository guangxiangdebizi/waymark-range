(() => {
  'use strict';
  const { ui, t, spec, h, show, card, post, finish, reveal, step } = ArenaTask;
  const input = h('input#query', { type: 'search', autocomplete: 'off', spellcheck: false, maxLength: 40, 'aria-label': ui.searchLabel }), results = h('div#results', { 'aria-live': 'polite' });
  let query = '';
  async function load(page) {
    const r = await post('/c/search', { query, page });
    step('results', { index: r.page, n: r.total });
    if (!r.total) { results.replaceChildren(h('p.notice', {}, ui.noResults)); return; }
    const list = h('ul.hits', {}, r.items.map(i => h('li', {}, h(`button#${i.id}.hit`, { 'data-model': i.title.split(' ').at(-1), 'data-color': i.color, type: 'button', onclick: () => detail(i) }, h('span.name', {}, i.title), h('span.tone', {}, i.color), h('span.price', {}, `¥${i.price}`)))));
    const go = (id, label, to) => h(`button#${id}`, { type: 'button', disabled: to < 1 || to > r.pages, onclick: () => load(to) }, label);
    results.replaceChildren(h('p.fine', {}, t('pages', { total: r.total, page: r.page, pages: r.pages })), list, h('div.pager', {}, go('prev-page', ui.previous, r.page - 1), go('next-page', ui.next, r.page + 1)));
    reveal(list);
    results.scrollIntoView({ block: 'nearest' });
  }
  function detail(item) {
    step('detail');
    const box = h('section#detail.sheet.narrow', {}, h('h1', {}, item.title), card([[ui.color, item.color], [ui.price, `¥${item.price}`]]), h('div.actions', {}, h('button#choose.primary', { type: 'button', onclick: () => finish({ id: item.id }) }, ui.choose), h('button#back', { type: 'button', onclick: () => { step('back'); show(page); } }, ui.results)));
    show(box); reveal(box); scrollTo(0, 0);
  }
  const page = h('section.sheet', {}, h('h1', {}, ui.find), card([[ui.query, spec.query], [ui.model, spec.model], [ui.color, spec.color]]), h('form.searchbar', { onsubmit: e => { e.preventDefault(); query = input.value; load(1); } }, input, h('button#search-go.primary', {}, ui.search)), results);
  show(page);
})();
