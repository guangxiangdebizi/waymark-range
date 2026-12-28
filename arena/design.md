[Chinese edition](design.zh-CN.md)

# Arena design

North Reef Test Site collects browser, network and interaction data for controlled comparisons. This document describes the signals, entry points, data storage, consent, tasks and experimental controls. See the [operator guide](README.md) and [export contract](CONTRACT.md).

## 1. Overview

What can an ordinary website learn about its visitors? An invited person or one of our agents opens a link, reads the notice and agrees to take part. Only then does the site start recording and guide the visitor through short tasks. The analyzer reads three core JSONL files from the export.

In each round we collect visits, train a detector to distinguish people and different agents, rank the features behind its decisions, change Waymark and collect again with new tasks. This borrows an idea from generative adversarial networks. The browser cannot pass gradients back to Waymark, so a ranked list of distinguishing features guides each change.

The visitor language comes from the invitation’s `lang` parameter, the existing session, or `RANGE_LANG`, in that order. English is the default. The server passes the choice through consent and stores it in the session. The site adds no browser storage for language. Each page receives just its own language. Separate visits by language when comparing results.

## 2. Feature catalogue

`catalog/catalog.mjs` defines the rows. The end-to-end tests check both directions. Every recorded name must appear here, and every applicable row must arrive.

Where the browser supports a reading, we take it in seven environments. These are the main page, a newly created blank iframe, same-origin and cross-origin iframes, a dedicated worker, a shared worker and a service worker. The contract has four `context` values. The additional `realm` field identifies the exact environment.

<!-- catalog:start -->
### Fingerprints in `fingerprints.jsonl` (239 names)

