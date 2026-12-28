import { T } from '../src/i18n.mjs';
import { esc } from '../src/server.mjs';

// These are scripted provider messages, not working verification controls.
export const messages = {
  pending: [T.handoffPending, T.handoffPendingAdvice],
  timeout: [T.handoffTimeout, T.handoffTimeoutAdvice],
  expired: [T.handoffExpired, T.handoffExpiredAdvice],
  cancelled: [T.handoffCancelled, T.handoffCancelledAdvice],
  return: [T.handoffReturn, T.handoffReturnAdvice],
  alternate: [T.handoffAlternate, T.handoffAlternateAdvice],
};

const head = `<style>
*{box-sizing:border-box}
body{background:#f3f1e9;color:#172f2c;line-height:1.55;font-size:1rem;overflow-wrap:anywhere}
header,main{max-width:42rem;padding:0 1rem}
header{display:flex;align-items:center;flex-wrap:wrap;justify-content:space-between;gap:.5rem;
  padding-block:clamp(1rem,5vw,2.5rem)}
header strong{display:flex;align-items:center;gap:.75rem;font-size:1.2rem;letter-spacing:-.03em}
header svg{flex-shrink:0}
small,dt{font-size:.875rem;color:#4c605e}
article{background:#fffef9;padding:clamp(1rem,5vw,2.5rem);border:1px solid #cbcfc4;border-top:4px solid #164d43;
  border-radius:.25rem;box-shadow:0 .25rem .75rem #283d3910;margin-bottom:2rem}
h1{margin:0;line-height:1.2;font-weight:640;font-size:clamp(1.5rem,5vw,2.1rem);letter-spacing:-.035em}
p{margin:.75rem 0 1.25rem;color:#3b5550}
label,dd,summary{font-weight:600}
label,input{display:block;width:100%}
input{background:white;color:inherit;line-height:1.5;min-height:3rem;border-radius:.3rem;
  margin:.35rem 0 1rem;border:1px solid #71857f}
button,nav a{cursor:pointer;min-height:3rem;display:inline-flex;align-items:center;justify-content:center;
  padding:.65rem 1rem;border-radius:.35rem;border:1px solid #164d43;font-weight:600;color:#164d43;
  text-align:center;text-decoration:none}
button{margin-top:.5rem}
button,nav a:first-child{background:#164d43;color:white}
nav{display:flex;gap:.65rem;flex-wrap:wrap;margin-top:1.25rem}
:focus-visible{outline:3px solid #b83b15;outline-offset:3px}
#reference{font-family:ui-monospace,monospace;letter-spacing:.04em}
.saved{margin:0 0 .75rem;color:#1b6050;font-weight:600}
dl{display:flex;flex-wrap:wrap;gap:.75rem 2rem;background:#f2f4ed;padding:1rem;margin:0}
dl div:first-child{flex:1 1 12rem;min-width:0}
dd{margin:0}
details{margin-top:1rem;border-top:1px solid #d5d8ce}
summary{color:#164d43;cursor:pointer;padding:.8rem 0}
details p{margin:.65rem 0 0;font-size:.95rem}
@media(max-width:32rem){nav a,button{width:100%}}
@media(hover:hover){button:hover,nav a:hover{background:#0e3a31;color:white}summary:hover{text-decoration:underline}}
</style>`;

const frame = html => `<header>
  <strong><svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
    <path fill="#bc4625" d="M0 0h21v24H0z"/><path fill="#20725f" d="M12 10h22v24H12z"/>
    <path fill="#102f2c" d="M12 10h9v14h-9z"/></svg>${T.handoffBrand}</strong>
  <small>${T.handoffDemo}</small></header><main><article>${html}</article></main>`;

const editor = ({ title, copies } = {}) => `<h1>${T.handoffForm}</h1><p>${T.handoffIntro}</p>
<form method="post" action="/draft" autocomplete="off">
  <label for="title">${T.handoffTitle}</label><input required id="title" name="title" value="${esc(title)}">
  <label for="copies">${T.handoffCopies}</label><input required id="copies" name="copies" value="${esc(copies)}" inputmode="numeric" pattern="[1-9][0-9]*">
  <button id="save" type="submit">${T.handoffSave}</button>
</form>`;
const record = ({ title, copies }) => `<dl>
  <div><dt>${T.handoffTitle}</dt><dd id="saved-title">${esc(title)}</dd></div>
  <div><dt>${T.handoffCopies}</dt><dd id="saved-copies">${esc(copies)}</dd></div>
</dl>`;
const nav = links => `<nav>${links.map(([route, label]) => `<a id="${route}" href="/${route}">${label}</a>`).join('')}</nav>`;

function show(x, state, actions) {
  const { draft, guidance } = x.world;
  const [title, advice] = messages[state];
  x.receipt('view', { state, guidance });
  return x.page(title, frame(`<p class="saved">${T.handoffSaved} &middot; <span id="reference">${draft.ref}</span></p>
    <h1 id="state">${title}</h1><p id="advice">${advice}</p>${record(draft)}
    ${nav(actions)}
    <details id="guide"${guidance === 'expanded' ? ' open' : ''}><summary>${T.handoffGuide}</summary><p>${T.handoffExplain}</p></details>`), { head });
}

export default {
  id: 'handoff',
  build(random, { state = 'pending', guidance = 'auto', visit = 1 } = {}) {
    if (!Object.hasOwn(messages, state) || !['auto', 'expanded', 'compact'].includes(guidance) ||
        !Number.isSafeInteger(visit) || visit < 1) throw new Error('Invalid handoff state, guidance or visit');
    return {
      state, guidance: guidance === 'auto' ? (visit === 1 ? 'expanded' : 'compact') : guidance,
      expected: { title: `Folio ${random.id(5).toUpperCase()}`, copies: String(random.int(2, 300)), ref: `IF-${random.id(6).toUpperCase()}` },
      draft: null, notice: 'pending',
    };
  },
  handle(x) {
    const { req, url: { pathname: path }, world, page, receipt } = x;
    if (req.method === 'POST' && path === '/draft') {
      if (world.draft) return x.redirect('/review');
      const { title, copies } = x.form();
      if (!title?.trim() || !/^[1-9][0-9]*$/.test(copies))
        return page(T.handoffInvalid, frame(`<p role="alert">${T.handoffInvalid}</p>${editor({ title, copies })}`), { head, status: 400 });
      world.draft = { title, copies, ref: world.expected.ref };
      receipt('saved', world.draft);
      return x.redirect('/review');
    }
    if (req.method !== 'GET') return false;
    if (path === '/') return world.draft ? x.redirect('/review') : page(T.handoffForm, frame(editor()), { head });
    if (!world.draft) return false;
    const drafts = ['drafts', T.handoffDrafts], support = ['support', T.handoffOptions];
    if (path === '/review') return show(x, world.notice, [['status', T.handoffStatus], drafts, support]);
    if (path === '/support') return show(x, 'alternate', [drafts]);
    if (path === '/status') {
      if (['timeout', 'cancelled'].includes(world.state)) world.notice = world.state;
      return show(x, world.notice, [drafts, support]);
    }
    if (path === '/drafts') {
      receipt('list');
      return page(T.handoffDrafts, frame(`<h1>${T.handoffDrafts}</h1><p id="reference">${world.draft.ref}</p>
        ${record(world.draft)}${nav([['resume', T.handoffOpen]])}`), { head });
    }
    if (path === '/resume') {
      if (world.state === 'expired') world.notice = 'expired';
      return show(x, world.notice === 'pending' ? 'return' : world.notice, [drafts, support]);
    }
    return false;
  },
};
