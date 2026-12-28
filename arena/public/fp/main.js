// Window-only collectors: screen, WebGL in full, canvas, audio, fonts, media, WebRTC, storage, CSS and layout.
(() => {
  'use strict';
  // Fixed multilingual samples exercise font fallback. Changing them would change recorded measurements.
  const CANVAS_TEXT = 'Cwm fjordbank gly \u6e2f\u5c9b \ud83d\ude03';
  const METRICS_TEXT = 'Hxg\u4e2d';
  const SVG_TEXT = 'Cwm fjord \u6e2f\u5c9b \ud83d\ude03';
  const { hash } = ArenaEnv;
  const plain = v => (ArrayBuffer.isView(v) ? Array.from(v) : v === undefined ? null : v);
  const round = v => Math.round(v * 1000) / 1000;
  const holder = () => { const div = document.createElement('div'); div.dataset.arena = 'probe'; div.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden'; document.body.append(div); return div; };

  function screenPart(c) {
    c.probe('screen', 'window.size', () => ({ inner: [innerWidth, innerHeight], outer: [outerWidth, outerHeight], at: [screenX, screenY], client: [document.documentElement.clientWidth, document.documentElement.clientHeight] }));
    c.probe('screen', 'window.visualViewport', () => visualViewport && { width: round(visualViewport.width), height: round(visualViewport.height), scale: visualViewport.scale });
    c.probe('screen', 'screen.orientation', () => screen.orientation && { type: screen.orientation.type, angle: screen.orientation.angle });
    c.probe('screen', 'screen.avail_offset', () => [screen.availLeft ?? null, screen.availTop ?? null]);
    c.probe('screen', 'screen.isExtended', () => screen.isExtended ?? null);
    c.probe('screen', 'window.scrollbar_width', () => { const box = holder(); box.style.cssText += ';width:100px;height:100px;overflow:scroll'; const w = box.offsetWidth - box.clientWidth; box.remove(); return w; });
    const media = { 'color-gamut': ['rec2020', 'p3', 'srgb'], 'dynamic-range': ['high', 'standard'], pointer: ['fine', 'coarse', 'none'], 'any-pointer': ['fine', 'coarse', 'none'], hover: ['hover', 'none'], 'any-hover': ['hover', 'none'], 'prefers-color-scheme': ['dark', 'light'], 'prefers-reduced-motion': ['reduce', 'no-preference'], 'prefers-reduced-transparency': ['reduce', 'no-preference'], 'prefers-contrast': ['more', 'less', 'custom', 'no-preference'], 'forced-colors': ['active', 'none'], 'inverted-colors': ['inverted', 'none'], 'display-mode': ['fullscreen', 'standalone', 'browser'], update: ['fast', 'slow', 'none'] };
    c.probe('screen', 'media.queries', () => Object.fromEntries(Object.entries(media).map(([k, vs]) => [k, vs.filter(v => matchMedia(`(${k}: ${v})`).matches)])));
    // The media queries and the properties are answered by different parts of the browser.
    c.probe('screen', 'media.screen_agrees', () => ({ width: matchMedia(`(device-width: ${screen.width}px)`).matches, height: matchMedia(`(device-height: ${screen.height}px)`).matches, dpr: matchMedia(`(resolution: ${devicePixelRatio}dppx)`).matches, inner: matchMedia(`(width: ${innerWidth}px)`).matches }));
    // Asked of the style engine by a style sheet, not by matchMedia, which is what a script would replace.
    c.probe('screen', 'media.stylesheet_agrees', () => {
      const all = Object.entries(media).flatMap(([k, vs]) => vs.map(v => `(${k}: ${v})`)).concat(`(device-width: ${screen.width}px)`, `(device-height: ${screen.height}px)`, `(resolution: ${devicePixelRatio}dppx)`), sheet = new CSSStyleSheet(), box = holder();
      sheet.replaceSync(all.map((q, i) => `@media ${q} { [data-arena="probe"] { --arena-${i}: 1 } }`).join('\n'));
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      const style = getComputedStyle(box), differ = all.filter((q, i) => (style.getPropertyValue(`--arena-${i}`).trim() === '1') !== matchMedia(q).matches);
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet); box.remove();
      return { asked: all.length, differ };
    });
    c.probe('screen', 'media.queries_more', () => { const first = (list, make) => list.find(v => matchMedia(make(v)).matches) ?? null; return { monochrome: first([0, 1, 2, 4, 8, 10], v => `(monochrome: ${v})`), color: first([0, 1, 4, 5, 6, 8, 10, 12, 16], v => `(color: ${v})`), orientation: first(['landscape', 'portrait'], v => `(orientation: ${v})`), aspect: matchMedia(`(device-aspect-ratio: ${screen.width}/${screen.height})`).matches, grid: matchMedia('(grid)').matches, scripting: first(['enabled', 'initial-only', 'none'], v => `(scripting: ${v})`), video_range: first(['high', 'standard'], v => `(video-dynamic-range: ${v})`), overflow: first(['scroll', 'paged', 'none'], v => `(overflow-block: ${v})`), device_posture: first(['continuous', 'folded'], v => `(device-posture: ${v})`) }; });
    c.probe('screen', 'screen.frame', () => [screen.availTop ?? null, screen.width - screen.availWidth - (screen.availLeft ?? 0), screen.height - screen.availHeight - (screen.availTop ?? 0), screen.availLeft ?? null]);
    c.probe('screen', 'touch.support', () => ({ maxTouchPoints: navigator.maxTouchPoints, ontouchstart: 'ontouchstart' in window, touchEvent: typeof TouchEvent === 'function' }));
  }

  const GL_PARAMS = ('ACTIVE_TEXTURE ALIASED_LINE_WIDTH_RANGE ALIASED_POINT_SIZE_RANGE ALPHA_BITS ARRAY_BUFFER_BINDING BLEND BLEND_COLOR BLEND_DST_ALPHA BLEND_DST_RGB BLEND_EQUATION BLEND_EQUATION_ALPHA BLEND_EQUATION_RGB BLEND_SRC_ALPHA BLEND_SRC_RGB BLUE_BITS COLOR_CLEAR_VALUE COLOR_WRITEMASK CULL_FACE CULL_FACE_MODE DEPTH_BITS DEPTH_CLEAR_VALUE DEPTH_FUNC DEPTH_RANGE DEPTH_TEST DEPTH_WRITEMASK DITHER FRONT_FACE GENERATE_MIPMAP_HINT GREEN_BITS IMPLEMENTATION_COLOR_READ_FORMAT IMPLEMENTATION_COLOR_READ_TYPE LINE_WIDTH MAX_COMBINED_TEXTURE_IMAGE_UNITS MAX_CUBE_MAP_TEXTURE_SIZE MAX_FRAGMENT_UNIFORM_VECTORS MAX_RENDERBUFFER_SIZE MAX_TEXTURE_IMAGE_UNITS MAX_TEXTURE_SIZE MAX_VARYING_VECTORS MAX_VERTEX_ATTRIBS MAX_VERTEX_TEXTURE_IMAGE_UNITS MAX_VERTEX_UNIFORM_VECTORS MAX_VIEWPORT_DIMS PACK_ALIGNMENT RED_BITS RENDERER SAMPLES SAMPLE_BUFFERS SAMPLE_COVERAGE_VALUE SCISSOR_BOX SHADING_LANGUAGE_VERSION STENCIL_BITS STENCIL_FUNC SUBPIXEL_BITS UNPACK_ALIGNMENT VENDOR VERSION VIEWPORT').split(' ');
  const GL2_PARAMS = ('MAX_3D_TEXTURE_SIZE MAX_ARRAY_TEXTURE_LAYERS MAX_CLIENT_WAIT_TIMEOUT_WEBGL MAX_COLOR_ATTACHMENTS MAX_COMBINED_FRAGMENT_UNIFORM_COMPONENTS MAX_COMBINED_UNIFORM_BLOCKS MAX_COMBINED_VERTEX_UNIFORM_COMPONENTS MAX_DRAW_BUFFERS MAX_ELEMENTS_INDICES MAX_ELEMENTS_VERTICES MAX_ELEMENT_INDEX MAX_FRAGMENT_INPUT_COMPONENTS MAX_FRAGMENT_UNIFORM_BLOCKS MAX_FRAGMENT_UNIFORM_COMPONENTS MAX_PROGRAM_TEXEL_OFFSET MAX_SAMPLES MAX_SERVER_WAIT_TIMEOUT MAX_TEXTURE_LOD_BIAS MAX_TRANSFORM_FEEDBACK_INTERLEAVED_COMPONENTS MAX_TRANSFORM_FEEDBACK_SEPARATE_ATTRIBS MAX_TRANSFORM_FEEDBACK_SEPARATE_COMPONENTS MAX_UNIFORM_BLOCK_SIZE MAX_UNIFORM_BUFFER_BINDINGS MAX_VARYING_COMPONENTS MAX_VERTEX_OUTPUT_COMPONENTS MAX_VERTEX_UNIFORM_BLOCKS MAX_VERTEX_UNIFORM_COMPONENTS MIN_PROGRAM_TEXEL_OFFSET UNIFORM_BUFFER_OFFSET_ALIGNMENT').split(' ');

  function drawTriangle(gl) {
    const shader = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); return s; };
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 v;void main(){v=p;gl_Position=vec4(p,0.,1.);}'));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, 'precision highp float;varying vec2 v;void main(){gl_FragColor=vec4(sin(v.x*7.3)*.5+.5,cos(v.y*9.1)*.5+.5,fract(v.x*v.y*13.7),1.);}'));
    gl.linkProgram(program); gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.9, -0.8, 0.85, -0.6, 0.1, 0.95]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    gl.clearColor(0.1, 0.2, 0.3, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 3);
    const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
    gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return hash(pixels);
  }

  function webglPart(c) {
    for (const [kind, names] of [['webgl', GL_PARAMS], ['webgl2', [...GL_PARAMS, ...GL2_PARAMS]]]) {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
      let gl = null;
      try { gl = canvas.getContext(kind); } catch { /* counts as none */ }
      if (!gl) { c.add('webgl', `${kind}.available`, false); continue; }
      c.add('webgl', `${kind}.available`, true);
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      c.probe('webgl', `${kind}.unmasked_vendor`, () => info && gl.getParameter(info.UNMASKED_VENDOR_WEBGL));
      c.probe('webgl', `${kind}.unmasked_renderer`, () => info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
      c.probe('webgl', `${kind}.parameters`, () => Object.fromEntries(names.map(k => [k, plain(gl.getParameter(gl[k]))])));
      c.probe('webgl', `${kind}.extensions`, () => gl.getSupportedExtensions());
      c.probe('webgl', `${kind}.context_attributes`, () => gl.getContextAttributes());
      c.probe('webgl', `${kind}.shader_precision`, () => ['VERTEX_SHADER', 'FRAGMENT_SHADER'].flatMap(s => ['LOW_FLOAT', 'MEDIUM_FLOAT', 'HIGH_FLOAT', 'LOW_INT', 'MEDIUM_INT', 'HIGH_INT'].map(p => { const f = gl.getShaderPrecisionFormat(gl[s], gl[p]); return `${s[0]}.${p}=${f.rangeMin},${f.rangeMax},${f.precision}`; })));
      c.probe('webgl', `${kind}.anisotropy`, () => { const e = gl.getExtension('EXT_texture_filter_anisotropic'); return e && gl.getParameter(e.MAX_TEXTURE_MAX_ANISOTROPY_EXT); });
      c.probe('webgl', `${kind}.render_hash`, () => drawTriangle(gl));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }

  function draw(ctx) {
    ctx.fillStyle = '#f60'; ctx.fillRect(100, 1, 62, 20);
    ctx.fillStyle = '#069'; ctx.font = '11pt "no-such-font-123"'; ctx.fillText(CANVAS_TEXT, 2, 15);
    ctx.fillStyle = 'rgba(102, 204, 0, 0.2)'; ctx.font = '18pt Arial'; ctx.fillText(CANVAS_TEXT, 4, 45);
    ctx.globalCompositeOperation = 'multiply';
    for (const [color, x, y] of [['#f2f', 40, 40], ['#2ff', 80, 40], ['#ff2', 60, 80]]) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, 40, 0, Math.PI * 2, true); ctx.closePath(); ctx.fill(); }
    ctx.globalCompositeOperation = 'source-over';
    const g = ctx.createLinearGradient(150, 60, 290, 120); g.addColorStop(0, '#123456'); g.addColorStop(1, '#fedcba'); ctx.fillStyle = g; ctx.fillRect(150, 60, 140, 60);
  }

  function canvasPart(c) {
    const make = (w, h) => { const el = document.createElement('canvas'); el.width = w; el.height = h; return [el, el.getContext('2d', { willReadFrequently: true })]; };
    c.probe('canvas', 'canvas.image', () => { const [el, ctx] = make(300, 130); draw(ctx); const a = el.toDataURL(), b = el.toDataURL(); return { hash: hash(a), length: a.length, stable: a === b }; });
    c.probe('canvas', 'canvas.pixels', () => { const [, ctx] = make(300, 130); draw(ctx); const a = hash(ctx.getImageData(0, 0, 300, 130).data), b = hash(ctx.getImageData(0, 0, 300, 130).data); return { hash: a, stable: a === b }; });
    // One flat colour must read back exactly. Added noise shows here without knowing the device's true picture.
    c.probe('canvas', 'canvas.flat_fill_errors', () => { const [, ctx] = make(64, 64); ctx.fillStyle = 'rgb(120,130,140)'; ctx.fillRect(0, 0, 64, 64); const d = ctx.getImageData(0, 0, 64, 64).data; let bad = 0; for (let i = 0; i < d.length; i += 4) if (d[i] !== 120 || d[i + 1] !== 130 || d[i + 2] !== 140 || d[i + 3] !== 255) bad++; return bad; });
    c.probe('canvas', 'canvas.data_url_agrees', () => { const [el, ctx] = make(32, 32); ctx.fillStyle = '#0a7'; ctx.fillRect(0, 0, 32, 32); const [el2, ctx2] = make(32, 32); ctx2.putImageData(ctx.getImageData(0, 0, 32, 32), 0, 0); return el.toDataURL() === el2.toDataURL(); });
    c.probe('canvas', 'canvas.text_metrics', () => { const [, ctx] = make(10, 10); ctx.font = '16px sans-serif'; const m = ctx.measureText(METRICS_TEXT); return ['width', 'actualBoundingBoxAscent', 'actualBoundingBoxDescent', 'fontBoundingBoxAscent', 'fontBoundingBoxDescent', 'actualBoundingBoxLeft', 'actualBoundingBoxRight'].map(k => round(m[k] ?? -1)); });
    c.probe('canvas', 'canvas.winding', () => { const [, ctx] = make(20, 20); ctx.rect(0, 0, 10, 10); ctx.rect(2, 2, 6, 6); return !ctx.isPointInPath(5, 5, 'evenodd'); });
    c.later('canvas', 'canvas.formats', async () => { const [el, ctx] = make(8, 8); ctx.fillRect(0, 0, 4, 4); return Object.fromEntries(['image/webp', 'image/jpeg', 'image/avif'].map(t => [t, el.toDataURL(t).startsWith(`data:${t}`)])); });
  }

  function audioPart(c) {
    const render = async () => {
      const ctx = new OfflineAudioContext(1, 5000, 44100), osc = ctx.createOscillator(), comp = ctx.createDynamicsCompressor();
      osc.type = 'triangle'; osc.frequency.value = 10000;
      comp.threshold.value = -50; comp.knee.value = 40; comp.ratio.value = 12; comp.attack.value = 0; comp.release.value = 0.25;
      osc.connect(comp); comp.connect(ctx.destination); osc.start(0);
      const buffer = await ctx.startRendering(), direct = buffer.getChannelData(0), copy = new Float32Array(buffer.length);
      buffer.copyFromChannel(copy, 0);
      let sum = 0, differ = 0;
      for (let i = 4500; i < 5000; i++) sum += Math.abs(direct[i]);
      for (let i = 0; i < copy.length; i++) if (copy[i] !== direct[i]) differ++;
      return { sum: String(sum), differ, reduction: comp.reduction };
    };
    c.later('audio', 'audio.fingerprint', async () => { const a = await render(), b = await render(), d = await render(); return { ...a, stable: a.sum === b.sum && b.sum === d.sum }; }, 6000);
    // Silence must come back as zeros: noise that is added to every reading shows here without knowing the device.
    c.later('audio', 'audio.silence_errors', async () => { const ctx = new OfflineAudioContext(1, 2000, 44100), osc = ctx.createOscillator(), gain = ctx.createGain(); gain.gain.value = 0; osc.connect(gain); gain.connect(ctx.destination); osc.start(0); const data = (await ctx.startRendering()).getChannelData(0); let bad = 0; for (const v of data) if (v !== 0) bad++; return bad; });
    c.probe('audio', 'audio.node_defaults', () => { const ctx = new OfflineAudioContext(1, 100, 44100), nodes = { analyser: ctx.createAnalyser(), filter: ctx.createBiquadFilter(), compressor: ctx.createDynamicsCompressor(), oscillator: ctx.createOscillator(), source: ctx.createBufferSource(), destination: ctx.destination }, out = {}; for (const [k, node] of Object.entries(nodes)) for (const name in node) { const v = node[name]; if (v instanceof AudioParam) out[`${k}.${name}`] = [v.defaultValue, v.minValue, v.maxValue].map(x => Math.fround(x)); else if (typeof v === 'number' && !/^[A-Z_]+$/.test(name)) out[`${k}.${name}`] = v; } return { hash: hash(JSON.stringify(out)), count: Object.keys(out).length, max_channels: ctx.destination.maxChannelCount, analyser: [nodes.analyser.fftSize, nodes.analyser.minDecibels, nodes.analyser.maxDecibels] }; });
    c.probe('audio', 'audio.context', () => { const ctx = new AudioContext(), out = { sampleRate: ctx.sampleRate, baseLatency: ctx.baseLatency, outputLatency: ctx.outputLatency ?? null, maxChannelCount: ctx.destination.maxChannelCount, state: ctx.state }; void ctx.close(); return out; });
  }

  const FONTS = ['Arial', 'Arial Black', 'Bahnschrift', 'Calibri', 'Cambria', 'Cambria Math', 'Candara', 'Comic Sans MS', 'Consolas', 'Constantia', 'Corbel', 'Courier New', 'DengXian', 'Ebrima', 'FangSong', 'Franklin Gothic Medium', 'Gabriola', 'Georgia', 'HoloLens MDL2 Assets', 'Impact', 'Ink Free', 'KaiTi', 'Leelawadee UI', 'Lucida Console', 'Lucida Sans Unicode', 'Malgun Gothic', 'Microsoft Himalaya', 'Microsoft JhengHei', 'Microsoft YaHei', 'MingLiU-ExtB', 'MS Gothic', 'MV Boli', 'Nirmala UI', 'Palatino Linotype', 'Segoe Fluent Icons', 'Segoe MDL2 Assets', 'Segoe Print', 'Segoe UI', 'Segoe UI Emoji', 'SimHei', 'SimSun', 'Sitka', 'Sylfaen', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana', 'Webdings', 'Yu Gothic',
    'American Typewriter', 'Apple Color Emoji', 'Avenir', 'Avenir Next', 'Chalkboard', 'Futura', 'Geneva', 'Gill Sans', 'Helvetica', 'Helvetica Neue', 'Hiragino Sans', 'Hiragino Sans GB', 'Luminari', 'Menlo', 'Monaco', 'Optima', 'Palatino', 'PingFang SC', 'SF Pro', 'Skia', 'Songti SC', 'STHeiti', 'Zapfino',
    'Cantarell', 'DejaVu Sans', 'DejaVu Sans Mono', 'Droid Sans', 'Fira Code', 'FreeSans', 'Liberation Mono', 'Liberation Sans', 'Lohit Devanagari', 'Noto Color Emoji', 'Noto Sans', 'Noto Sans CJK SC', 'Noto Serif', 'Roboto', 'Ubuntu', 'Ubuntu Mono', 'WenQuanYi Micro Hei', 'WenQuanYi Zen Hei'];
  function fontPart(c) {
    const bases = ['monospace', 'sans-serif', 'serif'], text = 'mmMwWLliI0O&1';
    const byCanvas = () => { const ctx = document.createElement('canvas').getContext('2d'), width = f => { ctx.font = `48px ${f}`; return ctx.measureText(text).width; }, base = bases.map(width); return FONTS.filter(f => bases.some((b, i) => width(`"${f}", ${b}`) !== base[i])); };
    const byLayout = () => {
      const box = holder(), spans = [...bases.map(b => [null, b]), ...FONTS.flatMap(f => bases.map(b => [f, b]))].map(([f, b]) => { const s = document.createElement('span'); s.textContent = text; s.style.cssText = `position:absolute;font-size:48px;white-space:nowrap;font-family:${f ? `"${f}", ` : ''}${b}`; box.append(s); return [f, b, s]; });
      const base = Object.fromEntries(spans.slice(0, 3).map(([, b, s]) => [b, s.offsetWidth])), found = FONTS.filter(f => spans.some(([g, b, s]) => g === f && s.offsetWidth !== base[b]));
      box.remove();
      return found;
    };
    let canvasFonts = [];
    c.probe('fonts', 'fonts.by_canvas', () => (canvasFonts = byCanvas()));
    c.probe('fonts', 'fonts.by_layout', byLayout);
    c.probe('fonts', 'fonts.check_api', () => { const said = FONTS.filter(f => document.fonts.check(`16px "${f}"`)); return { listed: said.length, contradicts: canvasFonts.filter(f => !said.includes(f)) }; });
    c.probe('fonts', 'fonts.preferences', () => { const box = holder(), out = {}; for (const f of ['system-ui', 'ui-monospace', 'ui-serif', 'cursive', 'fantasy', 'emoji', 'math', 'serif', 'sans-serif', 'monospace', '-apple-system']) { const s = document.createElement('span'); s.textContent = 'mmMwWLliI0fiflO&1'; s.style.cssText = `font:48px ${f};white-space:nowrap`; box.append(s); out[f] = round(s.getBoundingClientRect().width); } box.remove(); return out; });
    c.probe('fonts', 'fonts.system', () => { const box = holder(), out = {}; for (const k of ['caption', 'icon', 'menu', 'message-box', 'small-caption', 'status-bar']) { box.style.font = k; const s = getComputedStyle(box); out[k] = `${s.fontSize} ${s.fontFamily}`; } box.remove(); return out; });
    c.probe('fonts', 'layout.emoji_rects', () => { const box = holder(); box.style.fontSize = '100px'; const out = ['\ud83d\ude03', '\ud83d\udc68\u200d\ud83d\udc69\u200d\ud83d\udc67', '\u2b50', '\ud83c\udff4\u200d\u2620\ufe0f'].map(e => { const s = document.createElement('span'); s.textContent = e; box.append(s); const r = s.getBoundingClientRect(); return [round(r.width), round(r.height)]; }); box.remove(); return out; });
  }

  function engineSurfacePart(c) {
    // Which names exist differs from version to version and between systems. Sorted, so that only the set counts.
    const names = list => { const own = list.filter(k => !/^(Arena\w+|\d+)$/.test(k)).sort(); return { count: own.length, hash: hash(own.join()), webkit: own.filter(k => /webkit/i.test(k)).length, moz: own.filter(k => /^moz/i.test(k)).length, apple: own.filter(k => /apple/i.test(k)).length }; };
    c.probe('other', 'window.key_hash', () => names(Object.getOwnPropertyNames(window)));
    c.probe('other', 'html.element_keys', () => { const all = []; for (const k in document.createElement('div')) all.push(k); return names(all); });
    c.probe('other', 'css.property_hash', () => { const s = getComputedStyle(document.body); return { computed: names(Array.from(s)), declared: names((() => { const all = []; for (const k in document.body.style) all.push(k); return all; })()) }; });
    c.probe('other', 'js.stack_depth', () => { let n = 0; const go = () => { n++; go(); }; try { go(); } catch (e) { return { depth: Math.round(n / 100) * 100, error: e.constructor.name, message: String(e.message).slice(0, 60) }; } return null; });
    c.probe('other', 'svg.text_rects', () => {
      const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), text = document.createElementNS(ns, 'text'); svg.dataset.arena = 'probe'; svg.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden';
      text.textContent = SVG_TEXT; text.style.font = '200px sans-serif'; svg.append(text); document.body.append(svg);
      const b = text.getBBox(), first = text.getExtentOfChar(0), out = { length: round(text.getComputedTextLength()), part: round(text.getSubStringLength(1, 5)), box: [b.x, b.y, b.width, b.height].map(round), char: [first.x, first.y, first.width, first.height].map(round) };
      out.agree = Math.abs(out.length - text.getSubStringLength(0, text.getNumberOfChars())) < 0.01; svg.remove();
      return out;
    });
    c.probe('other', 'platform.apple', () => ({ pay: (() => { const A = window.ApplePaySession; if (typeof A?.canMakePayments !== 'function') return 'no api'; try { return A.canMakePayments(); } catch (e) { return e.name; } })(), private_click: (() => { const a = document.createElement('a'); return a.attributionSourceId === undefined && a.attributionsourceid === undefined ? null : 'on'; })() }));
    // Elements that filter lists hide. Our own short list of plain names; which list was used is not worked out.
    c.probe('other', 'page.hidden_by_filters', () => { const box = holder(), list = ['adsbygoogle', 'ad-banner', 'ad_banner', 'sponsored-ad', 'textads', 'banner_ad', 'adbox', 'cookie-consent-banner', 'social-share-buttons']; const els = list.map(k => { const d = document.createElement('div'); d.className = k; d.id = `${k}-1`; d.textContent = '\u00a0'; d.style.cssText = 'width:20px;height:20px'; box.append(d); return d; }); const hidden = list.filter((_, i) => els[i].offsetHeight === 0 || getComputedStyle(els[i]).display === 'none'); box.remove(); return hidden; });
  }

  function layoutPart(c) {
    c.probe('other', 'layout.rects', () => {
      const box = holder(); box.style.cssText = 'position:absolute;left:10.7px;top:20.3px;width:33.33%;height:47.7px;transform:rotate(3.7deg) scale(1.13);visibility:hidden';
      const r = box.getBoundingClientRect(), l = box.getClientRects()[0], range = document.createRange(); range.selectNode(box); const k = range.getBoundingClientRect(), box4 = v => [v.x, v.y, v.width, v.height]; box.remove();
      return { hash: hash(box4(r).join()), rects_agree: box4(r).join() === box4(l).join(), range_agrees: box4(r).join() === box4(k).join(), sum_agrees: Math.abs(r.right - r.x - r.width) < 1e-6 };
    });
    c.probe('other', 'css.system_colors', () => { const box = holder(), out = {}; for (const k of ['ActiveText', 'ButtonFace', 'Canvas', 'CanvasText', 'GrayText', 'Highlight', 'HighlightText', 'LinkText', 'Mark', 'SelectedItem', 'AccentColor']) { box.style.color = ''; box.style.color = k; out[k] = getComputedStyle(box).color; } box.remove(); return out; });
    c.probe('other', 'css.features', () => ['aspect-ratio: 1', 'accent-color: red', 'text-wrap: pretty', 'anchor-name: --a', 'field-sizing: content', 'interpolate-size: allow-keywords', '-moz-appearance: none', '-webkit-touch-callout: none', 'corner-shape: squircle', 'animation-timeline: scroll()'].filter(p => CSS.supports(p)));
    c.probe('other', 'css.property_count', () => { const s = getComputedStyle(document.body); return { computed: s.length, style: Object.keys(CSSStyleDeclaration.prototype).length }; });
    c.probe('other', 'performance.memory', () => (performance.memory ? { limit: performance.memory.jsHeapSizeLimit } : null));
    c.probe('other', 'performance.navigation_timing', () => { const n = performance.getEntriesByType('navigation')[0]; return n && { protocol: n.nextHopProtocol, connect_ms: round(n.connectEnd - n.connectStart), tls_ms: round(n.connectEnd - n.secureConnectionStart), request_ms: round(n.responseStart - n.requestStart), dom_ms: round(n.domContentLoadedEventEnd - n.responseEnd), type: n.type, delivery: n.deliveryType ?? null }; });
    c.probe('other', 'window.vendor_flavors', () => ['chrome', 'safari', '__crWeb', '__gCrWeb', 'yandex', '__yb', '__ybro', '__firefox__', '__edgeTrackingPreventionStatistics', 'webkit', 'oprt', 'samsungAr', 'ucweb', 'UCShellJava', 'puffinDevice'].filter(k => window[k] !== undefined));
    c.probe('other', 'window.api_presence', () => Object.fromEntries(['SharedWorker', 'ContentIndex', 'ContactsManager', 'BarcodeDetector', 'EyeDropper', 'HID', 'Serial', 'USB', 'Bluetooth', 'PaymentRequest', 'PublicKeyCredential', 'ApplePaySession', 'LaunchQueue', 'DocumentPictureInPicture', 'FileSystemWritableFileStream', 'IdleDetector', 'VirtualKeyboard', 'DigitalCredential', 'LanguageModel', 'openDatabase'].map(k => [k, k in window])));
    c.probe('navigator', 'navigator.api_presence', () => Object.fromEntries(['share', 'canShare', 'setAppBadge', 'getBattery', 'getGamepads', 'vibrate', 'wakeLock', 'credentials', 'keyboard', 'contacts', 'usb', 'xr', 'ink', 'windowControlsOverlay', 'standalone', 'brave'].map(k => [k, k in navigator])));
    c.probe('navigator', 'navigator.plugins', () => ({ list: Array.from(navigator.plugins, p => ({ name: p.name, file: p.filename, types: Array.from(p, m => m.type) })), is_array: Object.prototype.toString.call(navigator.plugins), refresh: typeof navigator.plugins.refresh }));
    c.probe('navigator', 'navigator.mimeTypes', () => ({ list: Array.from(navigator.mimeTypes, m => m.type), consistent: Array.from(navigator.mimeTypes).every(m => m instanceof MimeType) && navigator.mimeTypes instanceof MimeTypeArray }));
    c.later('navigator', 'navigator.keyboard_layout', async () => { const map = await navigator.keyboard?.getLayoutMap?.(); return map ? hash([...map].sort().join()) : null; });
    c.later('navigator', 'navigator.battery', async () => { const b = await navigator.getBattery?.(); return b ? { charging: b.charging, full: b.level === 1, times: [b.chargingTime, b.dischargingTime].map(v => (v === Infinity ? 'infinity' : 'known')) } : null; });
  }

  function mediaPart(c) {
    c.later('media', 'media.devices', async () => { const list = await navigator.mediaDevices?.enumerateDevices(); if (!list) return null; const n = {}; for (const d of list) n[d.kind] = (n[d.kind] ?? 0) + 1; return { counts: n, labelled: list.some(d => d.label), groups: new Set(list.map(d => d.groupId)).size }; });
    c.probe('media', 'media.can_play', () => { const v = document.createElement('video'); return Object.fromEntries(['video/mp4; codecs="avc1.42E01E"', 'video/mp4; codecs="hvc1.1.6.L93.B0"', 'video/mp4; codecs="av01.0.05M.08"', 'video/webm; codecs="vp9"', 'video/ogg; codecs="theora"', 'audio/mp4; codecs="mp4a.40.2"', 'audio/mp4; codecs="ec-3"', 'audio/ogg; codecs="opus"', 'audio/flac', 'application/vnd.apple.mpegurl'].map(t => [t, v.canPlayType(t)])); });
    c.probe('media', 'media.source_types', () => { const M = window.MediaSource ?? window.ManagedMediaSource; return M ? { managed: 'ManagedMediaSource' in window, types: ['video/mp4; codecs="avc1.42E01E"', 'video/mp4; codecs="hev1.1.6.L93.B0"', 'video/mp4; codecs="dvh1.05.06"', 'video/mp4; codecs="av01.0.05M.08"', 'video/webm; codecs="vp8"', 'video/webm; codecs="vp09.00.10.08"', 'audio/mp4; codecs="mp4a.40.5"', 'audio/mp4; codecs="ac-3"', 'audio/mp4; codecs="flac"', 'audio/mpeg', 'video/mp2t; codecs="avc1.42E01E"'].filter(t => M.isTypeSupported(t)) } : null; });
    c.probe('media', 'media.recorder', () => (typeof MediaRecorder === 'function' ? ['video/webm;codecs=vp9', 'video/mp4;codecs=avc1', 'video/x-matroska;codecs=avc1', 'audio/webm;codecs=opus'].filter(t => MediaRecorder.isTypeSupported(t)) : null));
    c.later('media', 'media.decoding', async () => { const out = {}; for (const [k, type] of [['h264', 'video/mp4; codecs="avc1.640028"'], ['hevc', 'video/mp4; codecs="hvc1.1.6.L120.90"'], ['av1', 'video/mp4; codecs="av01.0.08M.08"']]) { const r = await navigator.mediaCapabilities.decodingInfo({ type: 'file', video: { contentType: type, width: 1920, height: 1080, bitrate: 8e6, framerate: 60 } }); out[k] = [r.supported, r.smooth, r.powerEfficient]; } return out; });
    c.later('media', 'media.speech_voices', async () => { if (!('speechSynthesis' in window)) return null; let v = speechSynthesis.getVoices(); if (!v.length) { await new Promise(r => { speechSynthesis.addEventListener('voiceschanged', r, { once: true }); setTimeout(r, 1500); }); v = speechSynthesis.getVoices(); } return { count: v.length, local: v.filter(x => x.localService).length, hash: hash(v.map(x => `${x.name}|${x.lang}`).sort().join()), default: v.find(x => x.default)?.lang ?? null }; });
    c.later('media', 'media.drm', async () => { const out = {}; for (const k of ['com.widevine.alpha', 'com.microsoft.playready', 'com.apple.fps', 'org.w3.clearkey']) { try { await navigator.requestMediaKeySystemAccess(k, [{ initDataTypes: ['cenc'], videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.42E01E"' }] }]); out[k] = true; } catch { out[k] = false; } } return out; });
  }

  /** Addresses are cut to /24 and /48 here already; the server cuts whatever is left. */
  const cut = text => text.replace(/\b(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}\b/g, '$1.0/24').replace(/\b([0-9a-f]{1,4}:[0-9a-f]{0,4}:[0-9a-f]{0,4}):[0-9a-f:]+/gi, '$1::/48').replace(/[0-9a-f-]{36}\.local/gi, '(mdns).local');
  function webrtcPart(c, stun) {
    c.later('webrtc', 'webrtc.offer', async () => { if (typeof RTCPeerConnection !== 'function') return null; const pc = new RTCPeerConnection(); pc.addTransceiver('audio'); pc.addTransceiver('video'); const { sdp } = await pc.createOffer(); pc.close(); const lines = sdp.split('\r\n'), codecs = [...new Set(lines.filter(l => l.startsWith('a=rtpmap:')).map(l => l.split(' ')[1]))]; return { codecs, extensions: hash(lines.filter(l => l.startsWith('a=extmap:')).map(l => l.split(' ')[1]).join()), fmtp: hash(lines.filter(l => l.startsWith('a=fmtp:')).join()) }; });
    c.later('webrtc', 'webrtc.candidates', async () => {
      if (typeof RTCPeerConnection !== 'function') return null;
      const pc = new RTCPeerConnection(stun ? { iceServers: [{ urls: stun }] } : {}), found = [], errors = [];
      pc.createDataChannel('probe');
      const finished = new Promise(r => { pc.onicecandidate = e => { if (!e.candidate) return r(); const k = e.candidate; if (k.candidate) found.push({ type: k.type, protocol: k.protocol, address: cut(k.address ?? '') }); }; setTimeout(r, 4000); });
      pc.onicecandidateerror = e => errors.push(e.errorCode);
      await pc.setLocalDescription(await pc.createOffer());
      await finished; pc.close();
      return { candidates: [...new Set(found.map(f => JSON.stringify(f)))].map(f => JSON.parse(f)), stun: Boolean(stun), errors: [...new Set(errors)] };
    }, 6000);
  }

  function storagePart(c) {
    for (const k of ['localStorage', 'sessionStorage']) c.probe('storage', `storage.${k}`, () => { window[k].setItem('arena-probe', '1'); const ok = window[k].getItem('arena-probe') === '1'; window[k].removeItem('arena-probe'); return ok; });
    c.later('storage', 'storage.indexedDB', () => new Promise(ok => { const r = indexedDB.open('arena-probe'); r.onsuccess = () => { r.result.close(); indexedDB.deleteDatabase('arena-probe'); ok(true); }; r.onerror = () => ok(false); }));
    c.probe('storage', 'storage.cookie_write', () => { document.cookie = 'arena_probe=1; SameSite=Lax; Secure; Max-Age=5'; const ok = document.cookie.includes('arena_probe=1'); document.cookie = 'arena_probe=; Max-Age=0; Secure'; return ok; });
    c.later('storage', 'storage.opfs', async () => Boolean(await navigator.storage?.getDirectory?.()));
  }

  window.ArenaMain = {
    async collect({ stun }) {
      const c = ArenaEnv.collector('main', 'page');
      screenPart(c); storagePart(c); engineSurfacePart(c); layoutPart(c); fontPart(c); canvasPart(c); webglPart(c); audioPart(c); mediaPart(c); webrtcPart(c, stun);
      await c.done();
      return c.items;
    }
  };
})();
