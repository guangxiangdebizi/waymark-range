(() => {
  'use strict';
  const { spec, h, show, finish, follow, reveal, step } = ArenaTask, values = [];
  let tries = 0;
  function round(i) {
    const target = spec.targets[i], knob = h('button#knob', { type: 'button', 'aria-label': '滑块' }), slot = h('span.slot', { 'aria-hidden': 'true' }), track = h('div#track', {}, slot, knob), note = h('p#slider-note', { role: 'status' }, '按住滑块，拖到虚线框里再松开。');
    let at = 0, from = 0;
    const place = v => { at = Math.min(100, Math.max(0, v)); knob.style.left = `calc((100% - 44px) * ${at / 100})`; };
    slot.style.left = `calc((100% - 44px) * ${target / 100})`;
    follow(knob, {
      start: () => { from = at; knob.classList.add('held'); },
      move: dx => place(from + dx / (track.clientWidth - 44) * 100),
      end: () => {
        knob.classList.remove('held'); tries++;
        const value = Math.round(at * 10) / 10;
        step('release', { index: i + 1, attempt: tries, value });
        if (Math.abs(value - target) <= spec.tolerance) { values.push(value); if (i + 1 < spec.targets.length) round(i + 1); else finish({ values }); } else { place(0); note.textContent = '没有对准，滑块已回到起点，请再试一次。'; }
      }
    });
    const box = h('section.sheet.narrow', {}, h('h1', {}, `对准虚线框，第 ${i + 1} 次，共 ${spec.targets.length} 次`), track, note);
    show(box); reveal(box);
  }
  round(0);
})();
