// The feature catalogue: one entry per thing that is collected. tools/render-catalog.mjs turns it into the table in
// design.md, and the end-to-end tests check it both ways: nothing is recorded that is not listed here, and everything
// listed here without `when` really arrives.
//   n names   c contract category   how it is read   tells: what it can give away   from: where the idea comes from
//   when: only recorded under this condition
import { defaultLang, texts } from '../i18n/index.mjs';
const { sources: S, signals } = texts[defaultLang];
const f = (n, c, text, from) => ({ n: [n].flat(), c, ...text, from });

export const FINGERPRINTS = [
  // ---- server side, passive ----
  f('headers.order', 'headers', signals['headers.order'], [S.TM, S.CREEP]),
  f('headers.*', 'headers', signals['headers.*'], [S.TM, S.WM]),
  f('http.version', 'headers', signals['http.version'], [S.TM]),
  f('http2.request_priority', 'other', signals['http2.request_priority'], [S.TM, S.OWN]),
  f(['http2.fingerprint', 'http2.settings', 'http2.window_update', 'http2.priority_frames', 'http2.headers_priority', 'http2.pseudo_header_order', 'http2.first_frames'], 'other', signals['http2.fingerprint'], [S.TM, S.BL]),
  f(['tls.hello_raw', 'http2.raw'], 'tls', signals['tls.hello_raw'], [S.OWN]),
  f(['tls.ja3', 'tls.ja3_raw', 'tls.ja4', 'tls.ja4_r', 'tls.ja4_ro'], 'tls', signals['tls.ja3'], [S.JA4, S.TM, S.AS]),
  f(['tls.ciphers', 'tls.extensions', 'tls.extensions_sorted', 'tls.groups', 'tls.key_shares', 'tls.signature_algorithms', 'tls.supported_versions', 'tls.alpn', 'tls.alps', 'tls.cert_compression', 'tls.psk_modes', 'tls.grease', 'tls.ech_length', 'tls.sni', 'tls.session_id_length', 'tls.record_version', 'tls.legacy_version'], 'tls', signals['tls.ciphers'], [S.TM, S.BL]),
  f(['tls.edge.negotiated', 'tls.edge.ciphers', 'tls.edge.curves', 'tls.edge.resumed', 'tls.edge.rtt_ms'], 'tls', signals['tls.edge.negotiated'], [S.OWN]),
  f(['tls.hello_length', 'tls.hello_records', 'tls.hello_reads', 'tls.resumption', 'tls.negotiated', 'tls.timing'], 'tls', signals['tls.hello_length'], [S.TM, S.OWN]),
  f(['tcp.signature', 'tcp.ttl', 'tcp.window', 'tcp.window_scale', 'tcp.mss', 'tcp.options', 'tcp.flags', 'tcp.syn_length'], 'other', signals['tcp.signature'], [S.P0F, S.TM]),
  f(['tcp.syn_raw', 'tcp.port_range'], 'other', signals['tcp.syn_raw'], [S.P0F, S.OWN]),
  f('tcp.handshake_rtt_ms', 'other', signals['tcp.handshake_rtt_ms'], [S.TM, S.OWN]),
  f(['quic.ja4', 'quic.ja4_r', 'quic.ja3', 'quic.initial', 'quic.frames', 'quic.transport_parameters', 'quic.transport_parameter_order', 'quic.extensions_sorted', 'quic.ciphers', 'quic.groups', 'quic.alpn', 'quic.hello_length', 'quic.hello_raw'], 'tls', signals['quic.ja4'], [S.RFC, S.JA4]),
  f(['ip.prefix', 'ip.scope', 'ip.asn', 'ip.as_name', 'ip.country'], 'other', signals['ip.prefix'], [S.BL, S.AS]),
  f('ip.timezone_fits_country', 'timezone', signals['ip.timezone_fits_country'], [S.BL, S.WM]),

  // ---- readable in every realm ----
  f(['navigator.userAgent', 'navigator.appVersion', 'navigator.platform', 'navigator.vendor', 'navigator.product', 'navigator.productSub', 'navigator.oscpu', 'navigator.cpuClass', 'navigator.buildID'], 'navigator', signals['navigator.userAgent'], [S.FPJS, S.CREEP]),
  f(['navigator.hardwareConcurrency', 'navigator.deviceMemory', 'navigator.maxTouchPoints'], 'navigator', signals['navigator.hardwareConcurrency'], [S.FPJS, S.CREEP]),
  f(['navigator.language', 'navigator.languages'], 'navigator', signals['navigator.language'], [S.FPJS, S.BOTD]),
  f(['navigator.webdriver', 'navigator.onLine', 'navigator.cookieEnabled', 'navigator.doNotTrack', 'navigator.globalPrivacyControl', 'navigator.pdfViewerEnabled'], 'navigator', signals['navigator.webdriver'], [S.BOTD, S.CREEP]),
  f(['navigator.userAgentData', 'navigator.userAgentData.highEntropy'], 'navigator', signals['navigator.userAgentData'], [S.CREEP, S.BRO]),
  f('navigator.connection', 'navigator', signals['navigator.connection'], [S.BOTD]),
  f(['timezone.name', 'timezone.offset_minutes', 'timezone.offsets_by_year', 'timezone.date_text'], 'timezone', signals['timezone.name'], [S.CREEP, S.FPJS]),
  f(['intl.locales', 'intl.calendar', 'intl.formatted'], 'timezone', signals['intl.locales'], [S.CREEP, S.FPJS]),
  f(['screen.width', 'screen.height', 'screen.availWidth', 'screen.availHeight', 'screen.colorDepth', 'screen.pixelDepth', 'window.devicePixelRatio'], 'screen', signals['screen.width'], [S.FPJS, S.CREEP, S.WM]),
  f('webgl.offscreen', 'webgl', signals['webgl.offscreen'], [S.CREEP, S.WM]),
  f(['canvas.offscreen_hash', 'fonts.offscreen_widths'], 'canvas', signals['canvas.offscreen_hash'], [S.CREEP, S.OWN]),
  f('webgpu.adapter', 'webgpu', signals['webgpu.adapter'], [S.CREEP, S.WM]),
  f(['js.math', 'js.math_hash', 'js.nan_sign', 'js.eval_length', 'js.features', 'js.error_messages', 'js.error_stack', 'js.clock_step_ms', 'js.cross_origin_isolated', 'js.global_count'], 'other', signals['js.math'], [S.FPJS, S.BOTD, S.CREEP]),
  f(['permissions.states', 'permissions.notification'], 'permissions', signals['permissions.states'], [S.BOTD, S.CREEP]),
  f(['storage.estimate', 'storage.persisted'], 'storage', signals['storage.estimate'], [S.CREEP]),
  f('lies.navigator_getters', 'automation', signals['lies.navigator_getters'], [S.CREEP, S.OWN]),
  f('automation.inspector', 'automation', signals['automation.inspector'], [S.BRO, S.WM, S.OWN]),

  // ---- window only ----
  f(['window.size', 'window.visualViewport', 'window.scrollbar_width', 'screen.orientation', 'screen.avail_offset', 'screen.isExtended'], 'screen', signals['window.size'], [S.FPJS, S.BOTD, S.CREEP]),
  f(['media.queries', 'media.screen_agrees', 'touch.support'], 'screen', signals['media.queries'], [S.FPJS, S.CREEP, S.BL]),
  f(['media.stylesheet_agrees', 'media.queries_more', 'screen.frame'], 'screen', signals['media.stylesheet_agrees'], [S.CREEP, S.FPJS]),
  f(['webgl.available', 'webgl.unmasked_vendor', 'webgl.unmasked_renderer', 'webgl.parameters', 'webgl.extensions', 'webgl.context_attributes', 'webgl.shader_precision', 'webgl.anisotropy', 'webgl.render_hash', 'webgl2.available', 'webgl2.unmasked_vendor', 'webgl2.unmasked_renderer', 'webgl2.parameters', 'webgl2.extensions', 'webgl2.context_attributes', 'webgl2.shader_precision', 'webgl2.anisotropy', 'webgl2.render_hash'], 'webgl', signals['webgl.available'], [S.FPJS, S.CREEP]),
  f(['canvas.image', 'canvas.pixels', 'canvas.text_metrics', 'canvas.winding', 'canvas.formats'], 'canvas', signals['canvas.image'], [S.FPJS, S.CREEP]),
  f(['canvas.flat_fill_errors', 'canvas.data_url_agrees'], 'canvas', signals['canvas.flat_fill_errors'], [S.CREEP, S.WM]),
  f(['audio.fingerprint', 'audio.context'], 'audio', signals['audio.fingerprint'], [S.FPJS, S.CREEP]),
  f(['audio.silence_errors', 'audio.node_defaults'], 'audio', signals['audio.silence_errors'], [S.CREEP]),
  f(['fonts.by_canvas', 'fonts.by_layout', 'fonts.check_api', 'fonts.preferences', 'fonts.system', 'layout.emoji_rects'], 'fonts', signals['fonts.by_canvas'], [S.FPJS, S.CREEP]),
  f(['layout.rects', 'css.system_colors', 'css.features', 'css.property_count', 'performance.memory', 'performance.navigation_timing', 'window.vendor_flavors', 'window.api_presence'], 'other', signals['layout.rects'], [S.CREEP, S.FPJS, S.BL]),
  f(['window.key_hash', 'html.element_keys', 'css.property_hash', 'js.stack_depth', 'svg.text_rects'], 'other', signals['window.key_hash'], [S.CREEP]),
  f(['platform.apple', 'page.hidden_by_filters'], 'other', signals['platform.apple'], [S.FPJS]),
  f(['navigator.api_presence', 'navigator.plugins', 'navigator.mimeTypes', 'navigator.keyboard_layout', 'navigator.battery'], 'navigator', signals['navigator.api_presence'], [S.BOTD, S.CREEP, S.FPJS]),
  f(['media.devices', 'media.can_play', 'media.source_types', 'media.recorder', 'media.decoding', 'media.speech_voices', 'media.drm'], 'media', signals['media.devices'], [S.CREEP, S.BL]),
  f(['webrtc.offer', 'webrtc.candidates'], 'webrtc', signals['webrtc.offer'], [S.CREEP, S.BL]),
  f('automation.policy_holds', 'automation', signals['automation.policy_holds'], [S.OWN]),
  f(['marks.found', 'marks.left'], 'storage', signals['marks.found'], [S.OWN]),
  f(['storage.localStorage', 'storage.sessionStorage', 'storage.indexedDB', 'storage.cookie_write', 'storage.opfs'], 'storage', signals['storage.localStorage'], [S.FPJS]),
  f(['lies.findings', 'lies.checked'], 'automation', signals['lies.findings'], [S.CREEP, S.WM]),
  f(['lies.own_properties', 'lies.navigator_prototype', 'lies.other_realm_reads', 'lies.frame_window', 'lies.wrong_receiver_messages'], 'automation', signals['lies.own_properties'], [S.CREEP, S.OWN]),
  f(['automation.webdriver', 'automation.globals', 'automation.document_marks'], 'automation', signals['automation.webdriver'], [S.BOTD, S.CREEP, S.BRO, S.WM]),
  f(['automation.focus', 'automation.page_uncovered', 'automation.frame_rhythm', 'automation.window_shape', 'automation.timer_clamp_ms'], 'automation', signals['automation.focus'], [S.BOTD, S.CREEP, S.WM]),
  f(['automation.engine_oddities', 'automation.empty_hints'], 'automation', signals['automation.engine_oddities'], [S.BOTD, S.BRO]),
  f(['automation.chrome_object', 'automation.headless_hints', 'automation.notification_conflict', 'automation.stack_format'], 'automation', signals['automation.chrome_object'], [S.BOTD, S.CREEP]),
  f('context.failed', 'other', signals['context.failed'], [S.OWN])
];

