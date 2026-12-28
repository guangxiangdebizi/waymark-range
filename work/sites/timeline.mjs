import { T, t } from '../src/i18n.mjs';
import { esc } from '../src/server.mjs';

export const changes = {
  unchanged: T.timelineUnchanged, repriced: T.timelineRepriced,
  revised: T.timelineRevised, depleted: T.timelineDepleted,
};

const head = `<style>
*{box-sizing:border-box}
body{background:#f1f3f6;color:#182b40;font-size:1rem;line-height:1.55;overflow-wrap:anywhere}
header,main{max-width:46rem}
header{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.7rem;
  padding-block:clamp(1.1rem,4vw,2.25rem)}
header strong{display:flex;align-items:center;gap:.65rem;font-size:1.15rem}
header svg{flex-shrink:0}
article{background:white;padding:clamp(1rem,4vw,2rem);border:1px solid #ced7df;border-radius:.85rem;
  box-shadow:0 .3rem 1rem #2131470a;margin-bottom:2rem}
h1,h2,p,dl,dd{margin:0}
h1{font-size:clamp(1.5rem,5vw,2.1rem);line-height:1.2;letter-spacing:-.03em}
h2{font-size:1rem;font-weight:650;border-bottom:1px solid #c8d3dd;padding-bottom:.55rem;margin-bottom:.65rem}
p{margin-top:1rem;color:#334f6d}
dt,small{font-size:.9rem;color:#4a5e73}
dd{font-variant-numeric:tabular-nums;font-weight:650}
.compare{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:.75rem;margin-top:1.25rem}
section{background:#f3f6f9;padding:1rem;border-radius:.5rem}
section:last-child{background:#e4f2fd}
dl div{display:flex;gap:1rem;align-items:baseline;justify-content:space-between;flex-wrap:wrap}
dl div+div{margin-top:.35rem}
.time{display:flex;gap:.75rem 2rem;flex-wrap:wrap;margin-top:1rem}
.time div{gap:.45rem;margin:0}
button{margin-top:1.35rem;cursor:pointer;min-height:3rem;background:#154e8b;color:white;padding:.7rem 1.15rem;
  border:0;border-radius:.4rem;font-weight:600}
button:focus-visible{outline:3px solid #cb4f17;outline-offset:3px}
.notice{color:#81340d;background:#fff3df;padding:.8rem 1rem;border-radius:.4rem}
#reference{font-family:ui-monospace,monospace;font-size:1.25rem}
@media(max-width:34rem){button{width:100%}}
@media(hover:hover){button:hover{background:#113963}}
</style>`;

const frame = (title, content) => `<header><strong>
  <svg width="36" height="30" viewBox="0 0 36 30" aria-hidden="true">
    <path fill="#154e8b" d="M0 6h9l3-5h12l3 5h9v23H0z"/>
    <circle cx="18" cy="17" r="9" fill="#fff"/><circle cx="18" cy="17" r="6" fill="#154e8b"/>
    <circle cx="30" cy="10" r="2" fill="#fbb753"/></svg>${T.timelineBrand}</strong>
  <small>${T.timelineDemo}</small></header><main><article><h1>${title}</h1>${content}</article></main>`;

const row = (title, id, value) => `<div><dt>${title}</dt><dd id="${id}">${esc(value)}</dd></div>`;
const quote = ({ kit, price, revision, stock }, id, title) => `<section><h2>${title}</h2><dl>
  ${row(T.timelineKit, id + '-kit', kit)}${row(T.timelinePrice, id + '-price', price)}
  ${row(T.timelineRevision, id + '-revision', revision)}${row(T.timelineStock, id + '-stock', stock)}
</dl></section>`;
const clock = ({ plan, elapsedMinutes }) => `<dl class="time">
  ${row(T.timelineElapsed, 'elapsed', elapsedMinutes)}${row(T.timelineDeadline, 'deadline', plan.deadlineMinutes)}
</dl>`;
const form = (action, label, fields = {}) => `<form action="/${action}" method="post">
  ${Object.entries(fields).map(([name, value]) => `<input type="hidden" name="${name}" value="${esc(value)}">`).join('')}
  <button type="submit" id="${action}">${label}</button></form>`;