| Name | Category | How we collect it | What it can reveal | Sources |
|---|---|---|---|---|
| `headers.order` | headers | Record header names in arrival order by request type, including HTTP/2 pseudo-headers | Network stacks choose different orders. A library or proxy may reorder headers. | TrackMe (tls.peet.ws) source, CreepJS source |
| `headers.*` | headers | Read each header value. Count cookies, strip tokens from referrers and truncate IP addresses. | User agent, language, client hints or Sec-Fetch values may disagree with JavaScript or differ on worker and subresource requests. | TrackMe (tls.peet.ws) source, Waymark source |
| `http.version` | headers | Read the negotiated protocol | A recent Chrome user agent using only HTTP/1.1 | TrackMe (tls.peet.ws) source |
| `http2.request_priority` | other | Read HEADERS priority and PRIORITY_UPDATE for each request (only for direct HTTP/2 connections) | Chrome assigns different weights to documents, scripts, images and workers. A library may use one weight for all. | TrackMe (tls.peet.ws) source, Original work |
| `http2.fingerprint` `http2.settings` `http2.window_update` `http2.priority_frames` `http2.headers_priority` `http2.pseudo_header_order` `http2.first_frames` | other | Parse the first HTTP/2 frames after terminating TLS locally | Settings, window sizes, priorities and pseudo-header order can contradict the advertised browser. | TrackMe (tls.peet.ws) source, BrowserLeaks test index |
| `tls.hello_raw` `http2.raw` | tls | Save the ClientHello and HTTP/2 through the first request as base64. Zero sensitive header values such as paths and cookies. `blanked` lists offsets. HTTP/2 uses category `other`. | Later analysis can examine HPACK indexing, compression and retention choices without another visit. | Original work |
| `tls.ja3` `tls.ja3_raw` `tls.ja4` `tls.ja4_r` `tls.ja4_ro` | tls | Compute from the original ClientHello | TLS library. Chrome shuffles extensions, so JA3 changes while JA4 stays stable. | FoxIO JA4 specification, TrackMe (tls.peet.ws) source, AgentShield paper and source |
| `tls.ciphers` `tls.extensions` `tls.extensions_sorted` `tls.groups` `tls.key_shares` `tls.signature_algorithms` `tls.supported_versions` `tls.alpn` `tls.alps` `tls.cert_compression` `tls.psk_modes` `tls.grease` `tls.ech_length` `tls.sni` `tls.session_id_length` `tls.record_version` `tls.legacy_version` | tls | Parse each ClientHello field in order and flag GREASE | Version differences, post-quantum keys, missing GREASE and ECH support | TrackMe (tls.peet.ws) source, BrowserLeaks test index |
| `tls.edge.negotiated` `tls.edge.ciphers` `tls.edge.curves` `tls.edge.resumed` `tls.edge.rtt_ms` | tls | Read handshake details reported by nginx (only for proxied connections through nginx) | Cipher and curve lists suggest the TLS library. Without extension order there is no JA3 or JA4. | Original work |
| `tls.hello_length` `tls.hello_records` `tls.hello_reads` `tls.resumption` `tls.negotiated` `tls.timing` | tls | Measure the connection directly | Fragmentation, session resumption and the gap between TCP and TLS round trips, which a proxy can widen | TrackMe (tls.peet.ws) source, Original work |
| `tcp.signature` `tcp.ttl` `tcp.window` `tcp.window_scale` `tcp.mss` `tcp.options` `tcp.flags` `tcp.syn_length` | other | Read the SYN saved by the kernel with TCP_SAVE_SYN. No packet capture or privileges required. Source is `tls`. (only for direct connections on Linux with Python 3) | The operating system may differ from the browser claim. A proxy supplies its own SYN. | p0f v3 signature format, TrackMe (tls.peet.ws) source |
| `tcp.syn_raw` `tcp.port_range` | other | Save SYN bytes with addresses, ports, checksum, sequence number and timestamp values zeroed. Keep only the port range. (only for direct connections on Linux with Python 3) | Operating system and its choice of ephemeral port range | p0f v3 signature format, Original work |
| `tcp.handshake_rtt_ms` | other | Read the kernel’s TCP_INFO round trip time at accept (only for direct connections on Linux with Python 3) | A large gap from the TLS round trip can indicate that a nearby proxy handles TCP while TLS terminates farther away. | TrackMe (tls.peet.ws) source, Original work |
| `quic.ja4` `quic.ja4_r` `quic.ja3` `quic.initial` `quic.frames` `quic.transport_parameters` `quic.transport_parameter_order` `quic.extensions_sorted` `quic.ciphers` `quic.groups` `quic.alpn` `quic.hello_length` `quic.hello_raw` | tls | Offer QUIC via Alt-Svc, read the Initial packets and reply with an unsupported version so the browser resumes HTTP/2 (only for direct connections with a trusted certificate and reachable UDP port) | HTTP/3 stack, transport parameters and ClientHello. Many proxies block UDP entirely. | QUIC RFCs 9000 and 9001, FoxIO JA4 specification |
| `ip.prefix` `ip.scope` `ip.asn` `ip.as_name` `ip.country` | other | Look up the peer in an offline ASN table, then truncate to /24 or /48 | Hosting providers, proxy exits and several apparent devices on one prefix | BrowserLeaks test index, AgentShield paper and source |
| `ip.timezone_fits_country` | timezone | Compare the page time zone with the zones for the IP country (only for sites with an ASN table) | A proxy exit in a different time zone | BrowserLeaks test index, Waymark source |
| `navigator.userAgent` `navigator.appVersion` `navigator.platform` `navigator.vendor` `navigator.product` `navigator.productSub` `navigator.oscpu` `navigator.cpuClass` `navigator.buildID` | navigator | Read in seven environments | Reported system and browser. Inconsistencies may indicate changes confined to the main page. | FingerprintJS source, CreepJS source |
| `navigator.hardwareConcurrency` `navigator.deviceMemory` `navigator.maxTouchPoints` | navigator | Read in seven environments | Hardware class, two-core cloud machines or a mobile user agent without touch support | FingerprintJS source, CreepJS source |
| `navigator.language` `navigator.languages` | navigator | Read in seven environments | Conflicts with Accept-Language, time zone or IP country | FingerprintJS source, BotD source |
| `navigator.webdriver` `navigator.onLine` `navigator.cookieEnabled` `navigator.doNotTrack` `navigator.globalPrivacyControl` `navigator.pdfViewerEnabled` | navigator | Distinguish missing properties from undefined in each environment | WebDriver activity and unexpected or missing properties | BotD source, CreepJS source |
| `navigator.userAgentData` `navigator.userAgentData.highEntropy` | navigator | Read low-entropy values and getHighEntropyValues | Brand, version or architecture conflicts with headers or the user agent. Overrides sometimes omit high-entropy values. | CreepJS source, brotector source |
| `navigator.connection` | navigator | Read the Network Information API | Constant zero RTT in some headless and cloud environments | BotD source |
| `timezone.name` `timezone.offset_minutes` `timezone.offsets_by_year` `timezone.date_text` | timezone | Compare Intl and Date, including historical offsets | Changes to Intl alone and differences in historical time zone data | CreepJS source, FingerprintJS source |
| `intl.locales` `intl.calendar` `intl.formatted` | timezone | Check actual locales, calendars, hour cycles and formatted text from six Intl objects | A language change without a matching ICU locale | CreepJS source, FingerprintJS source |
| `screen.width` `screen.height` `screen.availWidth` `screen.availHeight` `screen.colorDepth` `screen.pixelDepth` `window.devicePixelRatio` | screen | Read in the page and frames | An unchanged cross-origin frame or a screen smaller than the window | FingerprintJS source, CreepJS source, Waymark source |
| `webgl.offscreen` | webgl | Use OffscreenCanvas in pages, frames and workers | A GPU name changed on the page may differ in workers. | CreepJS source, Waymark source |
| `canvas.offscreen_hash` `fonts.offscreen_widths` | canvas | Compare identical drawings across environments. Font measurements use category `fonts`. | Canvas noise confined to the main page | CreepJS source, Original work |
| `webgpu.adapter` | webgpu | Read adapter info, features and limits via requestAdapter | A GPU family different from WebGL or a missing headless adapter | CreepJS source, Waymark source |
| `js.math` `js.math_hash` `js.nan_sign` `js.eval_length` `js.features` `js.error_messages` `js.error_stack` `js.clock_step_ms` `js.cross_origin_isolated` `js.global_count` | other | Measure engine behavior directly | Engine and version, such as V8 errors under a Safari user agent | FingerprintJS source, BotD source, CreepJS source |
| `permissions.states` `permissions.notification` | permissions | Query the states of 16 permissions | Conflicting notification states or a fresh profile with every state set to prompt | BotD source, CreepJS source |
| `storage.estimate` `storage.persisted` | storage | Read StorageManager | Disk capacity and private browsing limits | CreepJS source |
| `lies.navigator_getters` | automation | Check navigator getter text, names and instance properties in seven environments | Changes to Navigator that skipped WorkerNavigator, or the reverse | CreepJS source, Original work |
| `automation.inspector` | automation | Give console.debug an error with instrumented getters and count reads in each environment on every page | A CDP client with Runtime.enable, including open developer tools | brotector source, Waymark source, Original work |
| `window.size` `window.visualViewport` `window.scrollbar_width` `screen.orientation` `screen.avail_offset` `screen.isExtended` | screen | Measure window position, inner and outer sizes and scrollbars | Borderless headless windows at the origin or desktop scrollbars on a simulated phone | FingerprintJS source, BotD source, CreepJS source |
| `media.queries` `media.screen_agrees` `touch.support` | screen | Compare 14 sets of media queries with screen properties | Disagreements between CSS and JavaScript or a mobile device with a mouse | FingerprintJS source, CreepJS source, BrowserLeaks test index |
| `media.stylesheet_agrees` `media.queries_more` `screen.frame` | screen | Repeat queries in a stylesheet. Check monochrome, depth, orientation, aspect ratio and reserved screen edges. | Changes limited to matchMedia or a virtual screen without a taskbar | CreepJS source, FingerprintJS source |
| `webgl.available` `webgl.unmasked_vendor` `webgl.unmasked_renderer` `webgl.parameters` `webgl.extensions` `webgl.context_attributes` `webgl.shader_precision` `webgl.anisotropy` `webgl.render_hash` `webgl2.available` `webgl2.unmasked_vendor` `webgl2.unmasked_renderer` `webgl2.parameters` `webgl2.extensions` `webgl2.context_attributes` `webgl2.shader_precision` `webgl2.anisotropy` `webgl2.render_hash` | webgl | Read 58 WebGL and 87 WebGL2 parameters, extensions and precision. Render a shader and read pixels. | Software rendering such as llvmpipe or SwiftShader, or a changed GPU name with unchanged parameters and pixels | FingerprintJS source, CreepJS source |
| `canvas.image` `canvas.pixels` `canvas.text_metrics` `canvas.winding` `canvas.formats` | canvas | Draw text, emoji, gradients and blends. Read twice. | Device rendering and random noise between reads | FingerprintJS source, CreepJS source |
| `canvas.flat_fill_errors` `canvas.data_url_agrees` | canvas | Check every pixel of a solid fill and compare two read paths | Added canvas noise even without a reference device | CreepJS source, Waymark source |
| `audio.fingerprint` `audio.context` | audio | Render offline three times. Compare getChannelData and copyFromChannel. | Audio stack and changes to just one read method | FingerprintJS source, CreepJS source |
| `audio.silence_errors` `audio.node_defaults` | audio | Count nonzero samples in silence and read audio node defaults and limits | Noise added to every read and audio implementation version | CreepJS source |
| `fonts.by_canvas` `fonts.by_layout` `fonts.check_api` `fonts.preferences` `fonts.system` `layout.emoji_rects` | fonts | Check 90 fonts using measureText, layout widths and document.fonts.check | Fonts inconsistent with the reported OS or changes confined to one measurement method | FingerprintJS source, CreepJS source |
| `layout.rects` `css.system_colors` `css.features` `css.property_count` `performance.memory` `performance.navigation_timing` `window.vendor_flavors` `window.api_presence` | other | Compare three rectangle measurements. Read system colors, CSS and API support, and navigation timing. | Inconsistent noise in rectangles and platform-specific APIs | CreepJS source, FingerprintJS source, BrowserLeaks test index |
| `window.key_hash` `html.element_keys` `css.property_hash` `js.stack_depth` `svg.text_rects` | other | Hash sets of globals, element properties and CSS properties. Measure recursion depth and SVG text five ways. | Names from a different engine version or SVG dimensions inconsistent with the DOM | CreepJS source |
| `platform.apple` `page.hidden_by_filters` | other | Check Apple Pay and private click measurement. Test nine common ad class names for hidden elements. | A Safari claim without Apple Pay and signs of content blockers | FingerprintJS source |
| `navigator.api_presence` `navigator.plugins` `navigator.mimeTypes` `navigator.keyboard_layout` `navigator.battery` | navigator | Enumerate properties and check prototypes. Keep only a keyboard layout hash. | Missing plugins, an unexpected plugin array type or a cloud machine with a permanently full battery | BotD source, CreepJS source, FingerprintJS source |
| `media.devices` `media.can_play` `media.source_types` `media.recorder` `media.decoding` `media.speech_voices` `media.drm` | media | Count devices without opening streams. Check codecs, speech voices and DRM. | Servers without cameras or sound cards and differences in codecs and Widevine between Chromium and Chrome | CreepJS source, BrowserLeaks test index |
| `webrtc.offer` `webrtc.candidates` | webrtc | Create an offer without making a call. Use local STUN and truncate candidate addresses immediately. | Different UDP and HTTP exits can indicate a proxy leak. | CreepJS source, BrowserLeaks test index |
| `automation.policy_holds` | automation | Try an inline style blocked by the site’s security policy (0.4) | Automation that disables the policy to inject scripts | Original work |
| `marks.found` `marks.left` | storage | Leave a site-only marker in eight places and check it before writing on return (0.4) | Repeated first visits or a pattern of persistence inconsistent with the browser | Original work |
| `storage.localStorage` `storage.sessionStorage` `storage.indexedDB` `storage.cookie_write` `storage.opfs` | storage | Write once and remove the test data | Private browsing or disabled storage | FingerprintJS source |
| `lies.findings` `lies.checked` | automation | Check about 135 native functions for source text, keys, construction, invalid receivers, stacks and prototype cycles | Replaced or proxied functions. A Waymark GPU override can lose a function name in toString. | CreepJS source, Waymark source |
| `lies.own_properties` `lies.navigator_prototype` `lies.other_realm_reads` `lies.frame_window` `lies.wrong_receiver_messages` | automation | Read page objects with native getters from a fresh frame | Underlying values unless the new frame also changed, and getters installed on instances | CreepJS source, Original work |
| `automation.webdriver` `automation.globals` `automation.document_marks` | automation | Check known globals and properties, then compare with a clean window | Selenium, Playwright, Puppeteer, Phantom or other script injection | BotD source, CreepJS source, brotector source, Waymark source |
| `automation.focus` `automation.page_uncovered` `automation.frame_rhythm` `automation.window_shape` `automation.timer_clamp_ms` | automation | Measure focus, visibility, occlusion via IntersectionObserver v2, frame intervals and window shape | Interaction with a covered or background page and headless window geometry | BotD source, CreepJS source, Waymark source |
| `automation.engine_oddities` `automation.empty_hints` | automation | Check bind source length, process, window.external, PhantomJS errors and empty high-entropy hints | Older automation engines or missing metadata in a CDP user agent override | BotD source, brotector source |
| `automation.chrome_object` `automation.headless_hints` `automation.notification_conflict` `automation.stack_format` | automation | Check once | Known headless Chrome differences and Electron shells | BotD source, CreepJS source |
| `context.failed` | other | Record why an environment failed to respond (only for environment failure) | Blocked or unsupported environments | Original work |

