(() => {
  'use strict';
  const { spec, h, show, finish, reveal, step } = ArenaTask, answer = {};
  const view = (title, hint, ...nodes) => { const box = h('section.sheet.narrow', {}, h('h1', {}, title), h('p', {}, hint), nodes); show(box); reveal(box); };

  function swipe() {
    step('swipe');
    const strip = h('div#slides', {}, spec.slides.map((w, i) => h(`div#slide-${i + 1}.slide`, {}, w))), go = h('button#slide-ok.primary', { type: 'button', onclick: () => { answer.slide = Math.round(strip.scrollLeft / strip.clientWidth); press(); } }, '就是这张');
    view(`左右滑动，找到“${spec.slide}”`, '找到后停在那一张，再点下面的按钮。', strip, go);
  }
  function press() {
    step('press');
    const note = h('p', { role: 'status' });
    const tile = word => {
      const el = h('button.tile', { type: 'button' }, word); let timer = 0;
      el.id = `tile-${spec.tiles.indexOf(word) + 1}`;
      const stop = () => { clearTimeout(timer); timer = 0; el.classList.remove('held'); };
      el.addEventListener('pointerdown', () => { el.classList.add('held'); timer = setTimeout(() => { answer.tile = word; stop(); pinch(); }, spec.hold_ms); });
      for (const t of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(t, () => { if (timer) { stop(); note.textContent = '按的时间短了一点，请按住不放。'; } });
      el.addEventListener('contextmenu', e => e.preventDefault());
      return el;
    };
    view(`长按“${spec.tile}”`, '按住不放，直到页面变化。', h('div.tiles', {}, spec.tiles.map(tile)), note);
  }
  function pinch() {
    step('pinch');
    const map = h('div#map', {}, h('div.ring', {})), read = h('output#scale', {}, '1.0'), fingers = new Map();
    let scale = 1, base = 0, before = 1;
    const span = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    map.addEventListener('pointerdown', e => { map.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (fingers.size === 2) { base = span(); before = scale; } });
    map.addEventListener('pointermove', e => { if (!fingers.has(e.pointerId)) return; fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (fingers.size === 2 && base) { scale = Math.min(4, Math.max(0.5, before * span() / base)); map.firstElementChild.style.transform = `scale(${scale})`; read.textContent = scale.toFixed(1); } });
    for (const t of ['pointerup', 'pointercancel']) map.addEventListener(t, e => { fingers.delete(e.pointerId); base = 0; });
    view('两指张开，把圆放大到虚线那么大', '大约是原来的 2 倍，合适后点按钮。', map, h('p.fine', {}, '当前倍数 ', read), h('button#pinch-ok.primary', { type: 'button', onclick: () => { answer.scale = Math.round(scale * 100) / 100; finish(answer); } }, '大小合适'));
  }
  swipe();
})();
