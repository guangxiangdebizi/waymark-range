import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Study, protocol, orders, policies, efforts, outcomes, schedule } from './protocol.mjs';
import { studyServer } from './server.mjs';
import { labels } from './labels.mjs';

const control = {
  visits: 2, order: 'alternate-visual', seconds: 0, policy: 'fixed', language: 'en'
};

test('explicit consent and finite, representable settings; no arbitrary round cap', () => {
  for (const consent of [false, 'true', undefined, 1]) assert.throws(() => new Study(control, consent));
  for (const bad of [{ visits: 0 }, { visits: 1.5 }, { visits: Number.MAX_SAFE_INTEGER },
    { seconds: -1 }, { seconds: Infinity }, { policy: 'auto' }, { order: 'unknown' }, { language: 'fr' }]) {
    assert.throws(() => protocol({ ...control, ...bad }));
  }
  assert.equal(protocol({ ...control, visits: 1_000_001 }).visits, 1_000_001);
});

test('every round includes both formats, prescribed first format reverses only when requested', () => {
  for (const order of orders) {
    const config = protocol({ ...control, order });
    const plans = [0, 1, 2, 3].map(i => schedule(config, i));
    const first = order.endsWith('text') ? 'text' : 'visual';
    assert.equal(plans[0].planned, first);
    assert.notEqual(plans[1].planned, first);
    assert.equal(plans[2].planned === first, !order.startsWith('alternate-'));
    assert.notEqual(plans[2].planned, plans[3].planned);
    assert.deepEqual(plans.map(p => p.position), [1, 2, 1, 2]);
  }
});

test('switching to text is possible in either arm, with attribution to assignment and final format', () => {
  for (const policy of policies) {
    const study = new Study({ ...control, policy }, true);
    study.begin();
    study.change('mode');
    study.change('guidance');
    assert.equal(study.current.mode, 'text');
    assert.equal(study.current.assignedGuidance, false);
    assert.equal(study.current.guided, true);
    assert.equal(study.current.overridden, true);
    study.finish('incorrect');
    study.rate('high');
    assert.equal(study.last.effort, 'high');
    assert.equal(study.summary().byPlannedMode.visual.incorrect, 1);
    assert.equal(study.summary().byFinalMode.text.incorrect, 1);
    study.begin();
    assert.equal(study.current.guided, policy === 'adaptive');
    assert.equal(study.current.reason, policy === 'adaptive' ? 'incorrect' : 'fixed');
    study.finish('correct');
    study.begin();
    assert.equal(study.current.guided, false);
    study.change('mode');
    study.change('mode');
    assert.equal(study.current.mode, study.current.planned);
    assert.equal(study.current.switched, true);
  }
});

test('timeouts use the absolute boundary even if a timer callback was delayed; switching cannot reset it', () => {
  let now = 0;
  const study = new Study({ ...control, policy: 'adaptive', seconds: 10 }, true, () => now);
  study.begin();
  assert.throws(() => study.finish('timeout'));
  now = 9999;
  assert.equal(study.change('mode'), true);
  assert.equal(study.remaining, 1);
  now++;
  study.finish('correct');
  assert.equal(study.last.outcome, 'timeout');
  study.begin();
  assert.equal(study.current.guided, true);
  assert.equal(study.current.reason, 'timeout');
  now += 30000;
  assert.equal(study.change('guidance'), false);
  assert.equal(study.last.elapsedMs, 10000);
  assert.equal(study.expire(), false);
  assert.equal(study.summary().totals.timeout, 2);
});