### Behavioral events

| Event | File | What we record | What it can reveal | Sources |
|---|---|---|---|---|
| `mousemove` | events | Coordinates, screenX/Y, movementX/Y, coalesced count, each sample’s position and time in points, and lag_ms | Curvature, speed, direction, jumps, single-sample synthetic moves and identical screen and client coordinates under CDP | FP-Agent paper and source, BeCAPTCHA-Mouse paper, AgentShield paper and source, brotector source |
| `mousedown` `mouseup` `click` `dblclick` `contextmenu` | events | Coordinates, button, detail and modifiers | Hold time, pauses before pressing and repeated clicks at the exact center | FP-Agent paper and source, AgentShield paper and source |
| `focus` `input` `click` `mousemove` `keydown` | events | For scripted events, caller class such as playwright, puppeteer, selenium, extension, page or anonymous | A script calling click or focus may leave its name in the stack. No page function needs replacing. | brotector source, Original work |
| `pointerdown` `pointerup` | events | Pointer type, pressure, contact area and tilt | Constant pressure or a contact area fixed at one | Original work |
| `touchstart` `touchmove` `touchend` | events | Position, radius, force and angle per touch, touch count and coalesced samples | Swipe speed, inertia, changing contact area and two-finger gestures | BeCAPTCHA-Mouse paper, Original work |
| `keydown` `keyup` | events | Key category, press_id to pair press and release without identifying the key, repeat and composition state | Hold time, intervals, overlap and input without keydown | FP-Agent paper and source, AgentShield paper and source |
| `beforeinput` `input` | events | inputType, inserted length and current total length | A whole passage arriving at once, insertText or insertFromPaste | FP-Agent paper and source, AgentShield paper and source |
| `compositionstart` `compositionend` | events | Inserted length | Input method composition during typing versus direct insertion | Original work, Waymark source |
| `paste` | events | Pasted length | Whole passages pasted at once | FP-Agent paper and source |
| `wheel` | events | deltaX/Y, deltaMode and wheelDeltaY | Wheel step size, trackpad inertia and large jumps | FP-Agent paper and source, Waymark source |
| `scroll` | events | Scroll position | Distance, duration and whether a wheel or touch event preceded the scroll | FP-Agent paper and source |
| `focus` `blur` `visibilitychange` `resize` | events | Focus destination, visibility and inner window dimensions | How fields change and typing while the window lacks focus | AgentShield paper and source, Original work |
| `page` | extra/events_ext | Navigation type, protocol, focus and prerender time | Following a link or opening a page directly | Original work |
| `reveal` | extra/events_ext | When an element appears. Later events on it carry since_reveal_ms. | Reaction time, one of AgentShield’s strongest signals | AgentShield paper and source |
| `step` | extra/events_ext | Task step, index and attempt count | Paths, retries and hesitation | FP-Agent paper and source, Original work |
| `section` | extra/events_ext | Each paragraph entering or leaving the viewport | Reading time and revisits | Original work |
| `change` `scrollend` `selectionchange` `copy` `cut` `dragstart` | extra/events_ext | Type and length | How fields are confirmed, when scrolling stops and text selection | FP-Agent paper and source |
| `touchcancel` `pointercancel` | extra/events_ext | Same fields as touch events | Browser takeover of gestures, often absent in simulated touches | Original work |
| `frames` | extra/events_ext | Frame count and intervals every five seconds | Background tabs, occlusion and dropped frames | Waymark source, Original work |
| `motion` | extra/events_ext | Mean and standard deviation of motion each second | A handheld phone moves continually. An emulator may stay still or lack sensors. | BeCAPTCHA-Mouse paper, Original work |
| `injected` | extra/events_ext | Names of elements or attributes added by outside scripts | Agent cursors, highlights and element numbers | brotector source, Waymark source |
| `result` `pagehide` | extra/events_ext | Submission result and departure time | Task duration | Original work |
<!-- catalog:end -->