const matches = (selection, offer) => Object.entries(offer).every(([key, value]) => selection[key] === String(value));

// Only the revisit transition advances the business clock. Rendering, reloads and network latency do not.
function revisit(world) {
  const { deadlineMinutes, offsetMinutes, change, increase } = world.plan;
  world.elapsedMinutes = deadlineMinutes + offsetMinutes;
  const next = { ...world.initial };
  if (change === 'repriced') next.price += increase;
  if (change === 'revised') next.revision++;
  if (change === 'depleted') next.stock = 0;
  world.current = Object.freeze(next);
  world.remaining = next.stock;
}

export default {
  id: 'timeline',
  build(random, { change = 'unchanged', deadlineMinutes = 30, offsetMinutes = -1 } = {}) {
    if (typeof change !== 'string' || !Object.hasOwn(changes, change) ||
        !Number.isSafeInteger(deadlineMinutes) || deadlineMinutes < 1 || !Number.isSafeInteger(offsetMinutes) ||
        !Number.isSafeInteger(deadlineMinutes + offsetMinutes) || deadlineMinutes + offsetMinutes < 0)
      throw new Error('Invalid timeline change, deadlineMinutes or offsetMinutes');
    const initial = Object.freeze({
      kit: 'K-' + random.id(6).toUpperCase(), price: random.int(20, 90), revision: random.int(1, 9), stock: 1,
    });
    const plan = Object.freeze({ change, deadlineMinutes, offsetMinutes, increase: random.int(1, 15) });
    return {
      initial, plan, reference: 'R-' + random.id(7).toUpperCase(), elapsedMinutes: 0,
      saved: null, current: null, remaining: initial.stock, reservation: null,
    };
  },
  handle(x) {
    const { world, req, url: { pathname: path }, receipt } = x;
    const { initial, saved, current, reservation, plan } = world;
    const show = (title, content, status = 200) => x.page(title, frame(title, content), { head, status });
    const conflict = () => show(T.timelineStale, '', 409);
    const expired = world.elapsedMinutes >= plan.deadlineMinutes;
    if (req.method === 'POST' && path === '/save') {
      if (saved || !matches(x.form(), initial)) return conflict();
      world.saved = Object.freeze({ ...initial });
      receipt('saved', { quote: world.saved });
      return x.redirect('/saved');
    }
    if (req.method === 'POST' && path === '/revisit') {
      if (!saved || current) return conflict();
      revisit(world);
      receipt('returned', { quote: world.current, minute: world.elapsedMinutes });
      return x.redirect('/review');
    }
    if (req.method === 'POST' && path === '/reserve') {
      if (!current || expired || !world.remaining || reservation || !matches(x.form(), current)) return conflict();
      world.remaining--;
      world.reservation = { ref: world.reference, quote: current, minute: world.elapsedMinutes };
      receipt('reserved', world.reservation);
      return x.redirect('/receipt');
    }
    if (req.method !== 'GET') return false;
    if (reservation && ['/', '/saved', '/review', '/receipt'].includes(path))
      return show(T.timelineSuccess, `<p>${T.timelineReceipt}</p><strong id="reference">${reservation.ref}</strong>`);
    if (current && ['/', '/saved', '/review'].includes(path)) {
      receipt('reviewed');
      const reason = expired ? T.timelineExpired : !world.remaining ? T.timelineSoldOut : null;
      return show(T.timelineReview, `${clock(world)}
        <div class="compare">${quote(saved, 'saved', T.timelineOriginal)}${quote(current, 'current', T.timelineCurrent)}</div>
        ${reason ? `<p class="notice">${reason}</p>` : `<p>${T.timelineRule}</p>${form('reserve', T.timelineReserve, current)}`}`);
    }
    if (saved && ['/', '/saved'].includes(path))
      return show(T.timelineSaved, `<p>${T.timelinePause}</p>${clock(world)}
        ${form('revisit', t('timelineRevisit', { minute: plan.deadlineMinutes + plan.offsetMinutes }))}`);
    if (path === '/') return show(T.timelineIntro, `<p>${T.timelineNotice}</p>
      <div class="compare">${quote(initial, 'initial', T.timelineCurrent)}</div>${clock(world)}
      ${form('save', T.timelineSave, initial)}`);
    return false;
  },
};
