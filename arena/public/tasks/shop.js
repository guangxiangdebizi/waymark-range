(() => {
  'use strict';
  const { ui, spec, h, show, card, finish, reveal, step } = ArenaTask, o = spec.order;
  const want = () => card([[ui.item, o.name], [ui.color, o.color], [ui.size, o.size], [ui.quantity, String(o.quantity)], [ui.address, o.address]]);
  const view = (name, ...nodes) => { step(name); const box = h(`section#${name}.sheet`, {}, nodes); show(h('details.brief-bar', { open: true }, h('summary', {}, ui.order), want()), box); reveal(box); scrollTo(0, 0); };
  const group = (name, label, list) => h('fieldset', {}, h('legend', {}, label), h('div.choices', {}, list.map((v, i) => h('label.check', {}, h(`input#${name}-${i + 1}`, { type: 'radio', name, value: v.id ?? v }), h('span', {}, v.text ?? v)))));
  const chosen = name => document.querySelector(`input[name="${name}"]:checked`)?.value;
  const home = () => view('shelf', h('h1', {}, ui.browse), h('ul.goods', {}, spec.products.map(p => h('li', {}, h(`button#${p.id}.good`, { type: 'button', onclick: () => detail(p) }, h('span.swatch', { 'aria-hidden': 'true' }), h('span.name', {}, p.name), h('span.price', {}, `¥${p.price}`))))));
  function detail(p) {
    let quantity = 1;
    const shown = h('output#quantity', {}, '1'), warn = h('p.warn', { role: 'alert' });
    const change = by => { quantity = Math.min(9, Math.max(1, quantity + by)); shown.textContent = String(quantity); };
    view('product', h('h1', {}, p.name), h('p.price', {}, `¥${p.price}`), group('color', ui.color, spec.colors), group('size', ui.size, spec.sizes),
      h('div.stepper', {}, h('span', {}, ui.quantity), h('button#less', { type: 'button', 'aria-label': ui.less, onclick: () => change(-1) }, '−'), shown, h('button#more', { type: 'button', 'aria-label': ui.more, onclick: () => change(1) }, '+')), warn,
      h('div.actions', {}, h('button#add.primary', { type: 'button', onclick: () => { const color = chosen('color'), size = chosen('size'); if (!color || !size) { warn.textContent = ui.chooseOptions; return; } cart({ p, color, size, quantity }); } }, ui.add), h('button#back', { type: 'button', onclick: home }, ui.back)));
  }
  function cart(item) {
    const warn = h('p.warn', { role: 'alert' });
    view('checkout', h('h1', {}, ui.checkout), card([[ui.item, item.p.name], [ui.color, item.color], [ui.size, item.size], [ui.quantity, String(item.quantity)], [ui.total, `¥${item.p.price * item.quantity}`]]), group('address', ui.destination, spec.addresses), warn,
      h('div.actions', {}, h('button#order.primary', { type: 'button', onclick: () => { const address = chosen('address'); if (!address) { warn.textContent = ui.chooseAddress; return; } finish({ product: item.p.id, color: item.color, size: item.size, quantity: item.quantity, address }); } }, ui.submitOrder), h('button#back', { type: 'button', onclick: home }, ui.restart)));
  }
  home();
})();