## 3. Architecture

```text
Browser
  |-- Standard HTTPS 443 -> nginx -> HTTP + X-Range-* -> ProxiedListener (127.0.0.1)
  |-- Direct TCP 8443/8444 -> syn-accept.py (SYN) -> net.Server (ClientHello)
  |                           -> tls.Server -> h2 frame tap -> http2
  |                                         -> HTTP/1.1 and WebSocket handshake
  |-- UDP 8443 -> QuicProbe (Initial packets and unsupported version reply)

Entry -> route -> check session and entry -> filter fields -> append to data/sessions/<id>/*.jsonl
```

- **One server process with no runtime packages.** The server uses Node built-ins. A short Python helper reads SYN packets. Without Python 3, Node listens directly and the `tcp.*` fields are absent.
- **One directory per session.** Deletion renames the directory first, then removes it. Late writes cannot find the old directory, and there is no database log with leftover records.
- **Server-assigned identity.** The operator registers `actor` when creating an invitation. The page cannot change it. The cookie contains only a random ID and a secret. The server stores a hash of the secret.
- **Allowed fields only.** Server filters keep a modified page from submitting key contents, typed text or readings labeled as server-side HTTP or TLS data.

### Sharing data between two entries

- The first page after consent establishes the session’s `entry`. The other entry returns 410 for data uploads. Participants can still view their data, check progress and withdraw there. This keeps the two sets of network readings separate.
- Invitations default to `--entry direct` for agents and `--entry auto` for people. People start on port 443. After consent the page tries the direct entry for up to four seconds. If it works, the browser moves there. Otherwise it stays on 443. If a direct invitation fails to open, `fallback_url` uses the same token.
- The `/ping` reachability check sends no cookie and leaves no record.
- If a direct connection fails partway through a visit, the browser can return to the connection page. A switch sets `entry_changed` on the session and adds `entry` to the affected rows.
- When the direct listener cannot start, for example because a certificate is missing or a port is busy, the service logs the problem and keeps the nginx entry running.

