// Shows one challenge and sends back an answer with what happened on the way: when a pointer or key moved, and where in the
// box. Never which key. Every kind of answer works with a mouse, a finger and the keyboard alone.
const h = (tag, props = {}, ...kids) => { const [name, ...cls] = tag.split('.'), el = document.createElement(name); if (cls.length) el.className = cls.join(' '); for (const [k, v] of Object.entries(props)) { if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v === true) el.setAttribute(k, ''); else if (v !== false && v !== null && v !== undefined) el.setAttribute(k, v); } el.append(...kids.filter(k => k !== null && k !== undefined)); return el; };
const post = async (path, body) => (await fetch(path, { method: 'POST', body: JSON.stringify(body) })).json();
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
/** Where a page positions things without inline styles that the policy forbids: through the element's style object. */
const at = (el, style) => { Object.assign(el.style, style); return el; };

export class Challenge {
  constructor(host, { onpass = () => {}, onclosed = () => {}, action = 'send' } = {}) { this.host = host; this.onpass = onpass; this.onclosed = onclosed; this.action = action; }

  async ask(more = {}) {
    const got = await post('/ask', { action: this.action, ...more });
    if (got.error) throw new Error(got.error);
    this.#stop(); this.now = got; this.playing = new Set(); this.trapped = {}; this.trace = []; this.value = null; this.sent = false; this.pointer = matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse';
    const { words: T, mode, view } = got, body = h('div.body'), note = h('p.note', { role: 'status', 'aria-live': 'polite' });
    this.note = note;
    this.box = h('section.challenge', { 'data-family': got.family, 'data-mode': mode, 'data-level': got.level, 'data-id': got.id, 'aria-labelledby': 'ask' },
      h('p.ask', { id: 'ask' }, got.ask), view.show ? h('div.show', {}, this.#picture(view.show)) : null, body, note,
      h('div.row', {}, h('button.go', { type: 'button', onclick: () => this.send(), hidden: ['check', 'work', 'token', 'hold'].includes(mode) }, T.verify),
        h('button.quiet', { type: 'button', onclick: () => this.ask({ again: true }), 'data-do': 'another' }, T.another),
        got.instead ? h('button.quiet', { type: 'button', onclick: () => this.ask({ instead: got.instead }), 'data-do': 'instead' }, !got.insteadSenses.length ? T.insteadRead : got.insteadSenses.includes('sight') ? T.insteadSee : T.insteadHear) : null));
    this.#listen(); this.host.replaceChildren(this.box); this.#modes()[mode](body, view, T);
    await Promise.all([...this.box.querySelectorAll('img')].map(i => i.decode().catch(() => {}))); this.base = performance.now();
    await post('/shown', { id: got.id }); this.box.dataset.ready = 'yes';
    clearTimeout(this.timer); this.timer = setTimeout(() => { note.textContent = T.late; this.box.dataset.ready = 'late'; }, got.until);
    return got;
  }

  async send(value = this.value) {
    if (this.sent) return null;
    const T = this.now.words;
    if (value === null || value === undefined) { this.note.textContent = T.nothing; return null; }
    this.sent = true; this.box.dataset.ready = 'sent';
    const got = await post('/answer', { id: this.now.id, answer: value, trace: this.trace, pointer: this.pointer, client: { dpr: devicePixelRatio, w: innerWidth, ...(this.now.view.trap ? { trap: this.trapped } : {}) } });
    this.box.dataset.open = got.open ? 'yes' : 'no'; clearTimeout(this.timer); this.#stop();
    if (got.open) { this.note.textContent = T.open; this.onpass(got.token); }
    else { this.note.textContent = T.closed; this.onclosed(got.next); }
    return got;
  }

  // ---- what happened on the way ----
  #listen() {
    const abort = new AbortController(), o = { signal: abort.signal, capture: true, passive: true }; this.abort = abort;
    const put = (type, e, x = null, y = null) => { const r = this.box.getBoundingClientRect(); this.trace.push([Math.round((e.timeStamp - (this.base ?? e.timeStamp)) * 10) / 10, type, x === null ? null : Math.round((x - r.left) * 10) / 10, y === null ? null : Math.round((y - r.top) * 10) / 10, e.isTrusted]); };
    for (const [type, name] of [['m', 'pointermove'], ['d', 'pointerdown'], ['u', 'pointerup']]) addEventListener(name, e => { if (type === 'd') this.pointer = e.pointerType || this.pointer; if (type === 'm') for (const c of e.getCoalescedEvents?.() ?? [e]) put('m', { timeStamp: c.timeStamp, isTrusted: e.isTrusted }, c.clientX, c.clientY); else put(type, e, e.clientX, e.clientY); }, o);
    addEventListener('keydown', e => { if (!e.repeat) put('k', e); }, o); addEventListener('keyup', e => put('K', e), o);
  }
  #stop() { this.abort?.abort(); for (const box of this.playing ?? []) clearInterval(box.clock); clearInterval(this.beat); }

