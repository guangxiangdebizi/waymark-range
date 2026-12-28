// Traces of automation. Everything is recorded as a value; whether it means anything is for the analysis to say.
(() => {
  'use strict';
  // Names seen in published tools and detectors: BotD (MIT), CreepJS (MIT), brotector (MIT), and Waymark's own source.
  const GLOBALS = ['callPhantom', '_phantom', 'phantom', '__nightmare', 'awesomium', 'domAutomation', 'domAutomationController', '_Selenium_IDE_Recorder', '_selenium', 'calledSelenium', '__webdriver_evaluate', '__selenium_evaluate', '__webdriver_script_function', '__webdriver_script_func', '__webdriver_script_fn', '__fxdriver_evaluate', '__driver_unwrapped', '__webdriver_unwrapped', '__driver_evaluate', '__selenium_unwrapped', '__fxdriver_unwrapped', '$chrome_asyncScriptInfo', '$cdc_asdjflasutopfhvcZLmcfl_', 'webdriver', '__playwright__binding__', '__pwInitScripts', '__playwright', '__pw_manual', '__puppeteer_evaluation_script__', 'puppeteer', 'CefSharp', 'emit', 'spawn', 'Buffer', 'process', 'require', 'fmget_targets', 'geb', 'RunPerfTest', 'browserUse', '__browser_use__', 'stagehand', '__stagehand',
    '__phantomas', 'nightmare', 'wdioElectron', '__webdriverFunc', '__lastWatirAlert', '__lastWatirConfirm', '__lastWatirPrompt', '_WEBDRIVER_ELEM_CACHE', 'ChromeDriverw', '__$webdriverAsyncExecutor', '__pyppeteer_evaluation_script__', '__puppeteer_utility_world__', 'canvasMouseVisualizer'];
  // The same families leave names on the document as well.
  const ON_DOCUMENT = ['__selenium_evaluate', 'selenium-evaluate', '__selenium_unwrapped', '__webdriver_script_fn', '__driver_evaluate', '__webdriver_evaluate', '__fxdriver_evaluate', '__driver_unwrapped', '__webdriver_unwrapped', '__fxdriver_unwrapped', '__webdriver_script_func', '__webdriver_script_function', '$cdc_asdjflasutopfhvcZLmcfl_', '$chrome_asyncScriptInfo', '__$webdriverAsyncExecutor'];
  const OURS = /^(Arena\w+)$/;

  function globals() {
    const known = GLOBALS.filter(k => k in window), pattern = Object.getOwnPropertyNames(window).filter(k => /^\$?(cdc_|\$cdc_|__pw|__playwright|__puppeteer|__wm|__waymark|__selenium|__webdriver)/i.test(k) || /^[a-z]{3}_.*_(Array|Promise|Symbol)$/.test(k));
    const frame = document.createElement('iframe'); frame.dataset.arena = 'probe'; frame.style.display = 'none'; document.body.append(frame);
    const base = new Set(Object.getOwnPropertyNames(frame.contentWindow)); frame.remove();
    // What an extension or an injected script left here. Comparing with a fresh frame is not enough, because the script may
    // run there as well; so a name also counts when it was plainly assigned, or holds a function that is not native.
    const native = v => /\{\s*\[native code\]\s*\}$/.test(Function.prototype.toString.call(v));
    const assigned = k => { const d = Object.getOwnPropertyDescriptor(window, k); if (!d) return false; if (d.get) return !native(d.get); return typeof d.value === 'function' ? !native(d.value) : d.enumerable; };
    const extra = Object.getOwnPropertyNames(window).filter(k => (!base.has(k) || assigned(k)) && !OURS.test(k) && !/^(\d+|chrome|TEMPORARY|PERSISTENT)$/.test(k)).slice(0, 60);
    const onDocument = ON_DOCUMENT.filter(k => k in document).map(k => `document.${k}`);
    return { known: [...new Set([...known, ...pattern, ...onDocument])], extra };
  }

  const nextFrames = n => new Promise(done => { const gaps = []; let last = 0; const step = t => { if (last) gaps.push(t - last); last = t; if (gaps.length >= n) done(gaps); else requestAnimationFrame(step); }; requestAnimationFrame(step); setTimeout(() => done(gaps), 2500); });

  /** Whether something covers the page: only IntersectionObserver v2 answers this. */
  const uncovered = () => new Promise(done => {
    const el = document.querySelector('#app');
    try { const o = new IntersectionObserver(list => { o.disconnect(); done(list[0].isVisible ?? null); }, { trackVisibility: true, delay: 100 }); o.observe(el); } catch { done(null); }
    setTimeout(() => done(null), 1500);
  });

  /** `full` once per session; the short set again on every page, because a client can attach at any time. */
  async function collect(full) {
    const c = ArenaEnv.collector('main', 'page');
    c.probe('automation', 'automation.webdriver', () => { const d = Object.getOwnPropertyDescriptor(Navigator.prototype, 'webdriver'); return { value: navigator.webdriver === undefined ? 'undefined' : navigator.webdriver, on_prototype: Boolean(d), own: Object.hasOwn(navigator, 'webdriver'), enumerable: d?.enumerable ?? null }; });
    c.probe('automation', 'automation.inspector', () => ArenaEnv.inspector(window));
    c.probe('automation', 'automation.globals', globals);
    c.probe('automation', 'automation.document_marks', () => ({ html_attributes: document.documentElement.getAttributeNames().filter(a => a !== 'lang'), document_keys: Reflect.ownKeys(document).map(String).filter(k => k !== 'location'), marked: document.querySelectorAll('[__playwright_target__],[webdriver],[data-wm-ref],[browser-user-highlight-id],#waymark-agent-pointer,#playwright-highlight-container').length }));
    c.probe('automation', 'automation.focus', () => ({ has_focus: document.hasFocus(), state: document.visibilityState, hidden: document.hidden, user_active: navigator.userActivation?.hasBeenActive ?? null, active_element: document.activeElement?.tagName ?? null }));
    c.probe('automation', 'automation.window_shape', () => ({ outer_minus_inner: [outerWidth - innerWidth, outerHeight - innerHeight], larger_than_screen: innerWidth > screen.width || innerHeight > screen.height, fills_screen: outerWidth === screen.width && outerHeight === screen.height, no_taskbar: screen.height === screen.availHeight && screen.width === screen.availWidth, at: [screenX, screenY], outer_zero: outerWidth === 0 && outerHeight === 0 }));
    c.later('automation', 'automation.page_uncovered', uncovered);
    // This site allows no style written into an element. Where one takes effect all the same, its rules are switched off, as a
    // DevTools client can do for its own scripts.
    if (full) c.probe('automation', 'automation.policy_holds', () => { const el = document.createElement('i'); el.dataset.arena = 'probe'; el.setAttribute('style', 'color:rgb(1, 2, 3)'); document.body.append(el); const holds = getComputedStyle(el).color !== 'rgb(1, 2, 3)'; el.remove(); return holds; });
    c.later('automation', 'automation.frame_rhythm', async () => { const g = (await nextFrames(40)).sort((a, b) => a - b); return { frames: g.length, median_ms: g.length ? Math.round(g[g.length >> 1] * 100) / 100 : null, max_ms: g.length ? Math.round(g[g.length - 1] * 100) / 100 : null }; });
    if (full) {
      c.probe('automation', 'automation.chrome_object', () => { const k = window.chrome; if (!k) return null; return { keys: Object.keys(k), runtime: 'runtime' in k, load_times: typeof k.loadTimes, csi: typeof k.csi, app: typeof k.app, position: Object.getOwnPropertyNames(window).indexOf('chrome'), of: Object.getOwnPropertyNames(window).length }; });
      c.probe('automation', 'automation.headless_hints', () => ({ headless_ua: /Headless/i.test(navigator.userAgent + navigator.appVersion), electron_ua: /Electron/i.test(navigator.userAgent), no_plugins: navigator.plugins.length === 0, no_languages: !navigator.languages?.length, rtt_zero: navigator.connection?.rtt === 0, active_text_red: (() => { const d = document.createElement('div'); d.dataset.arena = 'probe'; d.style.color = 'ActiveText'; document.body.append(d); const v = getComputedStyle(d).color; d.remove(); return v === 'rgb(255, 0, 0)'; })(), no_share: !('share' in navigator), no_content_index: !('ContentIndex' in window), light_scheme: matchMedia('(prefers-color-scheme: light)').matches }));
      c.later('automation', 'automation.notification_conflict', async () => ({ api: globalThis.Notification?.permission ?? null, query: (await navigator.permissions.query({ name: 'notifications' })).state }));
      c.probe('automation', 'automation.stack_format', () => ({ limit: Error.stackTraceLimit ?? null, prepare: typeof Error.prepareStackTrace, capture: typeof Error.captureStackTrace }));
      // What old automation browsers get wrong about the language and the page itself (BotD).
      c.probe('automation', 'automation.engine_oddities', () => ({ bind_source: Function.prototype.bind.toString().length, bind_missing: typeof Function.prototype.bind !== 'function', process: typeof globalThis.process === 'object' && globalThis.process ? [String(globalThis.process.type ?? ''), Boolean(globalThis.process.versions?.electron)] : null, external: globalThis.external ? Object.prototype.toString.call(external) : null, sequentum: /Sequentum/i.test(String(globalThis.external)), phantom_stack: (() => { try { null[0](); } catch (e) { return /PhantomJS/i.test(String(e.stack)); } return false; })() }));
      // A client that sets a user agent and forgets the rest leaves these empty (brotector).
      c.later('automation', 'automation.empty_hints', async () => { const d = navigator.userAgentData; if (!d) return null; const v = await d.getHighEntropyValues(['architecture', 'bitness', 'fullVersionList', 'platformVersion', 'model', 'uaFullVersion']); return Object.keys(v).filter(k => v[k] === '' || v[k]?.length === 0).sort(); });
      c.later('automation', 'automation.timer_clamp_ms', async () => { const t0 = performance.now(); for (let i = 0; i < 12; i++) await new Promise(r => setTimeout(r, 0)); return Math.round((performance.now() - t0) / 12 * 100) / 100; });
    }
    await c.done();
    return c.items;
  }
  window.ArenaAutomation = { collect };
})();