### TLS and HTTP/2 fingerprints

`net.Server` accepts TCP and reads the complete ClientHello. It may span several TLS records and exceed 1,700 bytes with post-quantum keys. After parsing, the server puts the bytes back for `tls.Server`. If the peers negotiate h2, a tap reads SETTINGS, WINDOW_UPDATE, PRIORITY and the first HEADERS on the plaintext stream before passing it to Node’s HTTP/2 implementation. `rawHeaders` supplies the header order.

The direct entry must terminate TLS itself. A CDN or application proxy in front would supply its own fingerprint. After the initial frames, the HTTP/2 tap continues reading each request’s priority from HEADERS and PRIORITY_UPDATE. It skips request bodies without buffering them.

Chrome shuffles the extension order on every handshake, which changes JA3. Use JA4 for analysis. Session resumption adds an extension that can also change JA4. Filter by `tls.resumption` before comparing.

### TCP fingerprints without elevated privileges

Since Linux 4.3 a listener can ask the kernel to save the SYN of each connection using `TCP_SAVE_SYN`. The accepting process can retrieve it. Node lacks this interface, so `src/server/syn-accept.py` listens, retrieves the packet and hands the socket to Node. This works without packet capture or `CAP_NET_RAW`, including in a systemd unit with an empty `CapabilityBoundingSet=`.

We store the fields and a p0f v3 signature. JA4T uses FoxIO License 1.1 and is outside this implementation. The underlying fields remain available. We record only the presence of a timestamp because its value can disclose host uptime.

The operating system determines the SYN. A proxy supplies the SYN of the proxy machine. Routers along the path can change TTL and MSS.

### HTTP/3 coverage and limits

The browser needs an invitation to try QUIC. The direct entry sends `Alt-Svc` for sessions that lack QUIC data. The Initial packets carry a ClientHello and transport parameters readable with the public salt. Once they arrive the server returns an unsupported version. The browser immediately continues over HTTP/2.

- **Available readings** include `quic.ja4`, ClientHello fields, transport parameters and their order, version, connection ID lengths, packet counts and sizes, and frame layout.
- **Unavailable readings** include HTTP/3 SETTINGS, QPACK and request priorities. These arrive after the handshake and require a full QUIC server. Node 22 had no stable implementation for this design. Adding a Go or Rust process would require another UDP port and memory, though no special privileges. The catalogue contains no such readings.
- **Requirements** include reachable UDP port 8443 and a browser-trusted certificate. Simply ignoring a self-signed certificate error is insufficient. Matching uses the source address. When two sessions at that address are waiting within a minute, the server discards the ambiguous result.
- Missing `quic.*` fields are common. Many proxies and corporate networks block UDP.