test('incomplete is not abandonment; skip, cancel and unstarted have separate denominators', () => {
  const study = new Study({ ...control, policy: 'adaptive' }, true);
  study.begin();
  assert.throws(() => study.begin());
  assert.equal(study.summary().state, 'incomplete');
  assert.equal(study.summary().totals.pending, 1);
  assert.equal(study.summary().totals.skipped, 0);
  study.finish('skipped');
  assert.equal(study.last.effort, 'unspecified');
  study.begin();
  assert.equal(study.current.reason, 'skipped');
  assert.equal(study.current.guided, true);
  study.stop();
  assert.equal(study.summary().state, 'stopped');
  assert.deepEqual(study.summary().totals, {
    planned: 4, started: 2, pending: 0, unstarted: 2, ended: 2, answered: 0,
    correct: 0, incorrect: 0, skipped: 1, timeout: 0, cancelled: 1
  });
  assert.throws(() => study.begin());
  const between = new Study(control, true);
  between.begin();
  between.finish('correct');
  between.stop();
  assert.equal(between.summary().totals.cancelled, 0);
  assert.equal(between.summary().totals.unstarted, 3);
});

test('untimed completion and double actions never count twice', () => {
  let now = 0;
  const study = new Study({ ...control, visits: 1 }, true, () => now);
  for (const outcome of ['incorrect', 'correct']) {
    study.begin();
    now += 1000000;
    assert.equal(study.remaining, null);
    assert.equal(study.expire(), false);
    study.finish(outcome);
    assert.throws(() => study.finish(outcome));
  }
  assert.equal(study.summary().state, 'complete');
  assert.equal(study.summary().totals.answered, 2);
  assert.throws(() => study.begin());
});

test('export contains settings and outcomes only; withdrawal drops ended and active trials', () => {
  const study = new Study({ ...control, input: 'not allowed' }, true);
  study.begin();
  assert.throws(() => study.finish('not allowed'));
  study.finish('skipped');
  assert.throws(() => study.rate('not allowed'));
  study.begin();
  const data = study.summary();
  assert.deepEqual(data.protocol, control);
  assert.deepEqual(Object.keys(data.trials[0]).sort(), [
    'visit', 'position', 'planned', 'mode', 'switched', 'assignedGuidance', 'guided', 'reason',
    'overridden', 'outcome', 'elapsedMs', 'effort'
  ].sort());
  data.trials[0].outcome = 'not allowed';
  assert.doesNotMatch(JSON.stringify(study.summary()), /not allowed/);
  study.withdraw();
  assert.equal(study.current, undefined);
  assert.equal(study.summary().trials.length, 0);
  assert.throws(() => study.begin());
});

test('both locales include all modes, reasons, outcomes and alternatives', () => {
  assert.deepEqual(Object.keys(labels.en).sort(), Object.keys(labels.zh).sort());
  for (const l of Object.values(labels)) {
    for (const key of [...orders, ...policies, ...efforts, ...outcomes, 'alt', 'switchText', 'switchVisual']) {
      assert.ok(l[key]);
    }
    assert.equal(new Set(l.names).size, 5);
    for (const reason of ['fixed', 'first', 'incorrect', 'correct', 'skipped', 'timeout']) assert.ok(l.reasons[reason]);
  }
  const src = readFileSync(new URL('./app.mjs', import.meta.url), 'utf8');
  assert.match(src, /role="status"/);
  assert.match(src, /role="timer"/);
  assert.match(src, /<button id="switch"/);
  assert.doesNotMatch(src, /localStorage|sessionStorage|indexedDB|fetch\(|sendBeacon|XMLHttpRequest/);
});

test('static loopback routes only; both languages, no submission or outbound connection', async () => {
  for (const language of ['en', 'zh']) {
    const server = studyServer(language);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const url = 'http://127.0.0.1:' + server.address().port + '/';
      const page = await fetch(url);
      assert.ok((await page.text()).includes('lang="' + language + '"'));
      const csp = page.headers.get('content-security-policy');
      assert.match(csp, /default-src 'none'/);
      assert.match(csp, /form-action 'none'/);
      assert.doesNotMatch(csp, /connect-src/);
      assert.equal(page.headers.get('cache-control'), 'no-store');
      for (const file of ['app.mjs', 'style.css', 'protocol.mjs', 'labels.mjs']) {
        assert.equal((await fetch(url + file)).status, 200);
      }
      assert.equal((await fetch(url, { method: 'POST' })).status, 405);
      assert.equal((await fetch(url + 'results')).status, 404);
      assert.equal((await fetch(url + '?anything')).status, 404);
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  }
});
