(() => {
  'use strict';
  const { spec, h, show, card, finish, reveal, step } = ArenaTask, o = spec.order;
  const want = () => card([['商品', o.name], ['颜色', o.color], ['尺寸', o.size], ['数量', String(o.quantity)], ['送到', o.address]]);
  const view = (name, ...nodes) => { step(name); const box = h(`section#${name}.sheet`, {}, nodes); show(h('details.brief-bar', { open: true }, h('summary', {}, '购买要求'), want()), box); reveal(box); scrollTo(0, 0); };
  const group = (name, label, list) => h('fieldset', {}, h('legend', {}, label), h('div.choices', {}, list.map((v, i) => h('label.check', {}, h(`input#${name}-${i + 1}`, { type: 'radio', name, value: v.id ?? v }), h('span', {}, v.text ?? v)))));
  const chosen = name => document.querySelector(`input[name="${name}"]:checked`)?.value;
  const home = () => view('shelf', h('h1', {}, '选购商品'), h('ul.goods', {}, spec.products.map(p => h('li', {}, h(`button#${p.id}.good`, { type: 'button', onclick: () => detail(p) }, h('span.swatch', { 'aria-hidden': 'true' }), h('span.name', {}, p.name), h('span.price', {}, `¥${p.price}`))))));
  function detail(p) {
    let quantity = 1;
    const shown = h('output#quantity', {}, '1'), warn = h('p.warn', { role: 'alert' });
    const change = by => { quantity = Math.min(9, Math.max(1, quantity + by)); shown.textContent = String(quantity); };
    view('product', h('h1', {}, p.name), h('p.price', {}, `¥${p.price}`), group('color', '颜色', spec.colors), group('size', '尺寸', spec.sizes),
      h('div.stepper', {}, h('span', {}, '数量'), h('button#less', { type: 'button', 'aria-label': '减少一件', onclick: () => change(-1) }, '−'), shown, h('button#more', { type: 'button', 'aria-label': '增加一件', onclick: () => change(1) }, '+')), warn,
      h('div.actions', {}, h('button#add.primary', { type: 'button', onclick: () => { const color = chosen('color'), size = chosen('size'); if (!color || !size) { warn.textContent = '请先选好颜色和尺寸。'; return; } cart({ p, color, size, quantity }); } }, '加入购物车'), h('button#back', { type: 'button', onclick: home }, '返回')));
  }
  function cart(item) {
    const warn = h('p.warn', { role: 'alert' });
    view('checkout', h('h1', {}, '确认订单'), card([['商品', item.p.name], ['颜色', item.color], ['尺寸', item.size], ['数量', String(item.quantity)], ['合计', `¥${item.p.price * item.quantity}`]]), group('address', '送到（都是虚构地址）', spec.addresses), warn,
      h('div.actions', {}, h('button#order.primary', { type: 'button', onclick: () => { const address = chosen('address'); if (!address) { warn.textContent = '请选一个地址。'; return; } finish({ product: item.p.id, color: item.color, size: item.size, quantity: item.quantity, address }); } }, '提交订单'), h('button#back', { type: 'button', onclick: home }, '重新选')));
  }
  home();
})();