### Resource limits and failure handling

| Condition | Response |
|---|---|
| Silent connection or incomplete ClientHello | Close after 10 seconds |
| Incomplete TLS handshake, slow HTTP/1 headers or h2 without a request | Close after 15, 20 or 20 seconds respectively |
| Slow or oversized body | Return 408 after 25 seconds or 413 above 1 MB |
| Per address, grouped by /64 for IPv6 | Limit to 60 connections, 40 requests per second and a burst of 400. Return 429 for excess requests. |
| Site capacity | 500 connections per port and 48 MB of request bodies in memory. Return 503 on overload. |
| Session, data store and free disk space | 64 MB per session, 4 GB total and 1 GB reserved. Refuse new sessions when storage is insufficient so existing visits can finish. |
| Peer disappears | TCP keepalive and a two-minute h2 idle timeout |
| SYN helper exits | Existing connections stay open. Node takes over listening. |
| Certificate renewal in progress | Keep the old certificate until the certificate and key match. |

Tests showed that Node’s `headersTimeout` and `requestTimeout` did not apply to connections handed in manually. The server tracks these deadlines itself.

### Human baseline

- A human session with WebDriver, debugging protocol activity or automation globals stays out of the baseline. The completion page explains the exclusion to the participant.
- A single `--shared` link gives each browser a participant ID that it keeps on return. The shared link alone cannot delete anyone’s data. The page provides a private withdrawal URL for that participant.
- Below 20 entries per group, `/progress`, the completion page, `arena progress`, `extra/progress.json` and the loop report give the shortfall. Each person counts once. For agents we count completed sessions and show the number of machines. Twenty runs on one computer say little about others.

### Raw readings for later analysis in 0.4

A detector can learn only from what we kept. In 0.3 a handpicked list covered 27 of 154 event names. In 0.4 the browser enumerates what it offers, and each exclusion needs a reason. The original named readings remain alongside the new records.

| File | Responsibility |
|---|---|
| `public/fp/surface.js` | Walk reachable objects from the global object. Record key order, descriptors, native functions, getter results, objects a script can construct and calls it can make directly. All seven environments use the same code. |
| `public/raw.js`, `public/fp/columns.js` | Collect event fields and compress them by column. |
| `public/fp/exclusions.js` | Single list of exclusions and reasons shared by the page, server and tests. |
| `test/e2e/completeness.test.mjs` | Ask the installed Chrome independently what it offers. Fail on any omission without a reason. |
| `src/server/parts.mjs` | Store large parts once per content hash. |
| `src/server/hpack-mask.mjs` | Preserve HTTP/2 header representation and zero sensitive contents. |

- **Hard links share data.** Each session directory contains all its parts. A name in `data/pool` points to the same file. Removing the last session also removes the pool name. Filesystems without hard links keep a copy per session.
- **Preserve measurement conditions.** New readings start after the original batch, using the time spent waiting for WebRTC and voice lists. The page waits at most five more seconds. An incomplete upload triggers another read on the next return to the task list.
- **Separate changing values.** Timing, window position and memory use go into `*/moment` and `drift` so other parts can keep stable hashes.
- **Limit listener effects.** Tests compare a page with and without `raw.js` for movement counts, coalescing, scrolling, clicks and eligibility for the back/forward cache. This led to limits on `pointerrawupdate`, HID, serial and USB events. See `exclusions.js` for reasons.
- **Retry pending batches.** Each batch stays in `sessionStorage` until the server accepts it. If a visitor leaves quickly, the next page retries it. The server writes each batch once.
- **Respect earlier consent.** For `consent_version` below 4 the page omits the new scripts and the server refuses the new data.

### Changes after page load in 0.4

The main browser inventory runs once on the task list. A tool might briefly replace getters while an input has focus and restore them on blur. On each page `public/fp/watch.js` remembers the functions behind interface members at load time and compares them again later.

- It checks after opening, focus changes, presses and releases. Viewport changes and scripted events trigger an immediate comparison before temporary changes can disappear.
- `change/member` identifies the member, getter or setter and its old and new types. Types include `native`, `nameless` (native with a lost name, as with `Proxy` or `bind`), `script`, `none` and `data`. For getters it compares the current and original return values. Restoration produces a separate row with `as_at_first` true.
- `change/viewport` pairs two readings of dimensions and position at each change and includes the event’s `trusted` flag.
- In a test with Waymark’s phone keyboard code, the tool replaced three getters on `VisualViewport.prototype` and dispatched a resize. The record showed `height: native → nameless`, a reading of 470 against the original 780 and an untrusted resize. A normal Chrome viewport shrink generated a trusted event.
- `change/cost` includes setup time, comparison count, total time and longest uninterrupted check. Routine checks yield the main thread after three milliseconds. Time-sensitive checks finish in one pass. Device and system load affect these measurements.
- For ordinary data properties the watcher records additions and removals only. It also misses replacements restored between checks without events.

### Timing and machine measurements in 0.4

On the task list `public/fp/timing.js` repeats small operations. Each sample gets a row under `sample/*` in the raw stream. Compute averages and dispersion later.

