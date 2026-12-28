// Everything a script can read here without asking anybody, raw, in one pass over the browser itself: nothing below is a
// list of what to look for, except the calls, which nobody can guess. The same code runs in every realm.
//
// The result is a set of named parts, each a JSON text. The page sends the hash of a part first and the text only if the
// server does not have it, so what never changes (thousands of functions of one browser version) is stored once.
//   shape/*   every object that hangs on the global by its properties: order of the keys, flags, functions, constants
//   values/*  what the getters of the live objects answer
//   made/*    what the objects that a script can make for itself say about themselves
//   calls/*   answers of functions that answer without a question to the person
//   drift     what was different when all of it was read a second time, with both answers
// */moment holds what is different on every visit, so that the others keep their hash.
(root => {
  'use strict';
  const rules = root.ArenaRules, { within } = root.ArenaEnv;
  const OURS = /^Arena[A-Z]\w*$/, TEXT_MAX = 4000, LIST_MAX = 500, DEPTH = 7, OBJECTS_MAX = 6000;
  // Links of this site hold the key of a session. They are cut out before anything is hashed or sent.
  const cut = text => text.replace(/\/([ik])\/[^/?#"'\s]+/g, '/$1/[token]').replace(/([?&]k=)[0-9a-f]+/g, '$1[key]');

  /** One answer as JSON. What JSON has no word for becomes a list whose first entry says what it is. */
  function plain(v, lengthOnly = false) {
    switch (typeof v) {
      case 'string': return lengthOnly ? ['text', v.length] : v.length > TEXT_MAX ? ['text', v.length, root.ArenaEnv.hash(v)] : cut(v);
      case 'number': return Object.is(v, -0) || !Number.isFinite(v) ? ['number', Object.is(v, -0) ? '-0' : String(v)] : v;
      case 'boolean': return v;
      case 'bigint': return ['bigint', String(v)];
      case 'symbol': return ['symbol', String(v)];
      case 'undefined': return v === undefined ? ['undefined'] : ['list', v.length]; // document.all
      default: return v === null ? null : ['object', tagOf(v)];
    }
  }
  const tagOf = v => { try { return Object.prototype.toString.call(v).slice(8, -1); } catch { return '?'; } };
  const thrown = e => ['throws', String(e?.name ?? 'Error').slice(0, 60), cut(String(e?.message ?? e)).slice(0, 200)];
  const keyText = k => (typeof k === 'symbol' ? `@@${String(k.description).replace(/^Symbol\./, '')}` : k);

  /**
   * Asked of the object, not of the class: a frame's page belongs to another realm with classes of its own, and the prototypes
   * of the elements count as elements for instanceof, but have no type.
   */
  const isNode = v => { try { return typeof v.nodeType === 'number' && typeof v.nodeName === 'string'; } catch { return false; } };

  // ---- the shape: no getter is called here ----
  /**
   * { path: { p: path of the prototype, k: [entries in key order], odd: { key: text } } }
   * An entry is "<flags><what> <key>[ <value>]"; flags: 1 writable + 2 enumerable + 4 configurable; what: g getter, s setter,
   * f<n> function of n arguments, c<n> constructor, o object, = plain value. `odd` holds the source text of every function
   * that does not read "function <key>() { [native code] }".
   */
  function shape(g, sourceOf = g.Function.prototype.toString) {
    // Lazy globals such as Temporal can take the prototypes of the realm that first inspects them.
    // Use the frame's own descriptor function so reading a fresh frame does not change its result.
    const describe = g.Reflect.getOwnPropertyDescriptor;
    const out = { __proto__: null }, seen = new Map(), queue = [];
    const enter = (o, path) => { if (seen.has(o)) return seen.get(o); if (seen.size >= OBJECTS_MAX) return '(limit)'; seen.set(o, path); queue.push([o, path]); return path; };
    const source = fn => { try { return Reflect.apply(sourceOf, fn, []); } catch (e) { return `(${e.name})`; } };
    enter(g, '');
    for (let at = 0; at < queue.length; at++) {
      const [o, path] = queue[at], entry = { p: null, k: [] }, odd = { __proto__: null }, isFunction = typeof o === 'function';
      const proto = Reflect.getPrototypeOf(o);
      if (proto !== null) entry.p = enter(proto, `${path || 'window'}.__proto__`);
      for (const key of Reflect.ownKeys(o)) {
        const name = keyText(key);
        if (at === 0 && (OURS.test(name) || /^\d+$/.test(name))) continue;
        const d = describe(o, key);
        if (!d) continue;
        const flags = (d.writable ? 1 : 0) + (d.enumerable ? 2 : 0) + (d.configurable ? 4 : 0), below = path ? `${path}.${name}` : name, title = typeof key === 'symbol' ? `[${key.description}]` : name;
        const check = (fn, want, label) => { const text = source(fn); if (text !== `function ${want}() { [native code] }`) odd[label] = text.slice(0, 400); if (fn.name !== want) odd[`${label} name`] = String(fn.name).slice(0, 100); };
        let what, value = '';
        if (d.get || d.set) {
          what = `${d.get ? 'g' : ''}${d.set ? 's' : ''}`;
          if (d.get) { check(d.get, `get ${title}`, `get ${name}`); if (Reflect.ownKeys(d.get).length !== 2) enter(d.get, `${below}(get)`); }
          if (d.set) { check(d.set, `set ${title}`, `set ${name}`); if (Reflect.ownKeys(d.set).length !== 2) enter(d.set, `${below}(set)`); }
        } else if (typeof d.value === 'function') {
          const makes = Object.hasOwn(d.value, 'prototype');
          what = `${makes ? 'c' : 'f'}${d.value.length}`;
          if (!(isFunction && key === 'constructor') && key !== 'constructor') check(d.value, title, name);
          // An ordinary function has a length and a name; anything more is worth looking at.
          if (makes || Reflect.ownKeys(d.value).length !== 2) { const first = enter(d.value, below); if (first !== below) value = ` @${first}`; }
        } else if (typeof d.value === 'object' && d.value !== null) {
          what = 'o';
          if (isNode(d.value)) value = ' (element)';
          else { const first = enter(d.value, below); if (first !== below) value = ` @${first}`; }
        } else { what = '='; if (!(isFunction && (key === 'name' || key === 'length'))) value = ` ${JSON.stringify(plain(d.value))}`; }
        entry.k.push(`${flags}${what} ${name}${value}`);
      }
      if (Object.keys(odd).length) entry.odd = odd;
      if (!Reflect.isExtensible(o)) entry.fixed = true;
      out[path || 'window'] = entry;
    }
    return out;
  }

  // ---- the values: every getter is asked ----
  function reader(g, own) {
    const seen = new Map(), out = { __proto__: null };
    const stops = new Set([g.Object?.prototype, g.Function?.prototype, g.Array?.prototype, Object.prototype, Function.prototype, Array.prototype]);
    const is = (v, name) => typeof g[name] === 'function' && v instanceof g[name];
    const isWindow = v => { try { return v === g || v.window === v; } catch { return true; } }; // of another site: it refuses to say
    // Of our own page three elements are looked at, for their sizes; the others are named only.
    const nodes = own ? new Set([own]) : g.document ? new Set([g.document, g.document.documentElement, g.document.head, g.document.body]) : new Set();

    function note(path, v, depth) {
      if (typeof v === 'function') return;
      if (typeof v !== 'object' || v === null) { out[path] = rules.length(path) ? plain(v, true) : plain(v); return; }
      if (path !== '' && isWindow(v)) { out[path] = ['window']; return; }
      if (seen.has(v)) { out[path] = ['same', seen.get(v)]; return; }
      if (isNode(v) && !nodes.has(v)) { out[path] = ['element', v.nodeName, v.id ?? '']; return; }
      if (is(v, 'HTMLCollection') || is(v, 'NodeList') || is(v, 'StyleSheetList') || is(v, 'Storage')) { out[path] = ['list', v.length]; return; }
      if (is(v, 'CSSStyleDeclaration')) { out[path] = ['style', v.length]; return; }
      if (is(v, 'Promise')) { v.catch(() => {}); out[path] = ['promise']; return; } // nobody else waits for it, so a refusal would be reported as an error of the page
      if (depth > DEPTH || seen.size > OBJECTS_MAX) { out[path] = ['object', tagOf(v)]; return; }
      seen.set(v, path);
      if (ArrayBuffer.isView(v)) { out[path] = ['numbers', ...Array.from(v).slice(0, 64)]; return; }
      if (typeof v.size === 'number' && typeof v.forEach === 'function') { // maps and sets
        const list = []; v.forEach((x, k) => { if (list.length < LIST_MAX) list.push(x === k ? plain(x) : [plain(k), plain(x)]); });
        // A set of names comes in a different order in every realm (the features of WebGPU do, Chrome 159).
        out[path] = ['entries', v.size, list.every(x => typeof x === 'string') ? list.sort() : list];
      } else out[path] = Array.isArray(v) ? ['array', v.length] : ['object', tagOf(v)];
      walk(v, path, depth + 1);
    }

    function walk(o, path, depth) {
      const known = new Set(), node = o !== g.document && isNode(o);
      for (let q = o; q && !stops.has(q); q = Reflect.getPrototypeOf(q)) for (const key of Reflect.ownKeys(q)) {
        if (typeof key !== 'string' || known.has(key) || key === 'constructor') continue;
        known.add(key);
        if (path === '' && (OURS.test(key) || /^\d+$/.test(key))) continue;
        const d = Reflect.getOwnPropertyDescriptor(q, key);
        // Constants on a prototype belong to the shape.
        if (!d || (!d.get && q !== o && typeof d.value !== 'object')) continue;
        const at = path ? `${path}.${key}` : key;
        if (rules.value(at)) continue;
        if (typeof d.value === 'function') { if (path === '') statics(d.value, key); continue; }
        let v;
        try { v = d.get || q !== o ? o[key] : d.value; } catch (e) { out[at] = thrown(e); continue; }
        if (typeof v === 'function') { out[at] = ['function', v.name]; continue; } // an on... that somebody has set
        if (node && typeof v === 'object' && v !== null && !is(v, 'DOMTokenList')) { out[at] = isNode(v) ? ['element', v.nodeName, v.id ?? ''] : ['object', tagOf(v)]; continue; }
        note(at, v, depth);
      }
    }
    /** Getters on the interfaces themselves, such as Notification.permission. */
    function statics(fn, name) {
      let keys; try { keys = Reflect.ownKeys(fn); } catch { return; }
      for (const key of keys) {
        if (typeof key !== 'string') continue;
        const d = Reflect.getOwnPropertyDescriptor(fn, key);
        if (!d?.get) continue;
        try { note(`${name}.${key}`, fn[key], 1); } catch (e) { out[`${name}.${key}`] = thrown(e); }
      }
    }
    return { out, walk, note };
  }

  const values = g => { const r = reader(g); r.walk(g, '', 0); return r.out; };

  // ---- objects made for the purpose ----
  /** What a constructor is offered, one after the other, until it takes something. The word stands in the path. */
  const OFFERS = [['', () => []], ['function', () => [() => {}]], ['text', () => ['x']], ['object', () => [{}]], ['text, object', () => ['x', {}]], ['link', () => ['https://x.invalid/']], ['list', () => [[]]], ['number', () => [1]], ['text, text', () => ['x', 'x']], ['number, number', () => [1, 1]]];
  /** Objects that come out of a function instead of a constructor. */
  const MAKERS = {
    'canvas.getContext(2d)': g => g.document.createElement('canvas').getContext('2d'), 'canvas.getContext(bitmaprenderer)': g => g.document.createElement('canvas').getContext('bitmaprenderer'), 'OffscreenCanvas.getContext(2d)': g => new g.OffscreenCanvas(1, 1).getContext('2d'), 'measureText()': g => new g.OffscreenCanvas(1, 1).getContext('2d').measureText('Hxg'),
    'document.createRange()': g => g.document.createRange(), 'document.createTreeWalker()': g => g.document.createTreeWalker(g.document.createElement('p')), 'document.createAttribute()': g => g.document.createAttribute('x'), 'element.attachShadow()': g => g.document.createElement('div').attachShadow({ mode: 'open' }), 'element.animate()': g => g.document.createElement('div').animate([], 1),
    'matchMedia(all)': g => g.matchMedia('all'), 'video.getVideoPlaybackQuality()': g => g.document.createElement('video').getVideoPlaybackQuality(), 'video.addTextTrack()': g => g.document.createElement('video').addTextTrack('captions'),
    'peer.addTransceiver()': g => { const pc = new g.RTCPeerConnection(), t = pc.addTransceiver('video'); pc.close(); return t; }, 'peer.createDataChannel()': g => { const pc = new g.RTCPeerConnection(), c = pc.createDataChannel('x'); pc.close(); return c; }
  };
  const audioMakers = g => { if (typeof g.OfflineAudioContext !== 'function') return []; const ctx = new g.OfflineAudioContext(1, 100, 44100), names = []; for (let q = Reflect.getPrototypeOf(ctx); q; q = Reflect.getPrototypeOf(q)) for (const k of Object.getOwnPropertyNames(q)) if (/^create/.test(k)) names.push(k); return names.map(k => [`audio.${k}()`, () => (k === 'createBuffer' ? ctx[k](1, 1, 44100) : ctx[k]())]); };

  /** `new X()` for every interface; how it refuses is an answer too. */
  function madeObjects(g) {
    // Errors carry the way they were made. Two steps of it show the format, and are the same each time.
    const { Error } = g, before = Error.stackTraceLimit;
    try { if (before !== undefined) Error.stackTraceLimit = 2; return makeAll(g); } finally { if (before !== undefined) Error.stackTraceLimit = before; }
  }
  function makeAll(g) {
    const out = { __proto__: null }, own = (path, made) => { const r = reader(g, made); r.note(path, made, DEPTH - 2); Object.assign(out, r.out); };
    for (const name of Object.getOwnPropertyNames(g)) {
      if (!/^(webkit)?[A-Z]/.test(name) || OURS.test(name)) continue;
      const C = Reflect.getOwnPropertyDescriptor(g, name)?.value;
      if (typeof C !== 'function' || !C.prototype || rules.value(`new ${name}()`)) continue;
      for (const [word, offer] of OFFERS) {
        let made;
        try { made = new C(...offer()); } catch (e) { if (word === '') out[`new ${name}()`] = thrown(e); if (/illegal constructor/i.test(e?.message)) break; continue; }
        own(`new ${name}(${word})`, made);
        try { if (typeof made.close === 'function' && !(typeof made.nodeType === 'number')) void Promise.resolve(made.close()).catch(() => {}); } catch { /* it was not open */ }
        break;
      }
    }
    for (const [path, make] of [...Object.entries(MAKERS), ...audioMakers(g)]) { if (!g.document && !/^Offscreen|^measure/.test(path)) continue; let made; try { made = make(g); } catch (e) { out[path] = thrown(e); continue; } if (made) own(path, made); }
    return out;
  }
  const TAGS = 'a abbr address area article aside audio b base bdi bdo blockquote body br button camera canvas caption center cite code col colgroup data datalist dd del details dfn dialog dir div dl dt em embed fencedframe fieldset figcaption figure font footer form frame frameset h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe img input ins install kbd label legend li link main map mark marquee menu meta meter microphone model nav noscript object ol optgroup option output p param picture pre progress q rp rt ruby s samp script search section select selectedcontent selectlist slot small source span strike strong style sub summary sup table tbody td template textarea tfoot th thead time title tr track tt u ul var video wbr geolocation permission usermedia'.split(' ');
  const SVG = 'a animate animateMotion animateTransform circle clipPath defs desc ellipse feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feImage feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence filter foreignObject g image line linearGradient marker mask metadata mpath path pattern polygon polyline radialGradient rect script set stop style svg switch symbol text textPath title tspan use view'.split(' ');
  /** Every kind of element with its start values, as far as they differ from those of an element nobody knows. */
  function madeElements(g) {
    const out = { __proto__: null }, doc = g.document;
    if (!doc) return null;
    const read = el => { const r = reader(g, el), all = { __proto__: null }; r.walk(el, '', DEPTH - 1); for (const [k, v] of Object.entries(r.out)) all[k] = v; return all; };
    const base = read(doc.createElement('arena-unknown'.replace('-', '')));
    out['<unknown>'] = base;
    const ns = 'http://www.w3.org/', all = [...TAGS.map(t => [t, () => doc.createElement(t)]), ...SVG.map(t => [`svg:${t}`, () => doc.createElementNS(`${ns}2000/svg`, t)]), ['math:math', () => doc.createElementNS(`${ns}1998/Math/MathML`, 'math')], ['math:mi', () => doc.createElementNS(`${ns}1998/Math/MathML`, 'mi')]];
    for (const [tag, make] of all) {
      const el = make(), mine = { interface: tagOf(el) };
      try { for (const [k, v] of Object.entries(read(el))) if (JSON.stringify(v) !== JSON.stringify(base[k])) mine[k] = v; } catch (e) { mine.failed = thrown(e); }
      out[`<${tag}>`] = mine;
    }
    return out;
  }

  // ---- functions that answer without asking anybody ----
  const PERMISSIONS = ['accelerometer', 'ambient-light-sensor', 'background-fetch', 'background-sync', 'bluetooth', 'camera', 'captured-surface-control', 'clipboard-read', 'clipboard-write', 'display-capture', 'fullscreen', 'geolocation', 'gyroscope', 'idle-detection', 'keyboard-lock', 'local-fonts', 'local-network', 'local-network-access', 'loopback-network', 'magnetometer', 'microphone', 'midi', 'nfc', 'notifications', 'payment-handler', 'periodic-background-sync', 'persistent-storage', 'pointer-lock', 'push', 'screen-wake-lock', 'smart-card', 'speaker-selection', 'storage-access', 'system-wake-lock', 'top-level-storage-access', 'web-app-installation', 'web-printing', 'window-management', 'xr-spatial-tracking', 'hand-tracking', 'automatic-fullscreen'];
  const VIDEO = ['avc1.42001f', 'avc1.640033', 'hev1.1.6.L120.90', 'hev1.2.4.L153.B0', 'vp8', 'vp09.00.10.08', 'vp09.02.10.10', 'av01.0.08M.08', 'av01.0.08M.10'];
  const each = async (list, ask) => Object.fromEntries(await Promise.all(list.map(async k => { try { return [k, await ask(k)]; } catch (e) { return [k, { throws: String(e?.name) }]; } })));
  // ---- measured, not asked: numbers of the engine and widths of text ----
  // The arguments and the fonts are those that published fingerprints use (FingerprintJS 4.6, CreepJS), and ours.
  const FONTS = ['ARNO PRO', 'Agency FB', 'Aldhabi', 'American Typewriter Semibold', 'Amiri', 'Arabic Typesetting', 'Arial', 'Arial Black', 'Arial Unicode MS', 'Arimo', 'AvantGarde Bk BT', 'Bahnschrift', 'Bai Jamjuree', 'BankGothic Md BT', 'Batang', 'Bitstream Vera Sans Mono', 'Calibri', 'Cambria', 'Cambria Math', 'Candara', 'Century', 'Century Gothic', 'Chakra Petch', 'Charmonman', 'Chilanka', 'Clarendon', 'Comic Sans MS', 'Consolas', 'Constantia', 'Corbel', 'Courier New', 'Cousine', 'Dancing Script', 'DejaVu Sans', 'DengXian', 'Droid Sans Mono', 'EUROSTILE', 'Ebrima', 'FangSong', 'Franklin Gothic', 'Franklin Gothic Medium', 'Futura Bk BT', 'Futura Bold', 'Futura Md BT', 'GOTHAM', 'Gabriola', 'Gadugi', 'Galvji', 'Geneva', 'Gentium Book Basic', 'Georgia', 'Gill Sans', 'HELV', 'Haettenschweiler', 'Helvetica Neue', 'HoloLens MDL2 Assets', 'Humanst521 BT', 'Impact', 'InaiMathi Bold', 'Ink Free', 'Javanese Text', 'Jomolhari', 'KACSTOffice', 'KaiTi', 'Kodchasan', 'Kohinoor Devanagari Medium', 'Leelawadee', 'Leelawadee UI', 'Letter Gothic', 'Levenim MT', 'Liberation Mono', 'Lucida Bright', 'Lucida Console', 'Lucida Sans', 'Lucida Sans Unicode', 'Luminari', 'MONO', 'MS Gothic', 'MS Mincho', 'MS Outlook', 'MS Reference Specialty', 'MS UI Gothic', 'MT Extra', 'MV Boli', 'MYRIAD PRO', 'Malgun Gothic', 'Marlett', 'Meiryo UI', 'Menlo', 'Microsoft Himalaya', 'Microsoft JhengHei', 'Microsoft Uighur', 'Microsoft YaHei', 'MingLiU-ExtB', 'Minion Pro', 'Monotype Corsiva', 'MuktaMahee Regular', 'Myanmar Text', 'Nirmala UI', 'Noto Color Emoji', 'OpenSymbol', 'PMingLiU', 'Palatino Linotype', 'PingFang HK Light', 'PingFang SC', 'Pristina', 'Roboto', 'SCRIPTINA', 'Segoe Fluent Icons', 'Segoe MDL2 Assets', 'Segoe Print', 'Segoe UI', 'Segoe UI Emoji', 'Segoe UI Light', 'Serifa', 'SignPainter-HouseScript Semibold', 'SimHei', 'SimSun', 'Sitka', 'Small Fonts', 'Source Code Pro', 'Staccato222 BT', 'Sylfaen', 'TRAJAN PRO', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Ubuntu', 'Univers CE 55 Medium', 'Verdana', 'Vrinda', 'Webdings', 'Yu Gothic', 'ZWAdobeF', 'sans-serif-thin'];
  /** Every constant of WebGL and of its extensions is asked for as a setting; most are none and answer nothing. */
  function webglValues(g) {
    const out = { __proto__: null }, open = v => (ArrayBuffer.isView(v) ? Array.from(v) : v !== null && typeof v === 'object' && !Array.isArray(v) ? tagOf(v) : v);
    for (const kind of ['webgl', 'webgl2']) {
      const gl = (g.document ? Object.assign(g.document.createElement('canvas'), { width: 1, height: 1 }) : new g.OffscreenCanvas(1, 1)).getContext(kind), seen = new Map();
      if (!gl) { out[kind] = null; continue; }
      const mine = out[kind] = { interface: tagOf(gl) }, ask = v => { if (!seen.has(v)) seen.set(v, open(gl.getParameter(v))); return seen.get(v); };
      for (let q = Reflect.getPrototypeOf(gl); q && q !== Object.prototype; q = Reflect.getPrototypeOf(q)) for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(q))) {
        if (d.get && k !== 'canvas') mine[k] = plain(gl[k]);
        else if (typeof d.value === 'number' && d.value > 1) { const v = ask(d.value); if (v !== null) mine[k] = v; }
      }
      for (const e of gl.getSupportedExtensions() ?? []) { const x = gl.getExtension(e); for (const k in x) if (typeof x[k] === 'number' && x[k] > 1) { const v = ask(x[k]); if (v !== null) mine[`${e}.${k}`] = v; } }
      if (gl.getInternalformatParameter) for (const f of ['RGBA8', 'RGB10_A2', 'RGBA16F', 'DEPTH_COMPONENT24', 'DEPTH24_STENCIL8']) mine[`samples.${f}`] = Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER, gl[f], gl.SAMPLES) ?? []);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    return out;
  }
  /** What the browser knows of the history of its time zone; and its own words for the same few things. */
  function zoneValues(g) { const at = (y, m) => new g.Date(y, m, 1); return Object.fromEntries([1113, 1600, 1850, 1883, 1900, 1918, 1930, 1942, 1950, 1970, 1975, 1985, 1995, 2005, 2010, 2016, 2026, 2040].map(y => [y, [0, 6].flatMap(m => [at(y, m).getTimezoneOffset(), at(y, m).getTime()])])); }
  // Mixed scripts exercise locale-specific collation, independent of the page language.
  const COLLATION_SAMPLE = ['z', 'ä', 'a', 'Z', '\u4e2d', '\u4e00'];
  function wordValues(g) {
    const I = g.Intl, d = 963644400000, one = f => { try { return f(); } catch (e) { return thrown(e); } };
    return { month: one(() => new I.DateTimeFormat(undefined, { month: 'long', timeZoneName: 'long' }).format(d)), date: one(() => new I.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'full' }).format(d)), language: one(() => new I.DisplayNames(undefined, { type: 'language' }).of('en-US')), region: one(() => new I.DisplayNames(undefined, { type: 'region' }).of('CN')), list: one(() => new I.ListFormat(undefined, { style: 'long', type: 'disjunction' }).format(['0', '1'])), number: one(() => new I.NumberFormat(undefined, { notation: 'compact', compactDisplay: 'long' }).format(21000000)), money: one(() => new I.NumberFormat(undefined, { style: 'currency', currency: 'CNY' }).format(-1234.5)), plural: one(() => new I.PluralRules().select(1)), relative: one(() => new I.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'long' }).format(1, 'year')), duration: one(() => new I.DurationFormat(undefined, { style: 'long' }).format({ hours: 1, minutes: 46 })), date_locale: one(() => new g.Date(d).toLocaleString()), sorted: one(() => [...COLLATION_SAMPLE].sort(new I.Collator().compare).join('')) };
  }
  const rest = () => new Promise(ok => setTimeout(ok));
  /** Widths of one text in every font of the list, over three general families; only fonts that change one are written down. */
  async function fontWidths(g) {
    const ctx = g.document.createElement('canvas').getContext('2d'), text = 'mmMwWLliI0O&1', families = ['monospace', 'sans-serif', 'serif'], width = font => { ctx.font = `48px ${font}`; return ctx.measureText(text).width; }, plain = families.map(width), found = {};
    let since = performance.now();
    for (const f of FONTS) { const w = families.map(b => width(`"${f}", ${b}`)); if (w.some((v, i) => v !== plain[i])) found[f] = w; if (performance.now() - since > 20) { await rest(); since = performance.now(); } }
    // Fonts of signs have no letters and so no width of their own; whether one is installed the browser says when it is to load it.
    const loaded = (await Promise.all(FONTS.map(f => new g.FontFace('arena', `local("${f}")`).load().then(() => f, () => null)))).filter(Boolean);
    return { text, families, plain, found, loaded, asked: FONTS };
  }
  const STYLES = { default: {}, 'body of Apple': { font: '-apple-system-body' }, 'one pixel': { 'font-size': '1px' }, ...Object.fromEntries(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'math', 'emoji', 'fangsong', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded'].map(f => [f, { 'font-family': f }])) };
  /** Width of a text in the fonts that the settings of the browser choose, also without the scale of the screen. */
  function styleWidths(g) {
    const box = g.document.createElement('div'), out = { __proto__: null }; box.dataset.arena = 'probe'; for (const [k, v] of [['all', 'initial'], ['position', 'absolute'], ['visibility', 'hidden'], ['text-size-adjust', 'none']]) box.style.setProperty(k, v, 'important');
    const spans = Object.entries(STYLES).map(([name, style]) => { const s = g.document.createElement('span'); s.textContent = 'mmMwWLliI0fiflO&1'; s.style.setProperty('white-space', 'nowrap'); for (const [k, v] of Object.entries(style)) s.style.setProperty(k, v); box.append(g.document.createElement('br'), s); return [name, s]; });
    g.document.body.append(box);
    for (const zoom of new Set([1, 1 / g.devicePixelRatio])) { box.style.zoom = String(zoom); out[`zoom ${zoom === 1 ? '1' : '1/scale'}`] = Object.fromEntries(spans.map(([name, s]) => [name, s.getBoundingClientRect().width])); }
    box.remove(); return out;
  }
  /** Every function of Math at the same arguments: the last digits differ between engines, compilers and processors. */
  function mathValues(g) {
    const M = g.Math, C = Object.fromEntries(['E', 'LN2', 'LN10', 'LOG2E', 'LOG10E', 'PI', 'SQRT1_2', 'SQRT2'].map(k => [k, M[k]])), of = (list, k) => list.map(n => [`${n}*${k}`, n * C[k]]);
    const args = [...[0.123, 0.12312423423423424, 0.5, 1, 2, 10, 10.000000000123, 100, 1e154, 1e300, 1e308, -1e300, -1e308, 5.860847362277284e+38].map(n => [String(n), n]), ...Object.entries(C), ...of([6, 13, 34, 39, 57], 'E'), ...of([6, 11, 21, 35, 51], 'LN2'), ...of([10, 21, 43, 110, 492], 'LOG2E'), ...of([2, 7, 10, 17], 'LOG10E'), ...of([17, 21, 25, 502], 'SQRT2'), ...of([2, 21, 34, 35, 50], 'SQRT1_2')];
    const text = v => (typeof v !== 'number' ? typeof v : Object.is(v, -0) ? '-0' : Number.isFinite(v) ? v : String(v)), values = { __proto__: null };
    for (const k of Object.getOwnPropertyNames(M)) if (typeof M[k] === 'function' && M[k].length === 1) { try { values[k] = args.map(([, n]) => text(M[k](n))); } catch (e) { values[k] = String(e?.name); } }
    const pairs = [[1e-310, 2], [C.PI, 2], [6 * C.PI, -100], [5.860847362277284e+38, 5.860847362277284e+38], [0.123, -100], [2e-3, -100], ...Object.values(C).flatMap(c => [[c, -100], [2 * c, -100]])];
    for (const k of ['atan2', 'hypot', 'pow']) values[k] = pairs.map(([a, b]) => text(M[k](a, b)));
    values['hypot(1..6)'] = text(M.hypot(1, 2, 3, 4, 5, 6));
    return { args: args.map(([name]) => name), pairs, ...values };
  }

  /** name as the gate knows it -> what is asked. `g` is the global of the realm. */
  const CALLS = {
    'document.hasFocus': g => g.document.hasFocus(), 'document.hasStorageAccess': g => g.document.hasStorageAccess(), 'document.hasUnpartitionedCookieAccess': g => g.document.hasUnpartitionedCookieAccess(),
    'document.getAnimations': g => g.document.getAnimations().length, 'document.getRootNode': g => g.document.getRootNode() === g.document, 'document.hasChildNodes': g => g.document.hasChildNodes(),
    'document.queryCommandSupported': g => ['copy', 'cut', 'paste', 'undo', 'bold', 'insertText', 'insertHTML', 'styleWithCSS', 'enableObjectResizing', 'defaultParagraphSeparator'].filter(k => g.document.queryCommandSupported(k)),
    'document.implementation.hasFeature': g => g.document.implementation.hasFeature(),
    'document.createEvent(kinds)': g => Object.fromEntries(['AnimationEvent', 'BeforeUnloadEvent', 'CompositionEvent', 'CustomEvent', 'DeviceMotionEvent', 'DeviceOrientationEvent', 'DragEvent', 'ErrorEvent', 'Event', 'FocusEvent', 'HashChangeEvent', 'KeyboardEvent', 'MessageEvent', 'MouseEvent', 'MouseWheelEvent', 'PointerEvent', 'StorageEvent', 'TextEvent', 'TouchEvent', 'TransitionEvent', 'UIEvent', 'WheelEvent'].map(k => { try { return [k, tagOf(g.document.createEvent(k))]; } catch (e) { return [k, thrown(e)]; } })),
    'document.featurePolicy.features': g => g.document.featurePolicy.features(), 'document.featurePolicy.allowedFeatures': g => g.document.featurePolicy.allowedFeatures(), 'document.featurePolicy.allowsFeature': g => g.document.featurePolicy.features().filter(f => g.document.featurePolicy.allowsFeature(f)).length, 'document.featurePolicy.getAllowlistForFeature': g => Object.fromEntries(g.document.featurePolicy.features().map(f => [f, g.document.featurePolicy.getAllowlistForFeature(f)])),
    'navigation.entries': g => g.navigation.entries().length, 'history.length': g => g.history.length,
    'navigator.scheduling.isInputPending': g => g.navigator.scheduling.isInputPending(), 'navigator.ink.requestPresenter': g => g.navigator.ink.requestPresenter(),
    'navigator.mediaCapabilities.decodingInfo': g => each(VIDEO, async k => { const r = await g.navigator.mediaCapabilities.decodingInfo({ type: 'file', video: { contentType: `video/${/^v|av01/.test(k) ? 'webm' : 'mp4'}; codecs="${k}"`, width: 3840, height: 2160, bitrate: 2e7, framerate: 60 } }); return [r.supported, r.smooth, r.powerEfficient]; }),
    'navigator.mediaCapabilities.encodingInfo': g => each(['video/webm; codecs="vp9"', 'video/mp4; codecs="avc1.640028"', 'video/webm; codecs="av01.0.08M.08"'], async contentType => { const r = await g.navigator.mediaCapabilities.encodingInfo({ type: 'record', video: { contentType, width: 1920, height: 1080, bitrate: 8e6, framerate: 30 } }); return [r.supported, r.smooth, r.powerEfficient]; }),
    'navigator.permissions.query': g => each(PERMISSIONS, async name => (await g.navigator.permissions.query({ name })).state),
    'navigator.webkitTemporaryStorage.queryUsageAndQuota': g => new Promise((ok, no) => g.navigator.webkitTemporaryStorage.queryUsageAndQuota((usage, quota) => ok({ usage, quota }), no)),
    'navigator.windowControlsOverlay.getTitlebarAreaRect': g => g.navigator.windowControlsOverlay.getTitlebarAreaRect(),
    'navigator.getGamepads': g => g.navigator.getGamepads(), 'navigator.javaEnabled': g => g.navigator.javaEnabled(), 'navigator.canShare': g => [g.navigator.canShare(), g.navigator.canShare({ text: 'x' })], 'navigator.getBattery': g => g.navigator.getBattery(), 'navigator.getInstalledRelatedApps': g => g.navigator.getInstalledRelatedApps(),
    'navigator.requestMediaKeySystemAccess': g => each(['com.widevine.alpha', 'com.widevine.alpha.experiment', 'com.microsoft.playready', 'com.microsoft.playready.recommendation', 'org.w3.clearkey'], async k => { const a = await g.navigator.requestMediaKeySystemAccess(k, [{ initDataTypes: ['cenc'], videoCapabilities: ['', 'SW_SECURE_CRYPTO', 'SW_SECURE_DECODE', 'HW_SECURE_CRYPTO', 'HW_SECURE_ALL'].map(robustness => ({ contentType: 'video/mp4; codecs="avc1.42E01E"', robustness })) }]), c = a.getConfiguration(); return { ...c, videoCapabilities: c.videoCapabilities.map(v => v.robustness) }; }),
    'navigator.bluetooth.getAvailability': g => g.navigator.bluetooth.getAvailability(), 'navigator.keyboard.getLayoutMap': g => g.navigator.keyboard.getLayoutMap(), 'navigator.managed.getManagedConfiguration': g => g.navigator.managed.getManagedConfiguration(['x']),
    // Without a permission the names and numbers of the devices are empty; if somebody gave one earlier they stay out.
    'navigator.mediaDevices.enumerateDevices': async g => (await g.navigator.mediaDevices.enumerateDevices()).map(d => ({ kind: d.kind, label: d.label.length, id: d.deviceId.length, group: d.groupId.length })), 'navigator.mediaDevices.getSupportedConstraints': g => g.navigator.mediaDevices.getSupportedConstraints(),
    'navigator.serviceWorker.getRegistration': async g => Boolean(await g.navigator.serviceWorker.getRegistration()), 'navigator.serviceWorker.getRegistrations': async g => (await g.navigator.serviceWorker.getRegistrations()).length,
    'navigator.userAgentData.getHighEntropyValues': g => g.navigator.userAgentData.getHighEntropyValues(['architecture', 'bitness', 'formFactors', 'fullVersionList', 'model', 'platform', 'platformVersion', 'uaFullVersion', 'wow64']),
    'navigator.locks.query': g => g.navigator.locks.query(), 'navigator.storage.estimate': g => g.navigator.storage.estimate(), 'navigator.storage.persisted': g => g.navigator.storage.persisted(), 'navigator.storage.getDirectory': async g => (await g.navigator.storage.getDirectory()).kind,
    'navigator.gpu.getPreferredCanvasFormat': g => g.navigator.gpu.getPreferredCanvasFormat(),
    'navigator.gpu.requestAdapter': g => g.navigator.gpu.requestAdapter(),
    'navigator.hid.getDevices': async g => (await g.navigator.hid.getDevices()).length, 'navigator.usb.getDevices': async g => (await g.navigator.usb.getDevices()).length,
    'navigator.xr.isSessionSupported': g => each(['inline', 'immersive-vr', 'immersive-ar'], k => g.navigator.xr.isSessionSupported(k)), 'navigator.storageBuckets.keys': async g => (await g.navigator.storageBuckets.keys()).length, 'navigator.contacts.getProperties': g => g.navigator.contacts.getProperties(),
    'performance.getEntries': g => g.performance.getEntries().map(e => ({ ...e.toJSON(), interface: tagOf(e) })), 'performance.getEntriesByType': g => (g.PerformanceObserver?.supportedEntryTypes ?? []).map(k => [k, g.performance.getEntriesByType(k).length]), 'performance.getEntriesByName': g => g.performance.getEntriesByName('first-paint').length,
    'trustedTypes.getTypeMapping': g => g.trustedTypes.getTypeMapping(), 'indexedDB.databases': async g => (await g.indexedDB.databases()).length, 'caches.keys': async g => (await g.caches.keys()).length, 'cookieStore.getAll': async g => (await g.cookieStore.getAll()).length,
    'chrome.loadTimes': g => g.chrome.loadTimes(), 'chrome.csi': g => g.chrome.csi(), 'chrome.app.getDetails': g => g.chrome.app.getDetails(), 'chrome.app.getIsInstalled': g => g.chrome.app.getIsInstalled(), 'chrome.app.runningState': g => g.chrome.app.runningState(), 'chrome.app.installState': g => new Promise(ok => g.chrome.app.installState(ok)),
    'speechSynthesis.getVoices': g => g.speechSynthesis.getVoices(), 'crypto.randomUUID': g => g.crypto.randomUUID().length,
    'Intl.supportedValuesOf': g => Object.fromEntries(['calendar', 'collation', 'currency', 'numberingSystem', 'timeZone', 'unit'].map(k => [k, g.Intl.supportedValuesOf(k).join(' ')])),
    'Intl.getCanonicalLocales': g => g.Intl.getCanonicalLocales(['EN-us', 'zh-CN']), 'Intl.resolvedOptions': g => Object.fromEntries(['DateTimeFormat', 'NumberFormat', 'Collator', 'PluralRules', 'RelativeTimeFormat', 'ListFormat', 'Segmenter', 'DurationFormat'].filter(k => g.Intl[k]).map(k => [k, new g.Intl[k]().resolvedOptions()])),
    'PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable': g => g.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(), 'PublicKeyCredential.isConditionalMediationAvailable': g => g.PublicKeyCredential.isConditionalMediationAvailable(), 'PublicKeyCredential.isExternalCTAP2SecurityKeySupported': g => g.PublicKeyCredential.isExternalCTAP2SecurityKeySupported(), 'PublicKeyCredential.getClientCapabilities': g => g.PublicKeyCredential.getClientCapabilities(),
    'RTCRtpSender.getCapabilities': g => ['audio', 'video'].map(k => g.RTCRtpSender.getCapabilities(k)), 'RTCRtpReceiver.getCapabilities': g => ['audio', 'video'].map(k => g.RTCRtpReceiver.getCapabilities(k)),
    'VideoDecoder.isConfigSupported': g => each(VIDEO.flatMap(c => ['prefer-hardware', 'prefer-software'].map(h => `${c} ${h}`)), async k => { const [codec, hardwareAcceleration] = k.split(' '); return (await g.VideoDecoder.isConfigSupported({ codec, hardwareAcceleration, codedWidth: 1920, codedHeight: 1080 })).supported; }),
    'VideoEncoder.isConfigSupported': g => each(VIDEO.flatMap(c => ['prefer-hardware', 'prefer-software'].map(h => `${c} ${h}`)), async k => { const [codec, hardwareAcceleration] = k.split(' '); return (await g.VideoEncoder.isConfigSupported({ codec, hardwareAcceleration, width: 1920, height: 1080, bitrate: 5e6, framerate: 30 })).supported; }),
    'AudioDecoder.isConfigSupported': g => each(['mp4a.40.2', 'opus', 'flac', 'mp3', 'ac-3', 'vorbis'], async codec => (await g.AudioDecoder.isConfigSupported({ codec, sampleRate: 48000, numberOfChannels: 2 })).supported), 'AudioEncoder.isConfigSupported': g => each(['mp4a.40.2', 'opus', 'flac'], async codec => (await g.AudioEncoder.isConfigSupported({ codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 })).supported),
    'ImageDecoder.isTypeSupported': g => each(['image/avif', 'image/webp', 'image/jxl', 'image/heic', 'image/gif', 'image/png'], k => g.ImageDecoder.isTypeSupported(k)),
    'MediaSource.isTypeSupported': g => VIDEO.filter(k => g.MediaSource.isTypeSupported(`video/${/^v|av01/.test(k) ? 'webm' : 'mp4'}; codecs="${k}"`)), 'MediaRecorder.isTypeSupported': g => VIDEO.filter(k => g.MediaRecorder.isTypeSupported(`video/${/^v|av01/.test(k) ? 'webm' : 'mp4'}; codecs="${k}"`)),
    'LanguageModel.availability': g => g.LanguageModel.availability(), 'Summarizer.availability': g => g.Summarizer.availability(), 'Writer.availability': g => g.Writer.availability(), 'Rewriter.availability': g => g.Rewriter.availability(), 'Proofreader.availability': g => g.Proofreader.availability(), 'LanguageDetector.availability': g => g.LanguageDetector.availability(), 'Translator.availability': g => g.Translator.availability({ sourceLanguage: 'en', targetLanguage: 'zh' }),
    'SubtleCrypto.supports': g => ['AES-GCM', 'Ed25519', 'X25519', 'X448', 'ML-DSA-65', 'ML-KEM-768', 'SHA3-256', 'ChaCha20-Poly1305'].map(k => [k, ['generateKey', 'digest', 'importKey'].map(op => { try { return g.SubtleCrypto.supports(op, k); } catch { return null; } })]),
    'ClipboardItem.supports': g => ['text/plain', 'text/html', 'image/png', 'image/svg+xml', 'web text/x'].filter(k => g.ClipboardItem.supports(k)), 'DigitalCredential.userAgentAllowsProtocol': g => ['openid4vp-v1-unsigned', 'org-iso-mdoc', 'openid4vci-v1'].filter(k => g.DigitalCredential.userAgentAllowsProtocol(k)),
    'PaymentRequest.getSecurePaymentConfirmationCapabilities': g => g.PaymentRequest.getSecurePaymentConfirmationCapabilities(), 'PaymentRequest.securePaymentConfirmationAvailability': g => g.PaymentRequest.securePaymentConfirmationAvailability(), 'Credential.isConditionalMediationAvailable': g => g.Credential.isConditionalMediationAvailable(),
    'SpeechRecognition.available': g => g.SpeechRecognition.available({ langs: ['en-US'], processLocally: true }),
    'HTMLScriptElement.supports': g => ['classic', 'module', 'importmap', 'speculationrules', 'webbundle'].filter(k => g.HTMLScriptElement.supports(k)), 'CSS.supports': g => ['selector(:has(a))', 'selector(::view-transition)', 'font-tech(color-COLRv1)', 'font-format(woff2)', '(-webkit-touch-callout: none)'].filter(k => g.CSS.supports(k)),
    'webgl(limits)': webglValues,
    'Atomics.isLockFree': g => [1, 2, 4, 8].map(k => g.Atomics.isLockFree(k)), 'WebAssembly.validate': g => g.WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])),
    'Math(values)': mathValues, 'Date(values)': zoneValues, 'Intl(values)': wordValues, 'document.fonts(widths)': fontWidths, 'document.body(widths)': styleWidths,
    'getComputedStyle(root)': g => { const s = g.getComputedStyle(g.document.documentElement); return Object.fromEntries(Array.from(s, k => [k, s.getPropertyValue(k)])); },
    // The names of all style properties hang on each style object, not on an interface, so the shape has not got them.
    'getComputedStyle(names)': g => { const own = []; for (const k in g.getComputedStyle(g.document.documentElement)) own.push(k); return { names: own }; },
    'getComputedStyle(button)': g => { const b = g.document.createElement('button'); b.dataset.arena = 'probe'; g.document.body.append(b); const s = g.getComputedStyle(b), out = Object.fromEntries(['font', 'color', 'background-color', 'border', 'padding', 'letter-spacing', 'appearance'].map(k => [k, s.getPropertyValue(k)])); b.remove(); return out; }
  };
  const has = (g, name) => { let o = g; for (const k of name.replace(/\(.*$/, '').split('.')) { try { o = o?.[k]; } catch { return false; } } return o !== undefined && o !== null; };
  /**
   * Questions that the browser as a whole, its graphics process or the system answers, the same in every realm; that the
   * realms agree about the graphics card is checked with webgl.offscreen and webgpu.adapter. Asked in the page alone: just after
   * a start the graphics process needs seconds for each round of them, and some of the others never answer in a Chrome that
   * lacks a component.
   */
  const PAGE_ONLY = /^(webgl|document\.fonts\(|Video|Audio(De|En)coder|MediaRecorder|LanguageModel|Summarizer|Writer|Rewriter|Proofreader|LanguageDetector|Translator|SpeechRecognition|PublicKeyCredential|Credential|DigitalCredential|PaymentRequest|navigator\.(mediaCapabilities|requestMediaKeySystemAccess|bluetooth|xr|getInstalledRelatedApps|managed))/;
  /** Of these, the ones that go to the graphics process: one after the other, or they hold up each other and the page. */
  const HEAVY = /^(webgl|Video|Audio(De|En)coder|MediaRecorder|navigator\.(mediaCapabilities|requestMediaKeySystemAccess|gpu\.requestAdapter))/;
  const early = new Map(), PATIENCE = 3000; // some never answer in a Chrome that lacks a component; every one that does took less than a second
  /** Asks the slow ones of the page at once, while it is still busy with other things. */
  function begin(g) { for (const [name, ask] of Object.entries(CALLS)) if (PAGE_ONLY.test(name) && !HEAVY.test(name) && has(g, name)) { const answer = Promise.resolve().then(() => ask(g)); answer.catch(() => {}); early.set(name, { answer, until: performance.now() + PATIENCE }); } }
  async function calls(g) {
    const out = { __proto__: null };
    const one = async ([name, ask]) => {
      if (!/^(Intl\.resolvedOptions|webgl)/.test(name) && !has(g, name)) return;
      if (name.startsWith('webgl') && !g.document && typeof g.OffscreenCanvas !== 'function') return;
      const path = name.endsWith(')') ? name : `${name}()`; // names that the gate does not look for end in a bracket
      out[path] = null; // keeps the order the same whichever answers first
      let answer;
      try { const first = early.get(name); answer = await within(first?.answer ?? Promise.resolve().then(() => ask(g)), first ? Math.max(100, first.until - performance.now()) : PATIENCE); } catch (e) { out[path] = thrown(e); return; }
      if (/\((values|widths|names|limits)\)$/.test(path)) { out[path] = answer; return; } // measured: a plain table already
      const r = reader(g); r.note(path, answer, 1);
      out[path] = r.out;
    };
    const all = Object.entries(CALLS).filter(([name]) => !PAGE_ONLY.test(name) || (g.document && g.top === g));
    const light = Promise.all(all.filter(([name]) => !HEAVY.test(name)).map(one));
    for (const entry of all.filter(([name]) => HEAVY.test(name))) await one(entry);
    await light;
    return out;
  }

  // ---- putting it together ----
  /** What is different on every page load, or whenever a window is moved. */
  const MOMENT = /^(performance|RegExp\.|(session|local)Storage|console\.memory|navigation|visualViewport|length$|screen(X|Y|Left|Top)$|(inner|outer)(Width|Height)$|scroll|page[XY]Offset|navigator\.(connection|userActivation|onLine|serviceWorker)|new Document\(\)\.lastModified|new PerformanceMark\(function\)\.navigationId|document\.(all$|cookie|lastModified|timeline|referrer|hidden|visibilityState|webkit(Hidden|VisibilityState)|readyState|(documentElement|head|body)\.(inner|outer|text|child|last|client|scroll|offset)))/;
  function parts(all, nameOf) { const out = { __proto__: null }; for (const [k, v] of Object.entries(all)) (out[nameOf(k)] ??= { __proto__: null })[k] = v; return out; }
  const shapePart = path => { const k = path.replace(/[.(].*$/, ''); return `shape/${/^[A-F]/.test(k) ? 'A-F' : /^[G-N]/.test(k) ? 'G-N' : /^[O-Z]/.test(k) ? 'O-Z' : 'window'}`; };
  const valuePart = path => (MOMENT.test(path) ? 'values/moment' : path.startsWith('document.') ? 'values/document' : 'values/window');
  const callPart = path => (/^(Math|Date|Intl|document\.(fonts|body)|getComputedStyle)\((values|widths|names)\)/.test(path) ? 'calls/measured' : /^(performance|chrome\.(loadTimes|csi)|navigator\.(serviceWorker|storage|storageBuckets|webkitTemporaryStorage)|indexedDB|caches|cookieStore)\b/.test(path) ? 'calls/moment' : /^(navigator\.gpu|webgl)\b/.test(path) ? 'calls/gpu' : 'calls/answers');

  /** All parts of this realm: { name: JSON text }. `quick`: only what can be read in the same task, for a frame just made. */
  async function collect(g, { quick = false, sourceOf } = {}) {
    const shapes = shape(g, sourceOf), first = values(g);
    let drift = { __proto__: null }, made = { __proto__: null }, elements = null, answers = { __proto__: null };
    if (!quick) {
      made = madeObjects(g); elements = madeElements(g); answers = await calls(g);
      // What answers differently a moment later is kept with both answers and taken out of the rest.
      const compare = (one, two) => { for (const k of new Set([...Object.keys(one), ...Object.keys(two)])) if (JSON.stringify(one[k]) !== JSON.stringify(two[k])) { drift[k] = [one[k] ?? ['absent'], two[k] ?? ['absent']]; delete one[k]; } };
      compare(first, values(g)); compare(made, madeObjects(g));
    }
    const all = { ...parts(shapes, shapePart), ...parts({ ...first, ...Object.fromEntries(Object.entries(made).filter(([k]) => MOMENT.test(k))) }, valuePart), ...parts(Object.fromEntries(Object.entries(made).filter(([k]) => !MOMENT.test(k))), () => 'made/objects'), ...(elements ? { 'made/elements': elements } : {}), ...parts(answers, callPart), ...(Object.keys(drift).length ? { drift } : {}) };
    return Object.fromEntries(Object.entries(all).map(([k, v]) => [k, JSON.stringify(v)]));
  }
  root.ArenaSurface = { begin, collect, shape, values, calls, CALLS };
})(globalThis);