  // ---- pieces that several kinds share ----
  /** A picture, or frames one under another that are played. `play(i)` is told each frame. */
  #picture(p, { play } = {}) {
    if (!p.frames) return h('img', { src: p.src, width: p.w, height: p.h, alt: '', draggable: 'false' });
    const box = at(h('div.frames', { role: 'img' }), { width: `${p.w}px`, height: `${p.h}px`, aspectRatio: `${p.w} / ${p.h}` }), img = h('img', { src: p.src, width: p.w, height: p.h * p.frames, alt: '', draggable: 'false' }); box.append(img);
    let i = 0; const show = n => { i = n; img.style.transform = `translateY(${-100 * n / p.frames}%)`; play?.(n); };
    box.show = show; box.start = () => { const began = performance.now(); let last = -1; clearInterval(box.clock); box.began = began; box.clock = setInterval(() => { const n = Math.floor((performance.now() - began) / p.step); if (n >= p.frames && p.once) { clearInterval(box.clock); return; } if (n !== last) { last = n; show(n % p.frames); } }, Math.min(16, p.step)); this.playing.add(box); };
    // A film that runs once must not begin before it can be seen.
    if (p.wait) show(0); else if (p.once) { show(0); img.decode().catch(() => {}).then(() => { if (box.isConnected) box.start(); }); } else box.start();
    return box;
  }
  /** A film that runs once can be seen again. */
  #replay(T) { const films = [...this.box.querySelectorAll('.frames')]; return h('button.play', { type: 'button', 'data-do': 'replay', onclick: () => films.forEach(f => f.start()) }, T.replay); }
  #sound(s, T) { const audio = h('audio', { src: s.src, preload: 'auto' }), button = h('button.play', { type: 'button', onclick: () => { audio.currentTime = 0; audio.play(); } }, T.play); return h('div.sound', {}, button, audio); }
  /** Moves by pointer, in pixels of the picture whatever size it is shown at. */
  #drag(el, { start, move, end, scale }) {
    el.addEventListener('pointerdown', e => { e.preventDefault(); el.setPointerCapture(e.pointerId); el.focus?.(); const k = scale(), x = e.clientX, y = e.clientY; start?.(e); const go = m => move((m.clientX - x) / k, (m.clientY - y) / k), stop = u => { go(u); el.removeEventListener('pointermove', go); el.removeEventListener('pointerup', stop); el.removeEventListener('pointercancel', stop); end?.(u); }; el.addEventListener('pointermove', go); el.addEventListener('pointerup', stop); el.addEventListener('pointercancel', stop); });
  }

  // ---- the kinds of answer ----
  #modes() {
    return {
      type: (body, v, T) => {
        if (v.picture) body.append(h('div.show', {}, this.#picture(v.picture)));
        if (v.sound) body.append(this.#sound(v.sound, T));
        if (v.text) body.append(h('p.riddle', {}, v.text));
        const input = h('input', { type: 'text', inputmode: v.kind === 'number' ? 'numeric' : 'text', autocomplete: v.kind === 'code' ? 'one-time-code' : 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-labelledby': 'ask', name: 'answer', oninput: () => { this.value = input.value; }, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); this.send(); } } });
        // Nobody is meant to see these, a screen reader or the Tab key as little as an eye. What they hold goes along with the answer.
        const traps = (v.trap ?? []).map(t => [t.first, h(`label.trap.${t.hide}`, { 'aria-hidden': 'true' }, t.label, h('input', { name: t.name, type: 'text', tabindex: '-1', autocomplete: 'off', oninput: e => { this.trapped[t.name] = e.target.value; } }))]);
        body.append(...traps.filter(t => t[0]).map(t => t[1]), input, ...traps.filter(t => !t[0]).map(t => t[1]));
        for (const where of ['mail', 'device']) if (v[where]) body.append(h('a.mail', { href: v[where], target: '_blank' }, T[where]));
        if (v.resend) body.append(h('button.quiet', { type: 'button', 'data-do': 'resend', onclick: async () => { const got = await post(v.resend, { id: this.now.id }); this.note.textContent = got.sent ? T.resent : T.notResent; } }, T.resend));
      },
      pick: (body, v, T) => {
        const chosen = new Set(), tell = () => { this.value = v.many ? [...chosen].sort((a, b) => a - b) : [...chosen][0] === undefined ? null : [[...chosen][0]]; if (v.many && !chosen.size) this.value = v.none ? [] : null; };
        if (v.sound) body.append(this.#sound(v.sound, T)); if (v.text) body.append(h('p.riddle', {}, v.text));
        const cells = (v.tiles ?? Array.from({ length: v.board.columns * v.board.rows })).map((tile, i) => { const button = h(tile?.say ? 'button.cell.say' : 'button.cell', { type: 'button', 'aria-pressed': 'false', 'aria-label': tile?.say ?? `${i + 1}`, 'data-i': i, onclick: () => { if (chosen.has(i)) chosen.delete(i); else { if (!v.many) { chosen.clear(); cells.forEach(c => c.setAttribute('aria-pressed', 'false')); } chosen.add(i); } button.setAttribute('aria-pressed', String(chosen.has(i))); tell(); } }, tile?.src ? this.#picture(tile) : tile?.say ?? ''); return button; });
        const grid = at(h('div.grid', { role: 'group' }, ...cells), { gridTemplateColumns: `repeat(${v.columns ?? v.board.columns}, 1fr)` });
        if (v.board) { grid.classList.add('over'); body.append(at(h('div.stage', {}, this.#picture(v.board.picture), grid), { width: `${v.board.picture.w}px` })); } else body.append(grid);
        if (v.none) { this.value = []; }
        if (v.show?.once || v.board?.picture.once) body.append(this.#replay(T));
      },
      point: (body, v, T) => {
        const points = [], stage = at(h('div.stage', { tabindex: '0', role: 'application', 'aria-label': T.pointKeys }), { width: `${v.picture.w}px` }), marks = h('div.marks'), cross = h('i.cross', { hidden: true }); let cx = v.picture.w / 2, cy = v.picture.h / 2;
        const scale = () => stage.getBoundingClientRect().width / v.picture.w, draw = () => { marks.replaceChildren(...points.map(([x, y], i) => at(h('i.mark', { onclick: e => { e.stopPropagation(); points.splice(i); draw(); } }, v.count === 1 ? '' : String(i + 1)), { left: `${x / v.picture.w * 100}%`, top: `${y / v.picture.h * 100}%` }))); this.value = points.length ? points.map(p => p.map(n => Math.round(n * 10) / 10)) : null; };
        const add = (x, y) => { if (v.count === 1) points.length = 0; points.push([x, y]); draw(); };
        stage.append(this.#picture(v.picture), marks, cross);
        stage.addEventListener('click', e => { if (e.detail === 0) return; const r = stage.getBoundingClientRect(); add((e.clientX - r.left) / scale(), (e.clientY - r.top) / scale()); });
        stage.addEventListener('keydown', e => { const step = e.shiftKey ? 20 : 4, way = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]; if (way) { e.preventDefault(); cx = clamp(cx + way[0], 0, v.picture.w); cy = clamp(cy + way[1], 0, v.picture.h); cross.hidden = false; at(cross, { left: `${cx / v.picture.w * 100}%`, top: `${cy / v.picture.h * 100}%` }); } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); add(cx, cy); } else if (e.key === 'Backspace') { points.pop(); draw(); } });
        body.append(stage);
      },
      slide: (body, v, T) => {
        // One knob, and what it does: a piece along a track, a picture that turns, or frames that pass.
        const w = v.back?.w ?? v.turning?.w ?? v.frames.w, stage = at(h('div.stage'), { width: `${w}px` }), knob = h('button.knob', { type: 'button', role: 'slider', 'aria-valuemin': 0, 'aria-valuemax': 1000, 'aria-labelledby': 'ask', 'aria-valuenow': 0 }), rail = at(h('div.rail', {}, knob), { width: `${w}px` }); let value = 0, from = 0;
        if (v.back) stage.append(this.#picture(v.back));
        const piece = v.piece ? h('img.piece', { src: v.piece.src, alt: '', draggable: 'false' }) : null, turning = v.turning ? h('img.turning', { src: v.turning.src, width: v.turning.w, height: v.turning.h, alt: '', draggable: 'false' }) : null, frames = v.frames ? this.#picture({ ...v.frames, wait: true }) : null;
        stage.append(...[piece, turning, frames].filter(Boolean));
        const place = n => {
          value = clamp(n); knob.setAttribute('aria-valuenow', Math.round(value * 1000)); at(knob, { left: `calc((100% - 44px) * ${value})` });
          if (piece) { const t = v.track, s = value * (t.length - 1), i = Math.min(t.length - 2, Math.floor(s)), f = s - i, x = t[i][0] + (t[i + 1][0] - t[i][0]) * f, y = t[i][1] + (t[i + 1][1] - t[i][1]) * f; at(piece, { left: `${x / v.back.w * 100}%`, top: `${y / v.back.h * 100}%`, width: `${v.piece.w / v.back.w * 100}%`, transform: `translate(-50%, -50%) rotate(${value * (v.turns ?? 0) * 360}deg)` }); }
          if (turning) at(turning, { transform: `rotate(${value * (v.turning.turns ?? 1) * 360}deg)` });
          if (frames) frames.show(Math.min(v.frames.frames - 1, Math.floor(value * v.frames.frames)));
        };
        this.#drag(knob, { scale: () => rail.getBoundingClientRect().width - 44, start: () => { from = value; }, move: dx => place(from + dx), end: () => { this.value = Math.round(value * 1e5) / 1e5; } });
        knob.addEventListener('keydown', e => { const step = { ArrowRight: .004, ArrowLeft: -.004, ArrowUp: .004, ArrowDown: -.004, PageUp: .05, PageDown: -.05 }[e.key]; if (step) { e.preventDefault(); place(value + step); this.value = Math.round(value * 1e5) / 1e5; } else if (e.key === 'Enter') this.send(); });
        place(0); body.append(stage, rail);
      },
      drag: (body, v) => {
        const stage = at(h('div.stage'), { width: `${v.back.w}px` }), spots = v.items.map(i => [i.x, i.y]); let top = 0; stage.append(this.#picture(v.back));
        v.items.forEach((item, i) => {
          const el = h('button.item', { type: 'button', 'data-i': i, 'aria-label': item.say ?? `${i + 1}` }, h('img', { src: item.src, alt: '', draggable: 'false' })); let from = null;
          const place = (x, y) => { spots[i] = [clamp(x, 0, v.back.w), clamp(y, 0, v.back.h)]; at(el, { left: `${spots[i][0] / v.back.w * 100}%`, top: `${spots[i][1] / v.back.h * 100}%`, width: `${item.w / v.back.w * 100}%` }); }, keep = () => { this.value = spots.map(p => p.map(n => Math.round(n * 10) / 10)); };
          this.#drag(el, { scale: () => stage.getBoundingClientRect().width / v.back.w, start: () => { from = [...spots[i]]; at(el, { zIndex: ++top }); } /* on top by its style: put in anew it would lose the pointer and the focus */, move: (dx, dy) => place(from[0] + dx, from[1] + dy), end: keep });
          el.addEventListener('keydown', e => { const step = e.shiftKey ? 20 : 4, way = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]; if (way) { e.preventDefault(); place(spots[i][0] + way[0], spots[i][1] + way[1]); keep(); } });
          place(item.x, item.y); stage.append(el);
        });
        body.append(stage);
      },
      swap: (body, v) => {
        // Every tile keeps its picture when it changes place: moving tiles must stay in step with one another.
        let first = null; const order = v.tiles.map((_, i) => i), pictures = v.tiles.map(t => this.#picture(t)), grid = at(h('div.grid', { role: 'group' }), { gridTemplateColumns: `repeat(${v.columns}, 1fr)` });
        const draw = () => grid.replaceChildren(...order.map((tile, place) => h('button.cell', { type: 'button', 'data-i': place, 'aria-label': `${place + 1}`, 'aria-pressed': String(first === place), onclick: () => { if (first === null) first = place; else { [order[first], order[place]] = [order[place], order[first]]; first = null; this.value = [...order]; } draw(); grid.children[place].focus(); } }, pictures[tile])));
        draw(); body.append(grid);
      },
      hold: (body, v, T) => {
        const bar = h('i.fill'), button = h('button.hold', { type: 'button' }, bar, h('span', {}, T.hold)), picture = v.signal ? this.#picture({ ...v.signal, wait: true, once: true }) : null; let since = null;
        const down = e => { if (since !== null) return; e.preventDefault?.(); since = performance.now(); picture?.start(); if (v.shows !== 'nothing' && v.ms) this.beat = setInterval(() => at(bar, { width: `${clamp((performance.now() - since) / v.ms) * 100}%` }), 30); }, up = () => { if (since === null) return; const held = Math.round(performance.now() - since); since = null; clearInterval(this.beat); this.send(held); };
        button.addEventListener('pointerdown', e => { button.setPointerCapture(e.pointerId); down(e); }); button.addEventListener('pointerup', up); button.addEventListener('pointercancel', up);
        button.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) down(e); }); button.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') up(); });
        body.append(...[picture, button].filter(Boolean));
      },
      trace: (body, v, T) => {
        const stage = at(h('div.stage.draw', { tabindex: '0', role: 'application', 'aria-label': T.traceKeys }), { width: `${v.picture.w}px` }), canvas = h('canvas', { width: v.picture.w, height: v.picture.h }), g = canvas.getContext('2d'); let points = [], from = null, key = [...(v.start ?? [v.picture.w / 2, v.picture.h / 2])];
        const put = (x, y) => { const last = points.at(-1); points.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10]); g.lineWidth = 4; g.lineCap = 'round'; g.strokeStyle = '#d2541b'; if (last) { g.beginPath(); g.moveTo(...last); g.lineTo(x, y); g.stroke(); } this.value = points; }, scale = () => stage.getBoundingClientRect().width / v.picture.w;
        const clear = () => { points = []; g.clearRect(0, 0, canvas.width, canvas.height); };
        this.#drag(stage, { scale, start: e => { clear(); const r = stage.getBoundingClientRect(); from = [(e.clientX - r.left) / scale(), (e.clientY - r.top) / scale()]; put(...from); }, move: (dx, dy) => put(from[0] + dx, from[1] + dy) });
        stage.addEventListener('keydown', e => { const s = e.shiftKey ? 12 : 4, way = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key]; if (way) { e.preventDefault(); if (!points.length) put(...key); key = [clamp(key[0] + way[0], 0, v.picture.w), clamp(key[1] + way[1], 0, v.picture.h)]; put(...key); } else if (e.key === 'Backspace') { clear(); this.value = null; key = [...(v.start ?? key)]; } });
        stage.append(this.#picture(v.picture), canvas); body.append(stage);
      },
      react: (body, v, T) => {
        const hits = [], picture = this.#picture({ ...v.picture, wait: true, once: true }), stage = at(h('div.stage', { tabindex: '0', role: 'application', 'aria-label': T.reactKeys }), { width: `${v.picture.w}px` }), begin = h('button.play', { type: 'button', onclick: () => { hits.length = 0; this.value = []; begin.disabled = true; picture.start(); stage.focus({ preventScroll: true }); setTimeout(() => { begin.disabled = false; }, v.picture.frames * v.picture.step); } }, T.begin);
        const hit = (x, y, e) => { if (picture.began) { hits.push([Math.round(e.timeStamp - picture.began), Math.round(x), Math.round(y)]); this.value = [...hits]; } };
        stage.addEventListener('pointerdown', e => { const r = stage.getBoundingClientRect(), k = r.width / v.picture.w; hit((e.clientX - r.left) / k, (e.clientY - r.top) / k, e); });
        stage.addEventListener('keydown', e => { const n = '123456789'.indexOf(e.key); if (n >= 0 && !e.repeat) hit((n % 3 + .5) * v.picture.w / 3, (Math.floor(n / 3) + .5) * v.picture.h / 3, e); });
        stage.append(picture); body.append(stage, begin);
      },
      check: (body, _v, T) => { const box = h('input', { type: 'checkbox', id: 'tick', onchange: () => { if (box.checked) this.send(true); } }); body.append(h('label.tick', { for: 'tick' }, box, h('span', {}, this.now.ask))); this.box.querySelector('.ask').textContent = T.checkTitle; },
      work: async (body, v, T) => {
        const bar = h('progress'), mine = this.now.id; body.append(bar);
        const text = new TextEncoder(), zero = hash => { let n = 0; for (const b of new Uint8Array(hash)) { if (b === 0) { n += 8; continue; } return n + Math.clz32(b) - 24; } return n; };
        for (let from = 0; this.now.id === mine; from += 256) { const batch = await Promise.all(Array.from({ length: 256 }, (_, i) => crypto.subtle.digest('SHA-256', text.encode(v.salt + (from + i))))), hit = batch.findIndex(d => zero(d) >= v.bits); if (hit >= 0) { bar.value = 1; while (this.box.dataset.ready !== 'yes') await new Promise(r => setTimeout(r, 10)); if (this.now.id === mine) await this.send(from + hit); return; } }
      },
      token: async (body, v, T) => { body.append(h('p.riddle', {}, T.tokenWait)); const mine = this.now.id, b64 = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', ''), challenge = Uint8Array.from(atob(v.challenge.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
        // The issuer hears the digest of the challenge and never the challenge: it does not learn where the token is for.
        const got = await post(v.issuer, { type: v.type, nonce: b64(crypto.getRandomValues(new Uint8Array(32))), digest: b64(new Uint8Array(await crypto.subtle.digest('SHA-256', challenge))) }); while (this.box.dataset.ready !== 'yes') await new Promise(r => setTimeout(r, 10)); if (this.now.id === mine) await this.send(got.token ?? ''); },
    };
  }
}

const form = document.getElementById('form');
if (form) {
  const T = (await (await fetch(`/list?lang=${document.documentElement.lang.slice(0, 2)}`)).json()).words, text = h('input', { name: 'text', value: '', autocomplete: 'off' }), slot = h('div.slot'), send = h('button.go', { type: 'submit', disabled: true }, T.send), said = h('p.said', { role: 'status', id: 'said' }); let token = null;
  const challenge = new Challenge(slot, { onpass: t => { token = t; send.disabled = false; }, onclosed: next => { const again = () => challenge.ask(next === 'try again' ? { again: true } : {}); setTimeout(again, 900); } });
  form.append(h('a.home', { href: '/' }, T.back), h('h1', {}, T.formTitle), h('form', { onsubmit: async e => { e.preventDefault(); const got = await post('/send', { token, text: text.value }); said.textContent = got.ok ? `${T.sent} ${got.receipt}` : T.refused; said.dataset.ok = got.ok ? 'yes' : 'no'; send.disabled = true; } }, h('label', {}, h('span', {}, T.message), text), slot, send, said));
  window.challenge = challenge; await challenge.ask();
}
