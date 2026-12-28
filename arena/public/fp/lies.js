// Looks for browser functions that have been replaced. The idea and several of the tests are those of CreepJS (MIT,
// (c) 2021 abrahamjuliot, src/lies/index.ts); this is a separate, smaller implementation. Unlike CreepJS it reports the
// function's text without a name as a finding of its own, because a Proxy around a native function prints that way.
// Every test undoes what it changes. It runs before the page has replaced anything itself, and the page never does.
(() => {
  'use strict';
  const NAVIGATOR = ['userAgent', 'appVersion', 'platform', 'vendor', 'language', 'languages', 'hardwareConcurrency', 'deviceMemory', 'maxTouchPoints', 'webdriver', 'plugins', 'mimeTypes', 'userAgentData', 'connection', 'permissions', 'mediaDevices', 'gpu', 'pdfViewerEnabled', 'cookieEnabled', 'storage', 'serviceWorker', 'keyboard'];
  const TARGETS = {
    Navigator: NAVIGATOR, Screen: ['width', 'height', 'availWidth', 'availHeight', 'colorDepth', 'pixelDepth', 'orientation', 'isExtended'],
    NavigatorUAData: ['brands', 'mobile', 'platform', 'getHighEntropyValues', 'toJSON'], Function: ['toString', 'call', 'apply', 'bind'], Permissions: ['query'], MediaDevices: ['enumerateDevices', 'getUserMedia'],
    HTMLCanvasElement: ['toDataURL', 'toBlob', 'getContext'], CanvasRenderingContext2D: ['getImageData', 'measureText', 'fillText', 'isPointInPath'], OffscreenCanvas: ['convertToBlob', 'getContext'],
    WebGLRenderingContext: ['getParameter', 'getExtension', 'getSupportedExtensions', 'readPixels', 'getShaderPrecisionFormat'], WebGL2RenderingContext: ['getParameter', 'getExtension', 'getSupportedExtensions', 'readPixels', 'getShaderPrecisionFormat'],
    AudioBuffer: ['getChannelData', 'copyFromChannel'], AnalyserNode: ['getFloatFrequencyData', 'getByteFrequencyData'], OfflineAudioContext: ['startRendering'],
    Element: ['getBoundingClientRect', 'getClientRects', 'attachShadow', 'setAttribute'], Range: ['getBoundingClientRect', 'getClientRects'], HTMLElement: ['offsetWidth', 'offsetHeight', 'click', 'focus'], HTMLIFrameElement: ['contentWindow', 'contentDocument', 'srcdoc'],
    Document: ['hidden', 'visibilityState', 'hasFocus', 'createElement', 'querySelector', 'querySelectorAll', 'elementFromPoint', 'cookie'], EventTarget: ['addEventListener', 'dispatchEvent'], Event: ['timeStamp', 'preventDefault'],
    MouseEvent: ['screenX', 'screenY', 'clientX', 'movementX'], PointerEvent: ['getCoalescedEvents', 'pressure'], Date: ['getTimezoneOffset', 'toString', 'getTime', 'toLocaleString'], Performance: ['now'],
    RTCPeerConnection: ['createOffer', 'setLocalDescription'], StorageManager: ['estimate'], GPU: ['requestAdapter'], FontFaceSet: ['check'], BatteryManager: ['level', 'charging'], NetworkInformation: ['rtt', 'downlink', 'effectiveType'], SpeechSynthesis: ['getVoices'], HTMLMediaElement: ['canPlayType'], UserActivation: ['isActive', 'hasBeenActive']
  };
  const STATIC = { window: ['matchMedia', 'fetch', 'requestAnimationFrame', 'getComputedStyle', 'setTimeout', 'open'], Intl_DateTimeFormat: ['resolvedOptions', 'formatToParts'] };
  const WINDOW_GETTERS = ['devicePixelRatio', 'innerWidth', 'innerHeight', 'outerWidth', 'outerHeight', 'screenX', 'screenY', 'navigator', 'screen', 'visualViewport', 'isSecureContext'];

  const throwsTypeError = fn => { try { fn(); return false; } catch (e) { return e instanceof TypeError || e?.constructor?.name === 'TypeError'; } };
  const message = fn => { try { fn(); return null; } catch (e) { return `${e?.constructor?.name}: ${e?.message}`; } };

  /** Names of the tests that `fn` fails. `clean` is the window of a new frame; an injected script may have changed it too. */
  function examine(fn, name, { getter, clean, accessorOf }) {
    const found = [], text = clean.Function.prototype.toString.call(fn).replace(/\s+/g, ' '), want = `function ${getter ? 'get ' : ''}${name}() { [native code] }`;
    if (!/\{ \[native code\] \}$/.test(text)) found.push('tostring_not_native');
    else if (text === 'function () { [native code] }') found.push('tostring_nameless');
    else if (text.replace('function get ', 'function ') !== want.replace('function get ', 'function ')) found.push('tostring_other_name');
    if (Function.prototype.toString.call(fn).replace(/\s+/g, ' ') !== text) found.push('tostring_differs_between_realms');
    if (fn.name !== (getter ? `get ${name}` : name)) found.push('name');
    if ('prototype' in fn) found.push('has_prototype');
    if (Reflect.ownKeys(fn).map(String).sort().join() !== 'length,name') found.push('own_keys');
    if (!throwsTypeError(() => Reflect.construct(Object, [], fn))) found.push('constructible');
    const chromium = 'captureStackTrace' in Error;
    if (chromium) {
      // Called through an object that inherits from the function, a native reports itself; a Proxy adds a frame.
      try { Object.create(fn).toString(); found.push('tostring_accepts_heir'); } catch (e) { if (!/at Function\.toString/.test(String(e.stack).split('\n')[1] ?? '')) found.push('tostring_stack'); }
      // Making the function its own ancestor: refused for a function, not noticed through a Proxy.
      const before = Object.getPrototypeOf(fn);
      try { Object.setPrototypeOf(fn, Object.create(fn)); found.push('accepts_prototype_cycle'); } catch { /* as it should be */ } finally { try { Object.setPrototypeOf(fn, before); } catch { /* nothing changed */ } }
      if (accessorOf) {
        let stack = '';
        try { Reflect.apply(fn, accessorOf, []); } catch (e) { stack = String(e.stack); }
        if (/at (Object|Reflect|Proxy)\.(apply|get)\b/.test(stack)) found.push('extra_stack_frame');
      }
    }
    if (accessorOf && getter && !throwsTypeError(() => Reflect.apply(fn, accessorOf, []))) found.push('accepts_wrong_receiver');
    return found;
  }

  function cleanWindow() {
    const frame = document.createElement('iframe'); frame.dataset.arena = 'probe'; frame.style.display = 'none';
    document.body.append(frame);
    return { frame, win: frame.contentWindow };
  }

  window.ArenaLies = {
    collect() {
      const c = ArenaEnv.collector('main', 'page'), { frame, win } = cleanWindow();
      let checked = 0;
      const findings = {};
      const test = (label, fn, name, options) => { checked++; let r; try { r = examine(fn, name, { clean: win, ...options }); } catch (e) { r = [`test_failed_${e.name}`]; } if (r.length) findings[label] = r; };
      for (const [type, names] of Object.entries(TARGETS)) {
        const proto = window[type]?.prototype;
        if (!proto) continue;
        for (const name of names) {
          const d = Object.getOwnPropertyDescriptor(proto, name);
          if (!d) continue;
          if (d.get) test(`${type}.${name}`, d.get, name, { getter: true, accessorOf: proto }); else if (typeof d.value === 'function') test(`${type}.${name}`, d.value, name, {});
        }
      }
      for (const name of STATIC.window) test(`window.${name}`, window[name], name, {});
      for (const name of STATIC.Intl_DateTimeFormat) test(`Intl.DateTimeFormat.${name}`, Intl.DateTimeFormat.prototype[name], name, {});
      for (const name of WINDOW_GETTERS) { const d = Object.getOwnPropertyDescriptor(window, name); if (d?.get) test(`window.${name}`, d.get, name, { getter: true }); }
      c.add('automation', 'lies.findings', findings);
      c.add('automation', 'lies.checked', checked);

      // A native getter keeps its name's place on the prototype; a value put on the object itself shows as its own key.
      c.probe('automation', 'lies.own_properties', () => ({ navigator: Reflect.ownKeys(navigator).map(String), screen: Reflect.ownKeys(screen).map(String), document: Reflect.ownKeys(document).map(String).filter(k => k !== 'location') }));
      c.probe('automation', 'lies.navigator_prototype', () => { const mine = Reflect.ownKeys(Navigator.prototype).map(String), theirs = Reflect.ownKeys(win.Navigator.prototype).map(String); return { hash: ArenaEnv.hash(mine.join()), same_as_frame: mine.join() === theirs.join() }; });
      // The getter of another realm, applied to this page's object, reads what lies beneath a replaced one, unless the same
      // replacement was made in that realm.
      c.probe('automation', 'lies.other_realm_reads', () => {
        const out = {};
        for (const [type, object, names] of [['Navigator', navigator, NAVIGATOR.slice(0, 10)], ['Screen', screen, TARGETS.Screen.slice(0, 6)]]) for (const name of names) {
          const get = Object.getOwnPropertyDescriptor(win[type].prototype, name)?.get;
          if (!get) continue;
          const theirs = JSON.stringify(Reflect.apply(get, object, [])), own = JSON.stringify(object[name]);
          if (theirs !== own) out[`${type}.${name}`] = { here: own, beneath: theirs };
        }
        return out;
      });
      c.probe('automation', 'lies.frame_window', () => ({ self: win.self === win, parent: win.parent === window, frame_element: win.frameElement === frame, own_get: Object.getOwnPropertyDescriptor(frame, 'contentWindow') !== undefined, srcdoc_window: (() => { const f = document.createElement('iframe'); f.srcdoc = 'x'; return f.contentWindow === null; })() }));
      c.probe('automation', 'lies.wrong_receiver_messages', () => ({ here: message(() => Navigator.prototype.userAgent), frame: message(() => win.Navigator.prototype.userAgent) }));
      frame.remove();
      return c.items;
    }
  };
})();
