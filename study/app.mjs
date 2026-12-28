import { Study, orders, policies, efforts } from './protocol.mjs';
import { labels } from './labels.mjs';

const $ = selector => document.querySelector(selector);
const language = document.documentElement.lang;
const t = labels[language];
const main = $('main');
let study, interval;

function page(content) {
  main.innerHTML = `
    <header><strong><i aria-hidden="true"></i> Waymark <span>/</span> ${t.title}</strong>
      <small>${t.local}</small></header>
    ${content}`;
  $('h1').focus();
}

function options(keys) {
  return keys.map(k => `<option value="${k}">${t[k]}</option>`).join('');
}

function setup(reset = false) {
  clearInterval(interval);
  study?.withdraw();
  study = undefined;
  page(`
    <section class="setup">
      <div>
        <h1 tabindex="-1">${t.heading}</h1>
        <p class="lead">${t.intro}</p>
        <p class="note">${t.privacy}</p>
        <p role="status">${reset ? t.cleared : ''}</p>
      </div>
      <form autocomplete="off">
        <h2>${t.plan}</h2><p>${t.paired}</p>
        <div class="fields">
          <label>${t.visits}<input type="number" id="visits" min="1" required value="2"></label>
          <label>${t.seconds}<input type="number" id="seconds" min="0" required value="0" aria-describedby="limit"></label>
        </div>
        <small id="limit">${t.off}</small>
        <label>${t.order}<select id="order">${options(orders)}</select></label>
        <label>${t.policy}<select id="policy" aria-describedby="explain">${options(policies)}</select></label>
        <small id="explain">${t.policyHelp}</small>
        <label class="check"><input type="checkbox" id="consent" required>${t.consent}</label>
        <div role="alert"></div><button id="begin" class="primary">${t.begin}</button>
      </form>
    </section>`);
  $('form').onsubmit = event => {
    event.preventDefault();
    try {
      study = new Study({
        visits: $('#visits').valueAsNumber, order: $('#order').value,
        seconds: $('#seconds').valueAsNumber, policy: $('#policy').value, language
      }, $('#consent').checked);
    } catch {
      $('[role=alert]').textContent = t.invalid;
      return;
    }
    startTrial();
  };
}

function trialTitle(row, config) {
  return `${t.visit} ${row.visit} ${t.of} ${config.visits} · ${t.trial} ${row.position} ${t.of} 2`;
}

function treatment(row) {
  return [t[row.mode], row.switched && t.changed, row.guided ? t.guided : t.plain,
    t.reasons[row.reason], row.overridden && t.override].filter(Boolean).join(' · ');
}

function footer() {
  return `<footer><button id="download">${t.download}</button>
    <button class="quiet" id="withdraw">${t.withdraw}</button></footer>`;
}

function bindFooter() {
  $('#withdraw').onclick = () => setup(true);
  $('#download').onclick = () => {
    if (study.expire()) results();
    const url = URL.createObjectURL(new Blob([JSON.stringify(study.summary(), null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'waymark-study.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
}

const icons = [
  '<circle cx="20" cy="20" r="17"/>', '<path d="M20 2L39 36H1Z"/>',
  '<rect x="4" y="4" width="32" height="32"/>',
  '<path d="M20 1L26 14L40 15L29 25L32 39L20 31L8 39L11 25L0 15L14 14Z"/>',
  '<path d="M20 0L39 20L20 40L1 20Z"/>'
];

function startTrial() {
  const config = study.config;
  // Transient prompt: only this trial's UI can use it. Never serialize it.
  const repeated = Math.floor(Math.random() * icons.length);
  const items = [...icons.keys(), repeated];
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  study.begin();
  page(`<section class="card">
    <div class="row"><strong>${trialTitle(study.current, config)}</strong><span role="timer" id="time"></span></div>
    <h1 tabindex="-1">${t.question}</h1>
    <div class="row tools"><button id="switch"></button><button id="guidance"></button></div>
    <p role="status" id="settings"></p>
    <div id="items"></div>
    <p>${t.choose}</p>
    <div id="choices">${t.names.map(name => `<button>${name}</button>`).join('')}</div>
    <div class="row ends"><button id="skip">${t.skip}</button><button class="quiet" id="cancel">${t.cancel}</button></div>
  </section>${footer()}`);

  function present() {
    const row = study.current;
    const visual = row.mode === 'visual';
    $('#switch').textContent = visual ? t.switchText : t.switchVisual;
    $('#guidance').textContent = row.guided ? t.hide : t.show;
    $('#settings').textContent = treatment(row);
    $('#items').innerHTML = `${row.guided ? '<p>' + t.help + '</p>' : ''}
      <div ${visual ? 'role="img" aria-label="' + t.alt + '"' : ''}><ol role="list">
        ${items.map((id, i) => `<li>${row.guided ? '<b>' + (i + 1) + '</b>' : ''}
          ${visual ? '<svg viewBox="0 0 40 40" aria-hidden="true">' + icons[id] + '</svg>' : t.names[id]}</li>`).join('')}
      </ol></div>`;
  }
  function adjust(kind) {
    if (study.change(kind)) present();
    else results();
  }
  function tick() {
    if (study.expire()) { results(); return; }
    $('#time').textContent = config.seconds ? `${Math.ceil(study.remaining / 1000)} ${t.secondsLeft}` : t.untimed;
  }
  function finish(outcome) {
    study.finish(outcome);
    results();
  }
  $('#switch').onclick = () => adjust('mode');
  $('#guidance').onclick = () => adjust('guidance');
  $('#skip').onclick = () => finish('skipped');
  $('#cancel').onclick = () => finish('cancelled');
  document.querySelectorAll('#choices button').forEach((button, i) => {
    button.onclick = () => finish(i === repeated ? 'correct' : 'incorrect');
  });
  bindFooter();
  present();
  if (config.seconds) interval = setInterval(tick, 200);
  tick();
}

function results() {
  clearInterval(interval);
  const { totals, trials, protocol, state } = study.summary();
  const last = study.last;
  page(`<section class="card">
    <strong>${study.done ? t[state] : trialTitle(last, protocol)}</strong>
    <h1 tabindex="-1">${t[last.outcome]} · ${(last.elapsedMs / 1000).toFixed(2)} ${t.unit}</h1>
    <label>${t.effort}<select id="effort">${options(efforts)}</select></label>
    ${study.done ? '' : `<div class="row ends"><button class="primary" id="next">${t.next}</button>
      <button class="quiet" id="cancel">${t.cancel}</button></div>`}
    <h2 class="history">${t.history}</h2>
    <p>${['planned', 'answered', 'correct', 'incorrect', 'skipped', 'timeout', 'cancelled', 'unstarted']
      .map(k => `${t[k]}: ${totals[k]}`).join(' · ')}</p>
    <ol class="records">${trials.reverse().map(row => `<li>
      <b>${trialTitle(row, protocol)} · ${t[row.outcome]} · ${(row.elapsedMs / 1000).toFixed(2)} ${t.unit}</b>
      <small>${treatment(row)} · <span>${t[row.effort]}</span></small></li>`).join('')}</ol>
  </section>${footer()}`);
  $('#effort').value = last.effort;
  $('#effort').onchange = event => {
    study.rate(event.target.value);
    $('.records span').textContent = t[study.last.effort];
  };
  if (!study.done) {
    $('#next').onclick = startTrial;
    $('#cancel').onclick = () => { study.stop(); results(); };
  }
  bindFooter();
}

window.addEventListener('pagehide', () => setup(true));
setup();