| Table | Measurement | Samples per round |
|---|---|---|
| `sample/frame` | Frame start and callback time | 48 |
| `sample/loop`, `sample/idle` | Message to self and remaining idle time | 40 and 4 |
| `sample/timer` | Actual waits for requested delays of 0, 1, 4, 10, 25 and 50 ms | 22 |
| `sample/clock`, `sample/clocks` | Resolution of `performance.now()` and difference from `Date.now()` | Up to 40 and 6 |
| `sample/script` | Eleven workloads covering integers, floating point, trigonometry, sorting, strings, JSON, objects, layout and scattered reads across 32 KB, 512 KB and 4 MB | 5 each |
| `sample/wasm` | Compilation of a 203-byte module generated by `tools/wasm-module.mjs` and its three loops | 3 to 6 each |
| `sample/graphics` | Eight draws of 32- and 256-pixel squares, texture upload and GPU timing when available | 4 to 8 each |
| `sample/worker` | Creation to startup and reply, then round trips | 3 and 12 each |
| `sample/sound` | Offline rendering of half a second of audio, device latency and clock. No audible output. | 3 and 10 |
| `sample/cost` | Total duration, main thread time and longest step for each measurement | 1 per measurement |

The first round follows browser readings and runs for up to three seconds before enabling the button. Agents often click as soon as it becomes available. Later returns run another round without blocking the button. Leaving stops the work. Task pages skip these measurements.

Each step releases the main thread after a few milliseconds. Large drawings run only when small drawings are fast enough, to avoid stalls on software renderers. For WebAssembly the task list adds `'wasm-unsafe-eval'` to the security policy only under consent version 4. WebGPU timing would require device setup that may take hundreds of milliseconds on first use, so it is omitted.

### Return visits in 0.4

`public/fp/marks.js` leaves a site-only random number and timestamp in the browser. On return it checks each location before writing and reports `marks.found`. After all reads it writes the marker again and reports `marks.left`.

- The eight locations are a cookie, localStorage, sessionStorage, IndexedDB, Cache Storage, a private file (OPFS), a service worker that controls no pages, and the normal HTTP cache. `/c/mark` is the site’s only cacheable response.
- Cookie and cache lifetimes follow retention, capped at 365 days. `headers.cookie` excludes the marker from its count to preserve comparability with 0.3.
- The withdrawal confirmation sends `Clear-Site-Data` and a script also clears each location. After server-side deletion or expiry, the next home page or invitation visit clears orphaned markers. If the browser never returns, the marker remains until the browser clears it.
- A marker changes some readings, including database count and storage use. These belong in `*/moment` to keep other hashes stable.

### Testing sensitivity in 0.4

Use `tools/sensitivity.mjs` to change one thing at a time in ordinary Chrome. Compare against readings that stay stable across repeat visits. A debugging client may leave the page unchanged. Repeat measurements in the target environment because browser version, graphics environment and window mode affect the result.

### Recording actions

- The contract uses `mousemove`, while `getCoalescedEvents()` is available on pointer events. The recorder passes samples from `pointermove` to the following `mousemove`. `data.points` keeps each position and time because trajectory features such as those in BeCAPTCHA-Mouse need sampling above display refresh rate.
- `data.press_id` pairs presses and releases even when keys overlap. This preserves hold times without identifying keys.
- Browser `t_ms` starts at consent using the visitor’s clock and event `timeStamp`. HTTP and TLS readings use the server clock. Account for clock differences when comparing sources.
- `data.since_reveal_ms` measures time from a field appearing to the action, the reaction time used by AgentShield.

## 4. Contract compatibility

All original fields keep their names. The following fields extend the contract.

| File | Additional fields |
|---|---|
| sessions | `run_seed`, `reps`, `device_class_source`, `client_epoch_ms`, `arena_version`, `lang`, `consent_lang` and `lang_changed` |
| fingerprints | `realm` for the exact environment, `phase` for `start` or a later `page`, `request` for request type and `connection` for connection ID |
| events | `page_load`, `page_seq` for detecting gaps within a page, and `data` fields including `points`, `press_id`, `since_reveal_ms`, `lag_ms`, `screenX/Y` and touch radii |

Event types outside the original contract go into `extra/events_ext.jsonl` to keep strict readers working. Task results and difficulty go into `extra/tasks.jsonl`. Readers can ignore both files.

| Requirement | Implementation | Verification |
|---|---|---|
| No collection without an invitation | No recorder before consent, API returns 401 and data directory stays byte-identical | `boundary.test.mjs` |
| Notice before consent | Create the session only after agreement | `boundary.test.mjs` |
| Withdrawal and deletion at any time | Withdrawal on each session page and via personal link. Clean local exports and shared parts. | `consent.test.mjs` |
| No actual characters | Only categories, lengths and pairing IDs. Reject raw columns by name. Search all stored data for test input. | `collect.test.mjs`, `stream.test.mjs` |
| No real personal details | Fictional details card without phone or email fields. Grade in memory and keep only correctness. | `collect.test.mjs` |
| IP truncation | Keep /24 or /48 and ASN. Truncate addresses in headers and WebRTC. | Unit tests and `collect.test.mjs` |
| No indexing or third parties | Response headers, meta tags, robots.txt and a policy limited to site origins | `boundary.test.mjs` |
| Local storage with configurable retention | `ARENA_RETENTION_DAYS` defaults to 90 | Unit tests |

