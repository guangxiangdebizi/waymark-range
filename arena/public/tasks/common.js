// Shared by the tasks: a small element builder, sending an answer, moving on.
(() => {
  'use strict';
  const task = JSON.parse(document.getElementById('task-spec').textContent), root = document.getElementById('task'), started = ArenaRecorder.now();
  const { ui } = task;
  const t = (key, values) => ui[key].replace(/\{(\w+)\}/g, (_, name) => values[name]);
  /** h('button#id.cls', { onclick, disabled }, ...children) */
  function h(spec, props = {}, ...children) {
    const [, tag, id, cls] = /^([a-z0-9]+)(?:#([\w-]+))?((?:\.[\w-]+)*)$/.exec(spec), el = document.createElement(tag);
    if (id) el.id = id;
    if (cls) el.className = cls.slice(1).replaceAll('.', ' ');
    for (const [k, v] of Object.entries(props)) { if (v === undefined || v === false) continue; if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k in el && k !== 'list') el[k] = v; else el.setAttribute(k, v === true ? '' : v); }
    el.append(...children.flat().filter(c => c !== null && c !== undefined));
    return el;
  }
  const show = (...nodes) => root.replaceChildren(...nodes);
  const card = rows => h('dl.brief', {}, rows.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))));
  const post = async (url, body) => { const res = await fetch(ArenaRecorder.page.base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session: ArenaRecorder.page.session, kind: task.kind, rep: task.rep, ...body }) }); if (!res.ok) throw new Error(`server answered ${res.status}`); return res.json(); };
  let attempts = 0, sending = false;
  async function finish(answer) {
    if (sending) return;
    sending = true; attempts++;
    ArenaRecorder.step('submit', { attempt: attempts });
    try {
      const result = await post('/c/task', { answer, started_ms: started, ended_ms: ArenaRecorder.now(), attempts });
      ArenaRecorder.mark('result', { ok: result.ok });
      show(h('section.sheet.narrow', {}, h('h1', {}, result.ok ? ui.complete : ui.submitted), h('p#outcome', { 'data-ok': String(result.ok), role: 'status' }, result.ok ? ui.correct : t('wrong', { wrong: result.wrong })), h('a#next.button.primary', { href: `${ArenaRecorder.page.base}/start` }, ui.backToList)));
      await ArenaRecorder.flush();
    } catch (err) {
      sending = false;
      const box = document.getElementById('send-error') ?? h('p#send-error.notice', { role: 'alert' });
      box.textContent = ui.sendError;
      root.append(box);
    }
  }
  /** Follows one finger or the mouse from an element until it is let go. */
  function follow(el, { start, move, end }) {
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !e.isPrimary) return;
      const from = { x: e.clientX, y: e.clientY }, state = start(e);
      if (state === false) return;
      el.setPointerCapture(e.pointerId);
      const onMove = m => { if (m.pointerId === e.pointerId) move(m.clientX - from.x, m.clientY - from.y, m); };
      const onEnd = m => { if (m.pointerId !== e.pointerId) return; el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerup', onEnd); el.removeEventListener('pointercancel', onEnd); end(m.clientX - from.x, m.clientY - from.y, m); };
      el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onEnd); el.addEventListener('pointercancel', onEnd);
    });
  }
  window.ArenaTask = { ...task, t, h, show, card, post, finish, follow, step: ArenaRecorder.step, reveal: ArenaRecorder.reveal };
})();
