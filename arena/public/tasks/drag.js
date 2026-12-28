(() => {
  'use strict';
  const { ui, spec, h, show, finish, follow, reveal, step } = ArenaTask, where = {};
  const bins = spec.bins.map((name, i) => { const el = h(`div#bin-${i + 1}.bin`, {}, h('h2', {}, name)); el.dataset.arenaBin = name; return el; });
  const done = h('button#submit.primary', { type: 'button', disabled: true, onclick: () => finish(where) }, ui.sorted);
  const pile = h('div#pile.pile', {});
  const cards = spec.cards.map(c => {
    const el = h(`div#${c.id}.token`, {}, c.word);
    const under = (x, y) => bins.find(b => { const r = b.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
    follow(el, {
      start: () => { el.classList.add('held'); },
      move: (dx, dy, e) => { el.style.transform = `translate(${dx}px, ${dy}px)`; const over = under(e.clientX, e.clientY); for (const b of bins) b.classList.toggle('over', b === over); },
      end: (_dx, _dy, e) => {
        const bin = under(e.clientX, e.clientY);
        el.classList.remove('held'); el.style.transform = ''; for (const b of bins) b.classList.remove('over');
        step('drop', { index: spec.cards.indexOf(c) + 1, ok: Boolean(bin) });
        if (!bin) return;
        bin.append(el); where[c.id] = bin.dataset.arenaBin; done.disabled = Object.keys(where).length < spec.cards.length;
      }
    });
    return el;
  });
  pile.append(...cards);
  const box = h('section.sheet', {}, h('h1', {}, ui.sort), pile, h('div.bins', {}, bins), done);
  show(box); reveal(box);
})();
