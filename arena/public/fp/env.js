// What can be read in every kind of realm: page, iframe, dedicated/shared worker, service worker. The same code runs in
// each, so any difference between the answers belongs to the browser. A classic script, so importScripts can load it.
(root => {
  'use strict';
  // Fixed multilingual samples exercise font fallback. Changing them would change recorded measurements.
  const OFFSCREEN_TEXT = 'Arena 0123 \u4e2d\u6587 \ud83d\ude03';
  /** 64-bit hash of a string or byte array (two 32-bit FNV-1a lanes); for comparing, not for security. */
  function hash(input) {
    const at = typeof input === 'string' ? i => input.charCodeAt(i) : i => input[i];
    let a = 0x811c9dc5, b = 0x9e3779b9;
    for (let i = 0; i < input.length; i++) { const c = at(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ (c + (i & 255)), 0x85ebca6b); b ^= b >>> 13; }
    return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
  }
  const failure = err => ({ error: String(err?.name ?? 'Error'), message: String(err?.message ?? err).slice(0, 160) });
  const within = (promise, ms) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error('timed out')), ms))]);

  /** A list of observations; `probe` never throws, a failure is a value too. */
  function collector(context, realm) {
    const items = [], jobs = [];
    const add = (category, name, value) => items.push({ category, name, value: value === undefined ? null : value, context, realm, t: performance.now() });
    return {
      items, add,
      probe(category, name, fn) { try { add(category, name, fn()); } catch (err) { add(category, name, failure(err)); } },
      later(category, name, fn, ms = 3000) { jobs.push(within(Promise.resolve().then(fn), ms).then(v => add(category, name, v), err => add(category, name, failure(err)))); },
      done: () => Promise.all(jobs)
    };
  }

  const NAVIGATOR = ['userAgent', 'appVersion', 'platform', 'vendor', 'product', 'productSub', 'language', 'hardwareConcurrency', 'deviceMemory', 'maxTouchPoints', 'webdriver', 'onLine', 'cookieEnabled', 'doNotTrack', 'globalPrivacyControl', 'pdfViewerEnabled', 'oscpu', 'cpuClass', 'buildID'];
  const HINTS = ['architecture', 'bitness', 'formFactors', 'fullVersionList', 'model', 'platform', 'platformVersion', 'uaFullVersion', 'wow64'];
  const GL_BASIC = ['VENDOR', 'RENDERER', 'VERSION', 'SHADING_LANGUAGE_VERSION', 'MAX_TEXTURE_SIZE', 'MAX_RENDERBUFFER_SIZE', 'MAX_VIEWPORT_DIMS', 'MAX_VERTEX_ATTRIBS'];
  const plain = v => (ArrayBuffer.isView(v) ? Array.from(v) : v);

  function navigatorPart(c, g) {
    const n = g.navigator;
    // "absent" and "undefined" are different answers: a property that should not exist gives an imitation away.
    for (const key of NAVIGATOR) c.probe('navigator', `navigator.${key}`, () => (key in n ? (n[key] === undefined ? 'undefined' : n[key]) : '(absent)'));
    c.probe('navigator', 'navigator.languages', () => Array.from(n.languages ?? []));
    c.probe('navigator', 'navigator.connection', () => { const k = n.connection; return k ? { effectiveType: k.effectiveType, rtt: k.rtt, downlink: k.downlink, saveData: k.saveData, type: k.type ?? null, downlinkMax: k.downlinkMax ?? null } : null; });
    c.probe('navigator', 'navigator.userAgentData', () => { const d = n.userAgentData; return d ? { brands: d.brands.map(b => `${b.brand} ${b.version}`), mobile: d.mobile, platform: d.platform } : null; });
    c.later('navigator', 'navigator.userAgentData.highEntropy', async () => { const d = n.userAgentData; if (!d) return null; const v = await d.getHighEntropyValues(HINTS); return { ...v, brands: undefined, fullVersionList: v.fullVersionList?.map(b => `${b.brand} ${b.version}`) }; });
  }

  /** The getters of navigator in this realm: in a worker the class is WorkerNavigator, which page scripts often leave out or patch alone. */
  function getterPart(c, g) {
    c.probe('automation', 'lies.navigator_getters', () => {
      const n = g.navigator, proto = Object.getPrototypeOf(n), text = Function.prototype.toString, odd = {};
      for (const key of Object.getOwnPropertyNames(n)) (odd[key] ??= []).push('own_property');
      for (const key of Object.getOwnPropertyNames(proto)) {
        const d = Object.getOwnPropertyDescriptor(proto, key), fn = d.get ?? d.value;
        if (key === 'constructor' || typeof fn !== 'function') continue;
        const want = `function ${d.get ? 'get ' : ''}${key}() { [native code] }`;
        if (text.call(fn).replace(/\s+/g, ' ') !== want) (odd[key] ??= []).push('tostring');
        if (d.get && d.get.name !== `get ${key}`) (odd[key] ??= []).push('name');
        if (Object.hasOwn(fn, 'prototype')) (odd[key] ??= []).push('has_prototype');
      }
      if (!/^\[object (Worker)?Navigator\]$/.test(Object.prototype.toString.call(n))) odd['(class)'] = ['other_tag'];
      return odd;
    });
  }

  function placePart(c, g) {
    const { Intl, Date } = g;
    c.probe('timezone', 'timezone.name', () => new Intl.DateTimeFormat().resolvedOptions().timeZone);
    c.probe('timezone', 'timezone.offset_minutes', () => new Date().getTimezoneOffset());
    c.probe('timezone', 'timezone.offsets_by_year', () => [1950, 1970, 1990, 2005, 2020, 2026].map(y => [y, new Date(y, 0, 1).getTimezoneOffset(), new Date(y, 6, 1).getTimezoneOffset()]));
    c.probe('timezone', 'timezone.date_text', () => new Date(1700000000000).toString());
    c.probe('timezone', 'intl.locales', () => Object.fromEntries(['DateTimeFormat', 'NumberFormat', 'Collator', 'PluralRules', 'RelativeTimeFormat', 'ListFormat'].map(k => [k, Intl[k] ? new Intl[k]().resolvedOptions().locale : null])));
    c.probe('timezone', 'intl.calendar', () => { const o = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions(); return { calendar: o.calendar, numbering: o.numberingSystem, hours: o.hourCycle }; });
    c.probe('timezone', 'intl.formatted', () => [new Date(1700000000000).toLocaleString(), (1234567.891).toLocaleString(), new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'long' }).format(1700000000000)]);
  }

  function glPart(c, g) {
    if (typeof g.OffscreenCanvas !== 'function') { c.add('webgl', 'webgl.offscreen', null); return; }
    c.probe('webgl', 'webgl.offscreen', () => {
      const gl = new g.OffscreenCanvas(16, 16).getContext('webgl');
      if (!gl) return null;
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      return { ...Object.fromEntries(GL_BASIC.map(k => [k, plain(gl.getParameter(gl[k]))])), unmasked_vendor: info && gl.getParameter(info.UNMASKED_VENDOR_WEBGL), unmasked_renderer: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL), extensions: hash(String(gl.getSupportedExtensions())) };
    });
    c.probe('canvas', 'canvas.offscreen_hash', () => {
      const ctx = new g.OffscreenCanvas(220, 40).getContext('2d');
      ctx.fillStyle = '#f60'; ctx.fillRect(100, 1, 62, 20);
      ctx.fillStyle = '#069'; ctx.font = '15px Arial, sans-serif'; ctx.fillText(OFFSCREEN_TEXT, 2, 15);
      ctx.fillStyle = 'rgba(102,204,0,0.7)'; ctx.fillText(OFFSCREEN_TEXT, 4, 22);
      return hash(ctx.getImageData(0, 0, 220, 40).data);
    });
    c.probe('fonts', 'fonts.offscreen_widths', () => { const ctx = new g.OffscreenCanvas(10, 10).getContext('2d'); return ['Arial', 'Segoe UI', 'Helvetica Neue', 'Roboto', 'PingFang SC', 'Microsoft YaHei', 'monospace', 'serif'].map(f => { ctx.font = `32px "${f}", sans-serif`; return Math.round(ctx.measureText('mmmMMWwli10').width * 1000) / 1000; }); });
  }

  function gpuPart(c, g) {
    c.later('webgpu', 'webgpu.adapter', async () => {
      if (!g.navigator.gpu) return null;
      const adapter = await g.navigator.gpu.requestAdapter();
      if (!adapter) return 'no adapter';
      const i = adapter.info ?? {};
      return { vendor: i.vendor, architecture: i.architecture, device: i.device, description: i.description, fallback: i.isFallbackAdapter ?? adapter.isFallbackAdapter ?? null, features: hash([...adapter.features].sort().join()), max_texture: adapter.limits.maxTextureDimension2D, max_buffer: adapter.limits.maxBufferSize };
    }, 5000);
  }

  function enginePart(c, g) {
    c.probe('other', 'js.math', () => [Math.tan(-1e300), Math.sinh(1), Math.expm1(1), Math.pow(Math.PI, -100), Math.cos(1e251), Math.atanh(0.5)].map(String));
    // More functions than FingerprintJS and CreepJS use together, as one number: how an engine rounds depends on its maths library.
    c.probe('other', 'js.math_hash', () => { const M = Math, x = [0.123, 1e-7, 0.5, 2.5, 1e150, -0.77, M.PI, 1e251]; return hash(['acos', 'acosh', 'asin', 'asinh', 'atan', 'atanh', 'cbrt', 'cos', 'cosh', 'exp', 'expm1', 'fround', 'log', 'log10', 'log1p', 'log2', 'sin', 'sinh', 'sqrt', 'tan', 'tanh'].flatMap(f => x.map(v => M[f](v))).concat(x.map(v => M.pow(M.PI, -M.abs(v % 100))), x.map(v => M.hypot(v, 1.7))).join()); });
    // The sign of a NaN made by the processor: x86 sets it, ARM does not. A computer cannot talk its way out of that.
    c.probe('other', 'js.nan_sign', () => { const v = new Float32Array(1), b = new Uint8Array(v.buffer); v[0] = Infinity; v[0] = v[0] - v[0]; return b[3]; });
    c.probe('other', 'js.eval_length', () => g.eval.toString().length);
    c.probe('other', 'js.features', () => hash(['Iterator', 'Promise.try', 'Array.fromAsync', 'Set.prototype.union', 'Float16Array', 'Temporal', 'RegExp.escape', 'Atomics.pause', 'Error.isError', 'Math.sumPrecise', 'Uint8Array.fromBase64', 'Intl.DurationFormat'].map(p => { let o = g; for (const k of p.split('.')) o = o?.[k]; return o === undefined ? 0 : 1; }).join('')));
    c.probe('other', 'js.error_messages', () => { const out = []; for (const f of [() => null.x, () => undefined.y(), () => { new Array(-1); }, () => { JSON.parse('{'); }, () => { (1).toString(99); }]) { try { f(); } catch (e) { out.push(e.message); } } return out; });
    c.probe('other', 'js.error_stack', () => { try { null.x; } catch (e) { return String(e.stack).split('\n').length; } return 0; });
    c.probe('other', 'js.clock_step_ms', () => { let best = Infinity, last = performance.now(); for (let i = 0; i < 20000; i++) { const t = performance.now(); if (t > last) { best = Math.min(best, t - last); last = t; } } return best === Infinity ? null : Math.round(best * 1000) / 1000; });
    c.probe('other', 'js.cross_origin_isolated', () => Boolean(g.crossOriginIsolated));
    c.probe('other', 'js.global_count', () => Object.getOwnPropertyNames(g).length);
  }

  const PERMISSIONS = ['geolocation', 'notifications', 'camera', 'microphone', 'clipboard-read', 'clipboard-write', 'midi', 'persistent-storage', 'background-sync', 'accelerometer', 'gyroscope', 'magnetometer', 'local-fonts', 'window-management', 'storage-access', 'screen-wake-lock'];
  function permissionPart(c, g) {
    c.later('permissions', 'permissions.states', async () => { const out = {}; await Promise.all(PERMISSIONS.map(async name => { try { out[name] = (await g.navigator.permissions.query({ name })).state; } catch (e) { out[name] = e.name; } })); return Object.fromEntries(Object.entries(out).sort()); });
    c.probe('permissions', 'permissions.notification', () => g.Notification?.permission ?? null);
    c.later('storage', 'storage.estimate', async () => { const e = await g.navigator.storage?.estimate(); return e ? { quota: e.quota } : null; });
    c.later('storage', 'storage.persisted', async () => g.navigator.storage?.persisted?.() ?? null);
  }

  /**
   * Traces of a DevTools client that has Runtime enabled. Chrome then prepares every logged object for the client: it
   * formats the stack (Error.prepareStackTrace) and reads the error's name. Counted, not judged: an open DevTools window
   * does the same. Chrome no longer calls a `stack` getter here (V8 changed it in May 2025), which older checks relied
   * on; that count is kept for older browsers.
   */
  function inspector(g) {
    const { Error, console } = g, out = { prepare_stack_trace: 0, name_getter: 0, stack_getter: 0 };
    const before = Error.prepareStackTrace;
    try {
      Error.prepareStackTrace = () => { out.prepare_stack_trace++; return ''; };
      console.debug(new Error('probe'));
    } finally { if (before === undefined) delete Error.prepareStackTrace; else Error.prepareStackTrace = before; }
    class Named extends Error { get name() { out.name_getter++; return 'Error'; } }
    console.debug(new Named('probe'));
    const e = new Error('probe');
    Object.defineProperty(e, 'stack', { get() { out.stack_getter++; return ''; } });
    console.debug(e);
    return out;
  }

  /** `quick`: without the slow and the asynchronous parts that say nothing new in a frame that has just been made. */
  async function collect(g, context, realm, { quick = false } = {}) {
    const c = collector(context, realm);
    navigatorPart(c, g);
    getterPart(c, g);
    placePart(c, g);
    if (g.screen) for (const k of ['width', 'height', 'availWidth', 'availHeight', 'colorDepth', 'pixelDepth']) c.probe('screen', `screen.${k}`, () => g.screen[k]);
    if ('devicePixelRatio' in g) c.probe('screen', 'window.devicePixelRatio', () => g.devicePixelRatio);
    glPart(c, g);
    if (!quick) { gpuPart(c, g); enginePart(c, g); permissionPart(c, g); c.probe('automation', 'automation.inspector', () => inspector(g)); }
    await c.done();
    return c.items;
  }

  root.ArenaEnv = { collect, collector, hash, inspector, within };
})(globalThis);
