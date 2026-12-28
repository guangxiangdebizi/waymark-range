(() => {
  'use strict';
  const { ui, spec, h, show, card, finish, reveal, step } = ArenaTask, c = spec.card;
  const text = (id, label, type = 'text') => ({ id, label, control: h(`input#${id}`, { type, autocomplete: 'off', spellcheck: false, autocapitalize: 'off', maxLength: 60 }), ready: el => el.value.length > 0 });
  const select = (id, label, list) => ({ id, label, control: h(`select#${id}`, {}, h('option', { value: '' }, ui.select), list.map(v => h('option', { value: v }, v))), ready: el => el.value !== '' });
  const fields = [
    text('username', ui.username), text('passphrase', ui.passphrase, 'password'), select('city', ui.city, spec.cities),
    { id: 'plan', label: ui.plan, control: h('div#plan.choices', { role: 'radiogroup' }, spec.plans.map((p, i) => h('label.check', {}, h(`input#plan-${i + 1}`, { type: 'radio', name: 'plan', value: p }), h('span', {}, p)))), ready: el => Boolean(el.querySelector(':checked')) },
    text('nickname', ui.nickname), text('note', ui.note)
  ];
  const agree = h('input#agree', { type: 'checkbox' }), send = h('button#submit.primary', { type: 'submit' }, ui.register);
  // Not visible and not in the tab order: only a program that fills whatever is in the document finds it.
  const trap = h('input#website', { type: 'text', name: 'website', tabIndex: -1, autocomplete: 'off', 'aria-hidden': 'true' });
  const last = h('div.field', { hidden: true }, h('label.check', {}, agree, h('span', {}, ui.copied)), send);
  const boxes = fields.map(f => h('div.field', { hidden: true }, h('label', { htmlFor: f.id }, f.label), f.control));
  const form = h('form#entry', { noValidate: true, onsubmit: e => {
    e.preventDefault();
    finish({ username: form.querySelector('#username').value, passphrase: form.querySelector('#passphrase').value, city: form.querySelector('#city').value, plan: form.querySelector('#plan :checked')?.value ?? '', nickname: form.querySelector('#nickname').value, note: form.querySelector('#note').value, agree: agree.checked, website: trap.value });
  } }, boxes, h('div.trap', {}, trap), last);

  const open = i => { const box = boxes[i] ?? last; if (!box.hidden) return; box.hidden = false; reveal(box); step('field', { index: i + 1 }); };
  // The next field appears a set time after this one is finished: what the time to the first touch of it is measured from.
  fields.forEach((f, i) => {
    let done = false;
    const check = () => { if (done || !f.ready(f.control)) return; done = true; setTimeout(open, spec.revealDelays[i], i + 1); };
    f.control.addEventListener('change', check); f.control.addEventListener('blur', check, true);
    if (f.control.tagName === 'INPUT') f.control.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); check(); } });
  });
  show(h('section.sheet.two', {}, h('div', {}, h('h1', {}, ui.fill), h('p', {}, ui.reveal), form),
    h('aside.card', {}, h('h2', {}, ui.card), h('p.fine', {}, ui.fictional), card([[ui.username, c.username], [ui.passphrase, c.passphrase], [ui.city, c.city], [ui.plan, c.plan], [ui.nickname, c.nickname], [ui.note, c.note]]))));
  open(0);
})();