const e = (t, file, text, from) => ({ t: [t].flat(), file, ...text, from });
export const EVENTS = [
  e('mousemove', 'events', signals['mousemove'], [S.FPA, S.BCM, S.AS, S.BRO]),
  e(['mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu'], 'events', signals['mousedown'], [S.FPA, S.AS]),
  e(['focus', 'input', 'click', 'mousemove', 'keydown'], 'events', signals['focus'], [S.BRO, S.OWN]),
  e(['pointerdown', 'pointerup'], 'events', signals['pointerdown'], [S.OWN]),
  e(['touchstart', 'touchmove', 'touchend'], 'events', signals['touchstart'], [S.BCM, S.OWN]),
  e(['keydown', 'keyup'], 'events', signals['keydown'], [S.FPA, S.AS]),
  e(['beforeinput', 'input'], 'events', signals['beforeinput'], [S.FPA, S.AS]),
  e(['compositionstart', 'compositionend'], 'events', signals['compositionstart'], [S.OWN, S.WM]),
  e('paste', 'events', signals['paste'], [S.FPA]),
  e('wheel', 'events', signals['wheel'], [S.FPA, S.WM]),
  e('scroll', 'events', signals['scroll'], [S.FPA]),
  e(['focus', 'blur', 'visibilitychange', 'resize'], 'events', signals['focus.visibility'], [S.AS, S.OWN]),
  e('page', 'events_ext', signals['page'], [S.OWN]),
  e('reveal', 'events_ext', signals['reveal'], [S.AS]),
  e('step', 'events_ext', signals['step'], [S.FPA, S.OWN]),
  e('section', 'events_ext', signals['section'], [S.OWN]),
  e(['change', 'scrollend', 'selectionchange', 'copy', 'cut', 'dragstart'], 'events_ext', signals['change'], [S.FPA]),
  e(['touchcancel', 'pointercancel'], 'events_ext', signals['touchcancel'], [S.OWN]),
  e('frames', 'events_ext', signals['frames'], [S.WM, S.OWN]),
  e('motion', 'events_ext', signals['motion'], [S.BCM, S.OWN]),
  e('injected', 'events_ext', signals['injected'], [S.BRO, S.WM]),
  e(['result', 'pagehide'], 'events_ext', signals['result'], [S.OWN])
];
export const SOURCES = S;

/** Whether a recorded name is in the catalogue. */
export function covers(name) { return FINGERPRINTS.some(x => x.n.some(n => (n.endsWith('*') ? name.startsWith(n.slice(0, -1)) : n === name))); }
