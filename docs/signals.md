# What the arena records

Look up a signal in Waymark Range 0.5.0, where the site reads it, what it can help explain and what the record leaves out.

[简体中文](signals.zh-CN.md) · [Guides](README.md) · [Export contract](../arena/CONTRACT.md)

- [Entry visibility](#entry-visibility) · [Reading the export](#reading-the-export) · [Network and TLS](#network-and-tls)
- [HTTP](#http) · [Frames and workers](#frames-and-workers) · [Navigator and hints](#navigator-and-hints)
- [Screen and engine](#screen-and-engine) · [Graphics](#graphics) · [Audio](#audio)
- [Fonts and layout](#fonts-and-layout) · [Automation traces](#automation-traces) · [Storage marks](#storage-marks)
- [API snapshots](#api-snapshots) · [Timing](#timing) · [Event records](#event-records)
- [Pointer](#pointer) · [Keys](#keys) · [Touch](#touch)
- [Scroll](#scroll) · [Focus](#focus) · [Exclusions](#exclusions)

**Start with the session.** Check `entry`, `consent_version` and the task before comparing two values. A missing row, a failed read, an absent property and a measured `false` have different meanings. Any one observation can have several explanations.

## Entry visibility

| Observation | Proxy on 443 | Direct TLS |
|---|---|---|
| Page scripts, tasks, marks | Yes, subject to browser support | Same probes, different origin if the port differs |
| HTTP, IP prefix | Forwarded headers and reported HTTP version. Order can change | Received headers and protocol |
| TLS | `tls.edge.*` from nginx | ClientHello, JA3, JA4, negotiation and timing |
| HTTP/2 frames and priorities | No | When HTTP/2 is used |
| TCP SYN | No | Optional Linux helper |
| QUIC Initial | No | Only if UDP works and a unique session matches |


In the [example deployment](../arena/deploy/nginx-range.conf) nginx terminates TLS on 443. The [proxy listener](../arena/src/server/proxied.mjs) drops `X-Range-*`, `Host` and `Connection` from observed headers. [Direct listeners](../arena/src/server/config.mjs) normally use 8443 and 8444 for the page and frame. A TCP intermediary can still be the peer. Use the actual session entry, even if the invitation requested another.

## Reading the export

Use `session_id` to join records. The [catalogue](../arena/catalog/catalog.mjs) lists 239 fingerprint names or patterns, including `headers.*`. The named events cover 24 core and 17 extra types. Separate tables preserve browser-specific readings. The examples below explain possible uses. The analyzer only tests a subset.

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `sessions.jsonl` | Server at consent and on updates | Identify the run, arm, device, entry and permissions | [app.mjs](../arena/src/server/app.mjs)<br>[export.mjs](../arena/src/server/export.mjs) |
| `fingerprints.jsonl` | Server `http` or `tls` and browser `js` | Compare a named value by context, realm, phase, connection or request | [app.mjs](../arena/src/server/app.mjs)<br>[ingest.mjs](../arena/src/server/ingest.mjs) |
| `events.jsonl`<br>`extra/events_ext.jsonl` | Task list and task pages | Link named actions to task steps and outcomes | [recorder.js](../arena/public/recorder.js)<br>[export.mjs](../arena/src/server/export.mjs) |
| `extra/tasks.jsonl`<br>`extra/progress.json` | Server grading and export totals | Separate correctness, completion and group size | [app.mjs](../arena/src/server/app.mjs)<br>[progress.mjs](../arena/src/server/progress.mjs) |
| `extra/requests.jsonl` | Session requests at the server | Recover request order and connection reuse | [ingest.mjs](../arena/src/server/ingest.mjs) |
| `extra/surface.jsonl`<br>`extra/parts/` | Browser API snapshots by realm | Inspect a large value by its hash | [surface.js](../arena/public/fp/surface.js)<br>[parts.mjs](../arena/src/server/parts.mjs) |
| `extra/stream.jsonl` | Event interfaces, performance, changes and samples | Inspect individual fields and timings | [raw.js](../arena/public/raw.js)<br>[columns.js](../arena/public/fp/columns.js) |

[Consent version 4](../arena/src/server/config.mjs) enables the request, surface and stream files, marks, raw network bytes and `tcp.port_range`. A resumed older session keeps its original limits. Use only invented task values. [Read the exclusions](#exclusions) before collecting.

<details>
<summary>Session fields, clocks and task results</summary>

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `run_id`<br>`participant_id`<br>`session_id`<br>`run_seed`<br>`reps` | Invitation and session creation | Match visits, participants and seeded repetitions | [invites.mjs](../arena/src/server/invites.mjs)<br>[app.mjs](../arena/src/server/app.mjs) |
| `actor`<br>`network_note`<br>`device_class`<br>`device_class_source` | Type, tool, version, configuration, optional machine code and note. Device set by invite or inferred from UA and hints | Keep operator labels separate from measured traits | [invites.mjs](../arena/src/server/invites.mjs)<br>[app.mjs](../arena/src/server/app.mjs) |
| `started_at`<br>`client_epoch_ms`<br>`arena_version`<br>`consent_version`<br>`consent_generate` | Server start time and client clock at submission, with server fallback. Separate opt-in flag if granted | Align clocks and check which use was allowed | [app.mjs](../arena/src/server/app.mjs) |
| `shared_link`<br>`entry`<br>`entry_changed`<br>`cookies`<br>`mark`<br>`automation_traces` | Link type, actual route, cookie support, mark ID and trace list when available | Check route changes, returns and human group eligibility | [app.mjs](../arena/src/server/app.mjs)<br>[progress.mjs](../arena/src/server/progress.mjs) |
| `source`<br>`category`<br>`name`<br>`value`<br>`context`<br>`realm`<br>`phase`<br>`t_ms` | JS time origin plus probe timestamp minus client epoch. Server observations use elapsed server time | Separate arrival and later reads. Clocks can differ | [ingest.mjs](../arena/src/server/ingest.mjs)<br>[run.js](../arena/public/fp/run.js) |
| `task_id`<br>`kind`<br>`rep`<br>`seed`<br>`difficulty`<br>`started_ms`<br>`ended_ms`<br>`attempts`<br>`ok`<br>`checks` | Form fields and trap, search choice, quiz, order, slider rounds, card bins or slide, tile and zoom | Compare like tasks and inspect individual grading results | [index.mjs](../arena/src/tasks/index.mjs)<br>[app.mjs](../arena/src/server/app.mjs) |
| `needed`<br>`kinds` | Totals by actor kind and device, including sessions, complete, direct, excluded, groups, machines and missing | Check the 20-group target against finished visits | [progress.mjs](../arena/src/server/progress.mjs) |

</details>

## Network and TLS

The [server](../arena/src/server/app.mjs) describes up to 24 connections in the live session set. It labels the first as `main` and later ones by their first observed requester. IP and HTTP use source `http`. TLS, TCP and QUIC use `tls`. WebRTC is read by the page.

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `ip.prefix`<br>`ip.scope` | Peer address reduced to IPv4 /24 or IPv6 /48 and address scope | Compare network paths across visits | [ip.mjs](../arena/src/server/ip.mjs)<br>[app.mjs](../arena/src/server/app.mjs) |
| `ip.asn`<br>`ip.as_name`<br>`ip.country` | Optional local network table | Identify the network operator and approximate country | [ip.mjs](../arena/src/server/ip.mjs) |
| `ip.timezone_fits_country` | Page time zone and network country when available | Spot a possible routing or clock mismatch | [app.mjs](../arena/src/server/app.mjs)<br>[ip.mjs](../arena/src/server/ip.mjs) |
| `tls.edge.negotiated`<br>`tls.edge.ciphers`<br>`tls.edge.curves` | Proxy reports protocol, cipher, curve, ALPN and offered lists | Compare what the edge saw and accepted | [proxied.mjs](../arena/src/server/proxied.mjs) |
| `tls.edge.resumed`<br>`tls.edge.rtt_ms` | Proxy reuse indicator and round trip | Explain a shorter repeat connection | [proxied.mjs](../arena/src/server/proxied.mjs) |
| `webrtc.offer` | Local audio and video offer, codecs and hashes of extensions and format parameters | Compare media stacks | [main.js](../arena/public/fp/main.js) |
| `webrtc.candidates` | ICE candidate type, protocol, shortened address, masked mDNS, STUN flag and errors | Check other possible network routes without placing a call | [main.js](../arena/public/fp/main.js)<br>[stun.mjs](../arena/src/server/stun.mjs) |

<details>
<summary>Direct TLS handshake and connection timing</summary>

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `tls.ja3`<br>`tls.ja3_raw` | ClientHello digest and input string | Compare ordered offers | [tls-parse.mjs](../arena/src/server/tls-parse.mjs) |
| `tls.ja4`<br>`tls.ja4_r`<br>`tls.ja4_ro` | JA4 and inputs in normalized and original order | Distinguish shuffling from changed capabilities | [tls-parse.mjs](../arena/src/server/tls-parse.mjs) |
| `tls.record_version`<br>`tls.legacy_version`<br>`tls.supported_versions` | Record, compatibility and offered versions | Check version negotiation | [tls-parse.mjs](../arena/src/server/tls-parse.mjs) |
| `tls.ciphers`<br>`tls.extensions`<br>`tls.extensions_sorted`<br>`tls.grease` | Ordered lists, extension list sorted without GREASE and presence of reserved values | Compare stable options and order across connections | [tls-parse.mjs](../arena/src/server/tls-parse.mjs) |
| `tls.groups`<br>`tls.key_shares`<br>`tls.signature_algorithms` | Supported groups, share groups and lengths, signature list | Recognize client defaults | [tls-parse.mjs](../arena/src/server/tls-parse.mjs) |
| `tls.alpn`<br>`tls.alps`<br>`tls.cert_compression`<br>`tls.psk_modes` | Application protocols, settings protocols, certificate compression and PSK modes | Check protocol features offered together | [tls-parse.mjs](../arena/src/server/tls-parse.mjs) |
| `tls.sni`<br>`tls.ech_length`<br>`tls.session_id_length` | Domain presence, encrypted hello extension length and session ID length | Compare handshake layouts | [tls-parse.mjs](../arena/src/server/tls-parse.mjs) |
| `tls.resumption`<br>`tls.negotiated` | PSK and ticket flags, actual reuse, protocol, cipher and ALPN | Separate a new handshake from reuse | [tls-parse.mjs](../arena/src/server/tls-parse.mjs)<br>[net.mjs](../arena/src/server/net.mjs) |
| `tls.hello_length`<br>`tls.hello_records`<br>`tls.hello_reads`<br>`tls.timing` | Size, records, socket reads and milliseconds from accept to hello to secure | Explain fragmentation and delay | [tls-parse.mjs](../arena/src/server/tls-parse.mjs) |
| `tls.hello_raw` | Full ClientHello records in base64 | Recheck details the parser did not name | [tls-parse.mjs](../arena/src/server/tls-parse.mjs) |

</details>

<details>
<summary>Optional TCP and QUIC observations on the direct entry</summary>

TCP needs the Linux SYN helper. The direct site can advertise a UDP port via `Alt-Svc`. QUIC needs a willing client, a trusted certificate and a reachable port. The server keeps an Initial only if exactly one session at that address was offered the port within 60 seconds. The listener handles the opening packets and version negotiation. It serves no HTTP/3 pages.

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `tcp.signature`<br>`tcp.ttl` | SYN signature in p0f style, observed TTL, estimated starting TTL and hops | Check peer stack and path length | [syn.mjs](../arena/src/server/syn.mjs)<br>[syn-accept.py](../arena/src/server/syn-accept.py) |
| `tcp.window`<br>`tcp.window_scale`<br>`tcp.mss`<br>`tcp.options` | Initial window, scaling, maximum segment size and option order | Compare TCP defaults | [syn.mjs](../arena/src/server/syn.mjs) |
| `tcp.flags`<br>`tcp.syn_length`<br>`tcp.port_range` | IP version, DF, zero ID, ECN, DSCP, timestamps, SACK, packet length and source port band | Look for different stack or intermediary settings | [syn.mjs](../arena/src/server/syn.mjs) |
| `tcp.handshake_rtt_ms`<br>`tcp.syn_raw` | Kernel round trip and masked SYN bytes with blanked offsets | Check delay and reparse options | [syn.mjs](../arena/src/server/syn.mjs)<br>[syn-accept.py](../arena/src/server/syn-accept.py) |
| `quic.initial`<br>`quic.frames` | Version, connection ID and token lengths, first packet number and length, packet count, datagram sizes and frames | Compare how UDP connections begin | [quic.mjs](../arena/src/server/quic.mjs) |
| `quic.transport_parameters`<br>`quic.transport_parameter_order` | Values and wire order from the QUIC hello | Compare transport defaults | [quic.mjs](../arena/src/server/quic.mjs) |
| `quic.ja4`<br>`quic.ja4_r`<br>`quic.ja3` | JA4, its input and JA3 from that hello | Compare TCP and QUIC offers | [quic.mjs](../arena/src/server/quic.mjs) |
| `quic.extensions_sorted`<br>`quic.ciphers`<br>`quic.groups`<br>`quic.alpn` | Sorted extensions without GREASE, offered ciphers, groups and protocols | Check client capabilities over UDP | [quic.mjs](../arena/src/server/quic.mjs) |
| `quic.hello_length`<br>`quic.hello_raw` | Size and base64 of the reassembled hello | Recheck handshake parsing | [quic.mjs](../arena/src/server/quic.mjs) |

</details>

## HTTP

The server deduplicates named header observations. Count requests in `extra/requests.jsonl`. The [request probes](../arena/public/fp/run.js) exercise different initiators, including images, fonts, video, modules, prefetch, XHR, beacons, streams and sockets.

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `headers.order`<br>`headers.*` | Received names in order and a row per retained field, including User-Agent, language, Client Hints and Sec-Fetch | Compare identity, preferences and request context with JS | [ingest.mjs](../arena/src/server/ingest.mjs) |
| `http.version` | Direct or proxy-reported request version | Check protocol choice | [ingest.mjs](../arena/src/server/ingest.mjs)<br>[proxied.mjs](../arena/src/server/proxied.mjs) |
| `connection`<br>`n`<br>`stream`<br>`since_accept_ms`<br>`since_last_ms` | Connection ID, request number, stream ID and times since accept and last request | See parallel loads and reuse | [ingest.mjs](../arena/src/server/ingest.mjs)<br>[app.mjs](../arena/src/server/app.mjs) |
| `version`<br>`request`<br>`context`<br>`realm`<br>`path`<br>`body_bytes` | Version, method, destination, mode, probe kind, origin of request, allowed path or `other` and declared content length | Tell a task submission from a subresource | [ingest.mjs](../arena/src/server/ingest.mjs) |
| `order`<br>`names`<br>`t_ms`<br>`entry` | Header order digest, names on first occurrence, elapsed time and entry on change | Recover repeated order and route changes | [ingest.mjs](../arena/src/server/ingest.mjs)<br>[app.mjs](../arena/src/server/app.mjs) |

<details>
<summary>HTTP/2 on direct connections</summary>

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `http2.fingerprint`<br>`http2.settings`<br>`http2.window_update` | Opening settings and window update, combined with priority and pseudo-header order | Compare connection setup | [h2-parse.mjs](../arena/src/server/h2-parse.mjs) |
| `http2.priority_frames`<br>`http2.headers_priority`<br>`http2.pseudo_header_order`<br>`http2.first_frames` | First frames, dependencies, first header priority and pseudo-header sequence | Compare scheduling and encoding | [h2-parse.mjs](../arena/src/server/h2-parse.mjs) |
| `http2.request_priority` | Each observed stream's weight, exclusivity, dependency class and priority update | See which resources a browser favors | [h2-parse.mjs](../arena/src/server/h2-parse.mjs) |
| `http2.raw` | Opening frame bytes through first headers, sensitive HPACK values blanked with offsets | Check header compression choices | [h2-parse.mjs](../arena/src/server/h2-parse.mjs)<br>[hpack-mask.mjs](../arena/src/server/hpack-mask.mjs) |

</details>

## Frames and workers

`context` names the kind of environment. `realm` names a particular one. Compare the same reading across environments, as in [My data](tour.md#my-data). `phase` separates startup from later page checks. A probe may return `null` or an error name and short message. Some navigator fields distinguish `(absent)` from `undefined`.

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `main`<br>`page` | Top document and window-only probes | Establish the reference for other environments | [run.js](../arena/public/fp/run.js)<br>[main.js](../arena/public/fp/main.js) |
| `iframe`<br>`new-frame` | Quick read inside a newly created blank frame | Check values before later scripts can change them | [run.js](../arena/public/fp/run.js)<br>[env.js](../arena/public/fp/env.js) |
| `same-origin`<br>`cross-origin` | Loaded frames on the page origin and a second origin, with a server echo | Check origin and embedding effects | [run.js](../arena/public/fp/run.js)<br>[frame.js](../arena/public/fp/frame.js) |
| `worker`<br>`dedicated-worker`<br>`shared-worker` | Dedicated and shared scripts with worker requests | Compare values available away from the document | [run.js](../arena/public/fp/run.js)<br>[worker.js](../arena/public/fp/worker.js) |
| `serviceworker`<br>`service-worker` | Registered worker queried by message, with no fetch handler | Check another independent environment | [run.js](../arena/public/fp/run.js)<br>[sw.js](../arena/public/sw.js) |
| `context.failed` | Short failure reason on a failed or stalled environment read | Distinguish a missing environment from differing values | [run.js](../arena/public/fp/run.js) |

## Navigator and hints

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `navigator.userAgent`<br>`navigator.appVersion`<br>`navigator.platform` | Navigator in page, frames and workers | Compare OS and version with HTTP | [env.js](../arena/public/fp/env.js) |
| `navigator.vendor`<br>`navigator.product`<br>`navigator.productSub` | Vendor and compatibility strings | Check whether the family of strings is consistent | [env.js](../arena/public/fp/env.js) |
| `navigator.oscpu`<br>`navigator.cpuClass`<br>`navigator.buildID` | Legacy OS, CPU and build fields when exposed | Distinguish browser families | [env.js](../arena/public/fp/env.js) |
| `navigator.userAgentData`<br>`navigator.userAgentData.highEntropy` | Brands, mobile, platform and version, architecture, bitness, form factors, model, full browser versions and WoW64 | Compare Client Hints with the UA and request headers | [env.js](../arena/public/fp/env.js) |
| `navigator.hardwareConcurrency`<br>`navigator.deviceMemory`<br>`navigator.maxTouchPoints` | Logical processor count, reported memory and touch capacity | Check whether device claims fit measured capabilities | [env.js](../arena/public/fp/env.js) |
| `navigator.language`<br>`navigator.languages` | Primary language and ordered preferences | Compare locale and Accept-Language | [env.js](../arena/public/fp/env.js) |
| `navigator.webdriver`<br>`navigator.onLine`<br>`navigator.cookieEnabled` | Automation, connectivity and cookie flags | Interpret driver, network and storage behavior | [env.js](../arena/public/fp/env.js) |
| `navigator.doNotTrack`<br>`navigator.globalPrivacyControl`<br>`navigator.pdfViewerEnabled` | Privacy and PDF viewer flags | Check settings and plugin claims | [env.js](../arena/public/fp/env.js) |
| `navigator.connection`<br>`navigator.battery` | Connection type, effective type, RTT, downlink, maximum and data saver. Charging, full and time availability flags | Interpret load speed and power conditions | [env.js](../arena/public/fp/env.js)<br>[main.js](../arena/public/fp/main.js) |

<details>
<summary>Locale, permissions, plugins and media</summary>

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `timezone.name`<br>`timezone.offset_minutes`<br>`timezone.offsets_by_year`<br>`timezone.date_text` | Zone, current offset, January and July offsets for six years from 1950 to 2026 and a fixed date string | Check time zone rules and local formatting | [env.js](../arena/public/fp/env.js) |
| `intl.locales`<br>`intl.calendar`<br>`intl.formatted` | Resolved locales, calendar, numbering, hour cycle and formatted date and number examples | Compare locale behavior across APIs | [env.js](../arena/public/fp/env.js) |
| `permissions.states`<br>`permissions.notification` | Sixteen permission queries with errors and separate notification permission | Compare responses without opening permission dialogs | [env.js](../arena/public/fp/env.js) |
| `navigator.api_presence`<br>`navigator.keyboard_layout` | Selected device and platform APIs and a hash of the sorted keyboard layout map | Compare OS and input capabilities | [main.js](../arena/public/fp/main.js) |
| `navigator.plugins`<br>`navigator.mimeTypes` | Plugin names, filenames, types, object classes, refresh and consistency checks | Check built-in handlers and their object types | [main.js](../arena/public/fp/main.js) |
| `media.devices`<br>`media.speech_voices` | Device counts by kind, labels present, group count. Voice counts, local count, names and languages hash, default language | Understand hardware and speech support | [main.js](../arena/public/fp/main.js) |
| `media.can_play`<br>`media.source_types`<br>`media.recorder` | Playback answers, supported media sources and recording types | Choose compatible formats | [main.js](../arena/public/fp/main.js) |
| `media.decoding`<br>`media.drm` | H.264, HEVC and AV1 support, smoothness and power efficiency, plus key system access checks | Check advertised playback capabilities | [main.js](../arena/public/fp/main.js) |

</details>

## Screen and engine

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `screen.width`<br>`screen.height`<br>`screen.availWidth`<br>`screen.availHeight` | Full and available screen dimensions | Compare available desktop and viewport | [env.js](../arena/public/fp/env.js) |
| `screen.colorDepth`<br>`screen.pixelDepth`<br>`window.devicePixelRatio` | Reported depths and pixel ratio | Check rendering scale | [env.js](../arena/public/fp/env.js) |
| `screen.orientation`<br>`screen.avail_offset`<br>`screen.frame`<br>`screen.isExtended` | Orientation and angle, offsets, margins and extended display flag | Explain rotation or multiple displays | [main.js](../arena/public/fp/main.js) |
| `window.size`<br>`window.visualViewport`<br>`window.scrollbar_width` | Inner, outer and client sizes, window position, viewport size and scale, scrollbar measurement | Compare zoom and window geometry | [main.js](../arena/public/fp/main.js) |
| `media.queries`<br>`media.queries_more` | CSS queries for color, range, pointers, hover, accessibility preferences, display, update, orientation, aspect, grid, scripting, overflow and posture | Choose layout and input style | [main.js](../arena/public/fp/main.js) |
| `media.screen_agrees`<br>`media.stylesheet_agrees`<br>`touch.support` | Media queries versus dimensions and applied CSS, touch limit, event and handler support | Check agreement across layout and JS | [main.js](../arena/public/fp/main.js) |

<details>
<summary>JavaScript, CSS, platform and page checks</summary>

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `js.math`<br>`js.math_hash`<br>`js.nan_sign` | Fixed calculations, digest of a wider set and one NaN byte | Compare numeric behavior | [env.js](../arena/public/fp/env.js) |
| `js.eval_length`<br>`js.features`<br>`js.global_count` | Printed eval length, feature digest and global property count | Compare engine generations | [env.js](../arena/public/fp/env.js) |
| `js.error_messages`<br>`js.error_stack`<br>`js.stack_depth` | Fixed invalid operations, stack line count and rounded recursion depth | Compare exception behavior | [env.js](../arena/public/fp/env.js)<br>[main.js](../arena/public/fp/main.js) |
| `js.clock_step_ms`<br>`js.cross_origin_isolated` | Smallest observed positive timer step and isolation flag | Explain clock precision | [env.js](../arena/public/fp/env.js) |
| `window.vendor_flavors`<br>`window.api_presence`<br>`window.key_hash`<br>`html.element_keys` | Vendor markers, selected APIs and summaries of window and element keys | Compare exposed browser features | [main.js](../arena/public/fp/main.js) |
| `css.system_colors`<br>`css.features`<br>`css.property_count`<br>`css.property_hash` | Computed colors, supported rules, property count and digest | Check platform theme and style engine | [main.js](../arena/public/fp/main.js) |
| `platform.apple`<br>`page.hidden_by_filters` | Payment capability, private click support and hidden test elements with ad, consent or social class names | Interpret platform and content filtering effects | [main.js](../arena/public/fp/main.js) |

</details>

## Graphics

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `webgl.available`<br>`webgl2.available` | Canvas context creation for each version | Identify available rendering paths | [main.js](../arena/public/fp/main.js) |
| `webgl.unmasked_vendor`<br>`webgl.unmasked_renderer`<br>`webgl2.unmasked_vendor`<br>`webgl2.unmasked_renderer` | Debug extension if exposed | Compare reported GPU and renderer | [main.js](../arena/public/fp/main.js) |
| `webgl.parameters`<br>`webgl2.parameters`<br>`webgl.extensions`<br>`webgl2.extensions` | Implementation strings, limits and extension lists | Check supported feature combinations | [main.js](../arena/public/fp/main.js) |
| `webgl.context_attributes`<br>`webgl2.context_attributes`<br>`webgl.shader_precision`<br>`webgl2.shader_precision` | Context defaults and vertex and fragment precision | Compare shader behavior | [main.js](../arena/public/fp/main.js) |
| `webgl.anisotropy`<br>`webgl2.anisotropy`<br>`webgl.render_hash`<br>`webgl2.render_hash` | Anisotropic filtering limit and triangle rendering digest | Compare output against advertised limits | [main.js](../arena/public/fp/main.js) |
| `webgl.offscreen`<br>`webgpu.adapter` | Offscreen renderer, limits and extension hash. WebGPU adapter info, fallback flag, features hash, texture and buffer limits | Compare graphics paths across environments | [env.js](../arena/public/fp/env.js) |
| `canvas.image`<br>`canvas.pixels`<br>`canvas.offscreen_hash` | Fixed drawing, encoded length, image and pixel hashes, repeat stability and offscreen digest | Compare encoding and rasterization | [main.js](../arena/public/fp/main.js)<br>[env.js](../arena/public/fp/env.js) |
| `canvas.flat_fill_errors`<br>`canvas.data_url_agrees` | Wrong pixels in a solid fill and agreement after a pixel round trip | Detect changes during readback | [main.js](../arena/public/fp/main.js) |
| `canvas.text_metrics`<br>`canvas.winding`<br>`canvas.formats` | Text bounds, even-odd fill and WebP, JPEG and AVIF encoding tests | Check text, path and image support | [main.js](../arena/public/fp/main.js) |

## Audio

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `audio.fingerprint` | Three offline oscillator and compressor runs, sample sum, reduction, channel copy differences and stability | Compare repeat renders | [main.js](../arena/public/fp/main.js) |
| `audio.silence_errors`<br>`audio.node_defaults` | Nonzero samples at zero gain and a digest of node defaults | Check silence and implementation defaults | [main.js](../arena/public/fp/main.js) |
| `audio.context` | Sample rate, base and output latency, maximum channels and state | Interpret playback conditions | [main.js](../arena/public/fp/main.js) |

## Fonts and layout

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `fonts.by_canvas`<br>`fonts.by_layout`<br>`fonts.check_api` | Fixed list against three fallback families by canvas and DOM, font check count and contradictions | Compare reported and measured availability | [main.js](../arena/public/fp/main.js) |
| `fonts.preferences`<br>`fonts.system`<br>`fonts.offscreen_widths` | Generic family widths, computed system fonts and offscreen text measurements | Compare fallback and platform defaults | [main.js](../arena/public/fp/main.js)<br>[env.js](../arena/public/fp/env.js) |
| `layout.emoji_rects`<br>`layout.rects`<br>`svg.text_rects` | Bounds of emoji, positioned elements and SVG text | Compare glyphs and fractional layout | [main.js](../arena/public/fp/main.js) |

## Automation traces

The short checks repeat on task pages. [Progress](../arena/src/server/progress.mjs) flags a human visit for a true webdriver value, main-page stack preparation, known automation names or a headless user agent. Opening developer tools can also trigger inspector readings. The report applies [separate rules](architecture.md#from-difference-to-finding).

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `automation.webdriver`<br>`automation.inspector` | Webdriver value, placement and enumerability. Counts of stack preparation and name and stack getter reads on logged errors | Check for a driver or debugging client | [automation.js](../arena/public/fp/automation.js)<br>[env.js](../arena/public/fp/env.js) |
| `automation.globals`<br>`automation.document_marks` | Known and extra global names, document keys, HTML attributes and marked element count | Spot added script bindings or annotations | [automation.js](../arena/public/fp/automation.js) |
| `automation.focus`<br>`automation.page_uncovered` | Focus, visibility, activation, active element and occlusion test | Check whether the page was visible during an action | [automation.js](../arena/public/fp/automation.js) |
| `automation.window_shape`<br>`automation.frame_rhythm` | Window and screen fit, margins, frame count, median and maximum interval | Explain unusual window sizes or paint gaps | [automation.js](../arena/public/fp/automation.js) |

<details>
<summary>Additional startup checks and function comparisons</summary>

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `automation.policy_holds`<br>`automation.timer_clamp_ms` | Whether policy blocks an inline style and average delay of chained zero timers | Check policy enforcement and scheduling | [automation.js](../arena/public/fp/automation.js) |
| `automation.chrome_object`<br>`automation.headless_hints` | Chrome object keys, shapes and position, UA markers, missing plugins or languages and other flags | Compare exposed features with browser mode | [automation.js](../arena/public/fp/automation.js) |
| `automation.notification_conflict`<br>`automation.empty_hints` | Two notification answers and list of empty high-entropy fields | Check for inconsistent settings | [automation.js](../arena/public/fp/automation.js) |
| `automation.stack_format`<br>`automation.engine_oddities` | Stack limit and hooks, bind implementation, process and engine checks | Interpret errors and alternate runtimes | [automation.js](../arena/public/fp/automation.js) |
| `lies.navigator_getters` | Navigator class, own properties, function names, prototypes and source in each environment | Check whether accessors differ by environment | [env.js](../arena/public/fp/env.js) |
| `lies.findings`<br>`lies.checked` | Count tested and failed checks for native text, names, keys, prototypes, construction, proxies, errors and stacks | Locate a function whose behavior changed | [lies.js](../arena/public/fp/lies.js) |
| `lies.own_properties`<br>`lies.navigator_prototype` | Own keys on navigator, screen and document, plus prototype comparison with a new frame | Find properties in unexpected places | [lies.js](../arena/public/fp/lies.js) |
| `lies.other_realm_reads`<br>`lies.frame_window`<br>`lies.wrong_receiver_messages` | Reads through the new frame, window identity and errors with an invalid receiver | Check whether both views agree | [lies.js](../arena/public/fp/lies.js) |

</details>

<details>
<summary>Changes during the visit</summary>

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `injected` | Extra event for unexpected top-level nodes, tag, ID, position and stacking order or an unexpected attribute name | Explain overlays and document changes | [recorder.js](../arena/public/recorder.js) |
| `change/member` | Stream of member, getter, setter or value changes, reason, kinds, restoration, key count, arity, getter numbers, booleans or lengths and field focus | Find short-lived changes around input | [watch.js](../arena/public/fp/watch.js) |
| `change/viewport` | Current and original getters for size, offsets, page position and scale, inner size, client height, trigger and trust | Explain zoom or a keyboard covering a field | [watch.js](../arena/public/fp/watch.js) |
| `change/cost` | Initial setup time, look count, busy and longest time, members watched | Estimate the observer's own overhead | [watch.js](../arena/public/fp/watch.js) |

</details>

## Storage marks

With consent version 4 the page looks for its own marks before leaving new ones. The newest valid mark supplies the ID. A different session increments the visit count. A private profile, a different port or cleanup can all change the result. See [retention](architecture.md#storage-and-retention).

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `storage.estimate`<br>`storage.persisted` | Reported quota and persistence state | Check storage policy by environment | [env.js](../arena/public/fp/env.js) |
| `storage.localStorage`<br>`storage.sessionStorage`<br>`storage.cookie_write` | Temporary write, read and removal tests | Check whether storage works in practice | [main.js](../arena/public/fp/main.js) |
| `storage.indexedDB`<br>`storage.opfs` | Open and delete a test database, request the origin-private file directory | Check access beyond cookies | [main.js](../arena/public/fp/main.js) |
| `marks.found`<br>`marks.left` | ID and visit, per-place match, age in seconds, previous visit, same session, presence, absence or error. Later write results | See what survived and where a write succeeded | [marks.js](../arena/public/fp/marks.js) |
| `cookie`<br>`localStorage`<br>`sessionStorage`<br>`indexedDB` | Site mark includes ID, visit, session and time in cookie, origin, tab and database storage | Compare lifetimes across stores | [marks.js](../arena/public/fp/marks.js) |
| `cacheStorage`<br>`privateFiles`<br>`serviceWorker`<br>`httpCache` | Cache Storage entry, private file, registration presence only and cached response derived from the cookie | Check partial cleanup or lost storage | [marks.js](../arena/public/fp/marks.js)<br>[app.mjs](../arena/src/server/app.mjs) |

## API snapshots

In `extra/surface.jsonl` each `parts` map points to compressed JSON blocks by hash. [The snapshot code](../arena/public/fp/surface.js) walks what this browser exposes, subject to depth, object and list limits. Part names below are the lookup keys. The new blank frame gets a quick read. Its named probes omit the slower engine, permission, storage, inspector and WebGPU checks. A failed snapshot can be missing.

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `shape/A-F`<br>`shape/G-N`<br>`shape/O-Z`<br>`shape/window` | Global objects grouped by path, keys in order, prototypes, descriptor flags, function arity, constants and up to 400 characters of unusual function source | Compare the API even when a value cannot be requested | [surface.js](../arena/public/fp/surface.js) |
| `values/window`<br>`values/document`<br>`values/moment` | Live getters, static and time-sensitive values, with type, length or exception markers | Separate fixed properties from changing state | [surface.js](../arena/public/fp/surface.js) |
| `made/objects`<br>`made/elements` | Objects created with test arguments, errors and default HTML, SVG and MathML element properties | Compare defaults including those absent from this page | [surface.js](../arena/public/fp/surface.js) |
| `drift`<br>`events`<br>`by-new-frame` | Two reads that differed, main-page listener map and a separate phase reading page functions through a fresh frame | Identify changing answers and check coverage | [surface.js](../arena/public/fp/surface.js)<br>[run.js](../arena/public/fp/run.js) |

<details>
<summary>What the calls in a block can return</summary>

The complete method list is `CALLS` in [surface.js](../arena/public/fp/surface.js). Each row below describes one family. A short named fingerprint can have a more detailed counterpart here. For instance, the keyboard layout hash and the layout map are different records.

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `calls/answers` | Document focus, storage access, animations, root, command and event support, feature policy, navigation and history, input pending, ink and window controls | Compare page capabilities and restrictions | [surface.js](../arena/public/fp/surface.js) |
| `calls/answers` | Hints, permissions, keyboard map, locks, battery, related apps, managed settings, gamepads, Java, sharing, Bluetooth, HID and USB counts, XR and contact properties | Check available platform integrations | [surface.js](../arena/public/fp/surface.js) |
| `calls/answers` | Device kinds and label and ID lengths, constraints, voices, speech and language model availability, media encoding and decoding, DRM, RTP, WebCodecs, media sources and recording | Compare hardware and software media paths | [surface.js](../arena/public/fp/surface.js) |
| `calls/answers` | Authenticator, digital credential and payment capabilities, clipboard formats, algorithm support, UUID length, Trusted Types, HTML, styles, Chrome functions, Intl, Atomics and WebAssembly | Compare supported operations | [surface.js](../arena/public/fp/surface.js) |
| `calls/moment` | Performance entries including resources, legacy Chrome timings, service worker registrations, quota, usage, counts of buckets, databases, caches and cookies | Explain state at the time of a reading | [surface.js](../arena/public/fp/surface.js) |
| `calls/gpu`<br>`calls/measured` | WebGL limits, WebGPU format and adapter. Fixed math, date, locale, font and body widths, local font tests and style names | Compare measured limits, formatting and layout | [surface.js](../arena/public/fp/surface.js) |

</details>

## Timing

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `performance.memory`<br>`performance.navigation_timing` | JS heap limit, navigation type, delivery, protocol and durations for connect, TLS, request and DOM | Separate network delay from page setup | [main.js](../arena/public/fp/main.js) |
| `performance/*`<br>`script/longanimationframe` | Supported observer entries including paints, shifts, event timing with a 16 ms threshold and long frames. Script rows link to the entry and classify source as own, extension, other or none | Find delays around an action | [raw.js](../arena/public/raw.js) |

The observer skips `mark`, `measure` and `resource`. A snapshot can still include performance entries. Stream type names remove hyphens from the entry type.

<details>
<summary>Timed samples on the task list</summary>

The first round checks a three-second budget before starting each part. A part can overrun it. Further visits to the list can add samples. Read the round, iteration and work label where present. A slow or interrupted visit may have only some rows.

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `sample/frame`<br>`sample/timer` | Animation timestamps and callback times, requested waits from 0 to 50 ms and actual delays | Measure late frames and timer clamping | [timing.js](../arena/public/fp/timing.js)<br>[run.js](../arena/public/fp/run.js) |
| `sample/loop`<br>`sample/idle` | Message channel delay, idle callback delay and time left | Estimate event loop pressure | [timing.js](../arena/public/fp/timing.js) |
| `sample/clock`<br>`sample/clocks` | Increments of the performance clock and differences from the date clock | Compare resolution and clock agreement | [timing.js](../arena/public/fp/timing.js) |
| `sample/script` | Integer, float, trigonometry, sort, text, JSON, objects, layout and 32 KiB, 512 KiB and 4 MiB memory walks | Compare the costs of fixed operations | [timing.js](../arena/public/fp/timing.js) |
| `sample/wasm`<br>`sample/graphics` | WebAssembly creation, integers, floats and memory. Graphics program, 32 and 256 pixel draws, optional GPU timings and texture upload with readback | Compare compute and rendering times | [timing.js](../arena/public/fp/timing.js) |
| `sample/worker`<br>`sample/sound` | Worker start, clock steps and messages. Offline audio render, context creation, base and output latencies and clock timestamps | Compare scheduling across subsystems | [timing.js](../arena/public/fp/timing.js) |
| `sample/cost` | Per-part wall time, busy time, step count, longest step and failure flag | Account for probe overhead and missing results | [timing.js](../arena/public/fp/timing.js) |

</details>

## Event records

The named events below go to `events.jsonl` unless marked **extra**, which means `extra/events_ext.jsonl`. The recorder also sends a parallel stream under consent version 4. Timestamps are milliseconds from the session start on the client clock.

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `page`<br>`pagehide` | **Extra** · Navigation and protocol, visibility, focus, discarded flag, activation and time origin at load. Page exit marker | Reconstruct page boundaries | [recorder.js](../arena/public/recorder.js) |
| `page_load`<br>`page`<br>`task_id`<br>`seq`<br>`page_seq` | Load ID, path and task. Export sorts both named files together by time with tie breaks, retaining the page sequence | Separate reloads and pair events in order | [export.mjs](../arena/src/server/export.mjs)<br>[recorder.js](../arena/public/recorder.js) |
| `type`<br>`trusted`<br>`target`<br>`lag_ms`<br>`since_reveal_ms` | Event name, browser trust flag for DOM events, element ID or path, listener delay and time since a containing element appeared | Check dispatch and reaction time. Page markers set trust to true themselves | [recorder.js](../arena/public/recorder.js) |
| `caller` | Stack class on untrusted events and some focus or input events. Playwright, Puppeteer, Pyppeteer, Selenium, extension, page, anonymous or none | Distinguish likely origins of an event | [recorder.js](../arena/public/recorder.js) |
| `reveal`<br>`step`<br>`section`<br>`result` | **Extra** · Shown target, task step, index, attempt, count, slider release value, drop status, paragraph ID, visible ratio, intersection and answer status | Link actions to prompts and grading | [tasks/](../arena/public/tasks/)<br>[recorder.js](../arena/public/recorder.js) |

<details>
<summary>Browser-specific event tables in extra/stream.jsonl</summary>

[raw.js](../arena/public/raw.js) discovers event names from window and node handlers and `performance.eventCounts`. The exact set depends on the browser. For a particular visit use the `events` snapshot to see what was listened to and the stream to see what fired. A listener can be present without a row.

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `type`<br>`on`<br>`interface`<br>`batch`<br>`n`<br>`cols` | Type, listener target, browser interface, batch number, row count and encoded columns per page load | Decode a table with the matching interface | [raw.js](../arena/public/raw.js)<br>[columns.js](../arena/public/fp/columns.js) |
| `#`<br>`t`<br>`lag`<br>`trusted`<br>`latches`<br>`own_message` | Sequence, time, delay, trust, Caps Lock, Num Lock, Scroll Lock, AltGraph bits and arena message flag | Align records and explain modifier state | [raw.js](../arena/public/raw.js) |
| `*.length`<br>`*@`<br>`*.given` | Getter fields include numbers, booleans, allowed words, node paths, lengths, presence and one nested level. Some derived fields come from the named recorder | Keep interface detail across browser versions | [raw.js](../arena/public/raw.js)<br>[ingest.mjs](../arena/src/server/ingest.mjs) |
| `DOMContentLoaded`<br>`focusin`<br>`focusout`<br>`compositionstart`<br>`compositionupdate`<br>`compositionend`<br>`textInput` | Explicit listeners supplement discovered events. Mouse and pointer enter and leave are captured on document | Catch events without a handler property and boundary crossings | [raw.js](../arena/public/raw.js)<br>[exclusions.js](../arena/public/fp/exclusions.js) |
| `screen`<br>`visualViewport`<br>`navigator.connection`<br>`getBattery()`<br>`matchMedia` | Additional event targets found through getters, battery, dark theme and pixel ratio listeners | See changing device conditions | [raw.js](../arena/public/raw.js) |
| `*/coalesced`<br>`*/predicted`<br>`*/touch`<br>`of` | Merged samples, predicted points and changed touches linked by parent event number | Keep predictions separate from measured input | [raw.js](../arena/public/raw.js) |

</details>

## Pointer

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `mousemove`<br>`mousedown`<br>`mouseup` | Client and screen coordinates, movement, button and button mask, detail, modifiers, pointer type and touch origin | Reconstruct paths and holds | [recorder.js](../arena/public/recorder.js) |
| `click`<br>`dblclick`<br>`contextmenu` | Same mouse fields on clicks and context actions | Pair actions with presses and targets | [recorder.js](../arena/public/recorder.js) |
| `pointerdown`<br>`pointerup`<br>`pointercancel` | Mouse fields plus type, pressure, width, height, tilt and primary status. Cancel is **extra** | Compare contact geometry across input devices | [recorder.js](../arena/public/recorder.js) |
| `pointermove`<br>`pointerrawupdate`<br>`coalesced`<br>`points` | Pointer moves supply merged count and up to 64 matched x, y and relative time triples per named mouse or touch move. Raw updates only on `/start` | Recover short movements between dispatched events | [recorder.js](../arena/public/recorder.js)<br>[raw.js](../arena/public/raw.js) |
| `dragstart` | **Extra** · Client position at drag start | Locate the start of a drag | [recorder.js](../arena/public/recorder.js) |

## Keys

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `keydown`<br>`keyup` | Paired press ID, class, repeat, IME, location, modifier bits and whether code and key are present | Measure holds, overlap and intervals | [recorder.js](../arena/public/recorder.js) |
| `beforeinput`<br>`input` | Input type, composition state, inserted length and resulting field length where available | See how text entered the field | [recorder.js](../arena/public/recorder.js) |
| `compositionstart`<br>`compositionend`<br>`paste` | Composition boundaries, final inserted length and length of pasted plain text | Explain input without one press per character | [recorder.js](../arena/public/recorder.js) |
| `change`<br>`copy`<br>`cut`<br>`selectionchange` | **Extra** · Control kind and value length on change, copy and cut occurrences, selection change count and current selection length every five seconds if changed | Identify edits and selection activity | [recorder.js](../arena/public/recorder.js) |

The eight classes are `letter`, `digit`, `space`, `backspace` (also Delete), `enter`, `modifier`, `nav` and `other`. Modifier bits are Shift 1, Control 2, Alt 4 and Meta 8.

## Touch

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `touchstart`<br>`touchmove`<br>`touchend`<br>`touchcancel` | Each changed touch with ID, type, current count, client and screen position, pressure, radii, rotation, cancelability and merged move points. Cancel is **extra** | Separate taps, swipes and multi-touch gestures | [recorder.js](../arena/public/recorder.js) |
| `motion`<br>`devicemotion` | **Extra** · Each second with samples, count, means and deviations of acceleration magnitude including gravity and rotation magnitude. Device events can also enter the stream | Compare phone movement with touches | [recorder.js](../arena/public/recorder.js)<br>[raw.js](../arena/public/raw.js) |

## Scroll

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `wheel` | Client position, horizontal and vertical deltas, units, legacy vertical delta and modifiers | Compare wheel steps and cadence | [recorder.js](../arena/public/recorder.js) |
| `scroll`<br>`scrollend` | Page or element scroll offsets on both axes. End is **extra** | Compare requested movement with actual displacement | [recorder.js](../arena/public/recorder.js)<br>[raw.js](../arena/public/raw.js) |

## Focus

| Signal | Where it is read | Why a site might look | Source |
|---|---|---|---|
| `focus`<br>`blur`<br>`visibilitychange`<br>`resize` | Document focus, related target on blur, visibility state and inner width and height on resize | Interpret pauses, window switches and layout changes | [recorder.js](../arena/public/recorder.js) |
| `frames` | **Extra** · Five-second frame gap count, median, 95th percentile and maximum with visibility, focus and user activation | Spot background throttling or a stalled page | [recorder.js](../arena/public/recorder.js) |

The recorder pauses `frames` and `motion` summaries after two minutes without other recorded activity.

## Exclusions

[exclusions.js](../arena/public/fp/exclusions.js) is the one list of what the site leaves out and why. The page obeys it when it reads and the server when it writes. The [completeness test](../arena/test/e2e/completeness.test.mjs) compares the list with what the installed browser offers and fails on anything that is neither recorded nor named there.

| Reason | What stays out |
|---|---|
| Typed or copied | Typed text, selections, the clipboard and page text that can hold them. The record keeps the length and the class of a key. |
| Address or key | Full addresses, cookie contents, session keys and links that could identify somebody. The number of cookies is kept. |
| Needs a question | Location, camera, microphone, notifications, payment, Bluetooth, USB and similar devices. The site never asks. |
| Changes the page | Listeners for `unload` and `beforeunload`, because listening alone changes how the page behaves. |
| Nothing to learn | Values fixed by a specification, and objects that only describe what this page has made itself. |
| Out of scope | Calls that belong to interest-based advertising. |