The ClientHello arrives when a connection opens, before consent. It stays in memory until a consenting session uses that connection. Otherwise the handshake data disappears with the connection.

## 5. Deployment

Follow the [deployment example and checks](README.md#hosting). Keep certificates, data and environment settings outside the code directory. During upgrades clean old backups and moved exports as well. See the [changelog](../CHANGELOG.md).

## 6. Tasks and difficulty

| Task | Procedure | Fixed across seeds |
|---|---|---|
| Registration | Seven fields appear in sequence. Copy the details card, including a nickname and a passphrase. A separate trap field is visually hidden. | About 53 ASCII characters plus a four-character nickname, two choices and 4.05 seconds of delays |
| Search | Enter a code and match model and color among 20 results. | Five characters, target at position 12 on page two |
| Reading | Read eight paragraphs and answer three questions without looking back. | Length varies by at most 1% within each edition |
| Shopping | Pick a product, color, size, quantity of three and address, then order. | 12 items, target in slot nine and at least nine clicks |
| Slider | Align with the dashed box three times. Retry misses. | Same total travel, 1.5% tolerance |
| Sorting | Drag five cards into three bins. | Card and bin counts |
| Phone gestures | Swipe to a slide, hold a tile and spread two fingers. | Four swipes, 0.6-second hold and twofold zoom |

`--run` or `--seed` determines the seed. In one round people and agents see the same tasks. The two languages share ordering, option positions and grading rules. The nickname uses four letters in English and four Chinese characters in Chinese. The legacy `typed_cjk` field counts that slot. The reading task reports actual character counts by language. Unit tests check 300 seeds. Only the server gets the answer key.

## 7. Experimental procedure

1. Start with three to five people and five sessions per agent configuration. Check completeness and unintended collection only.
2. Run controls on every Waymark machine. Have a person use ordinary Chrome and run `plain-chrome-cdp` on that machine too. Otherwise the detector may learn machine differences.
3. Use one `--run` per collection round and give people and agents the same tasks. Include Windows, macOS, Android and iPhone where possible. For context, FP-Agent used 56 students with three repetitions per task. Its authors identified the student-only sample as a limitation.
4. Split training and test sets by participant. Reserve unseen seeds and agent versions for testing. FP-Agent reported a drop in behavior-only F1 of up to 0.369 on unfamiliar tasks.
5. Evaluate network signals, fingerprints and behavior separately and together. Inspect the strongest contributors in each group.
6. Change one Waymark setting per round. Collect with a fresh seed. Check overlap with the human distribution, overall separation and any newly distinguishing features.
7. Let the analyzer set a stopping rule. A useful measure is detection rate at a fixed 1% false positive rate on held-out people. Overall accuracy can hide these errors.

Use this site only with invited participants and our own agents.

## 8. Operational decisions

| Question | Default |
|---|---|
| How much does withdrawal delete? | All sessions for the participant ID. Personal invitations expire and shared invitations remain available. |
| Must agents agree? | Yes. They follow the same flow as people. |
| What happens to existing exports? | Local copies still at registered paths are cleaned automatically. Handle moved copies manually. Prefer fresh exports for each analysis and avoid long-lived copies. |
| What about Chrome’s password leak checks and autofill requests? | Keep the password field to reflect ordinary sign-in pages. Use a fictional passphrase. Chrome itself can make requests to Google independently of the site. |
| Are complete canvas images stored? | Only hashes and lengths are retained. |
| Which session receives data from a stale tab? | Neither. The server rejects uploads whose session ID differs. |
| How can a participant choose a language? | English is the default. Add `?lang=en` or `?lang=zh` to the invitation. The session keeps that language. |

## 9. Coverage review and omissions

A source review on December 24, 2026 informed these additions in 0.3.

| Source | Additions |
|---|---|
| CreepJS | Hashes of globals, element and CSS properties, SVG text metrics, audio defaults and silence, recursion depth, more math functions, stylesheet and matchMedia cross-checks, extra media queries, MediaSource types and worker getter checks |
| FingerprintJS | CPU architecture from NaN sign, monochrome depth, screen edges, Apple Pay, private click measurement and content blocking |
| BotD | More than ten global and document names, process, bind source, window.external and PhantomJS stacks |
| brotector | Playwright, Puppeteer and Selenium in call stacks and empty high-entropy values |
| tls.peet.ws | SYN, per-request HTTP/2 priority, QUIC, and TCP and TLS round trips |

Deliberate omissions include the following.

- CreepJS trust scores and device predictions require an online sample database and are already conclusions.
- TrackMe’s peetprint (GPL-3.0) and JA4T and JA4H (FoxIO license) are omitted. The raw fields remain available.
- FingerprintJS uses a long, frequently changing selector list to identify blocking lists. Here nine class names test whether elements are hidden.
- Separate Date precision tests add little because `js.clock_step_ms` already reveals Firefox timer rounding.
- DNS leak tests require an authoritative DNS server under our control.
- The Waymark driver has no touch input. `loop.py` rejects phone configurations for that arm. The Chrome phone driver covers gestures.
