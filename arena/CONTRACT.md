[Chinese edition](CONTRACT.zh-CN.md)

# Export contract v1

Join the three core JSONL files by `session_id`. They describe sessions, fingerprint readings and named events. Files under `extra/` hold task results, request metadata, raw event columns and content-addressed browser readings. New fields are additive. Record any rename or removal in the changelog. Release 0.5.0 uses contract v1 and consent version 4. See the [operator guide](README.md) for export and validation commands.

## sessions.jsonl

Each line describes one session.

```json
{"session_id":"s_…","run_id":"r_…","participant_id":"p_…","started_at":"ISO-8601","lang":"en","consent_lang":"en","consent_version":"4",
 "actor":{"type":"human|agent","tool":"plain-chrome|waymark|opendive|plain-chrome-cdp|other","tool_version":"…","config":{"persona":true,"humanize_pointer":true,"humanize_keys":true}},
 "device_class":"desktop|phone|tablet","network_note":"…"}
```

The server looks up `actor` from the invitation token. The operator registers who will use the site when issuing the link. The client cannot supply its own identity.

`lang` is the visit language, `en` or `zh`. The combination of `consent_lang` and `consent_version` identifies the text the participant accepted. If the participant reopens the same invitation in another language during an unfinished visit, `lang_changed` is true. Compare visits within each language and handle switches separately. Read missing language fields in legacy exports as `zh`.

## fingerprints.jsonl

Each line describes one observation.

```json
{"session_id":"s_…","source":"http|tls|js","category":"navigator|screen|webgl|webgpu|canvas|audio|fonts|timezone|permissions|media|webrtc|storage|automation|headers|tls|other",
 "name":"navigator.hardwareConcurrency","value":16,"context":"main|iframe|worker|serviceworker","t_ms":1234.5}
```

Keep separate readings for the main page, frames and workers so the analyzer can check for inconsistencies.

## events.jsonl

Each line describes one action.

```json
{"session_id":"s_…","task_id":"t_…","page":"/tasks/form","seq":17,"t_ms":5321.7,"type":"mousemove|mousedown|mouseup|click|dblclick|contextmenu|keydown|keyup|beforeinput|input|compositionstart|compositionend|paste|wheel|scroll|touchstart|touchmove|touchend|pointerdown|pointerup|focus|blur|visibilitychange|resize",
 "trusted":true,"data":{"x":0,"y":0,"movementX":0,"movementY":0,"pointerType":"mouse|touch|pen","pressure":0,"key_class":"letter|digit|space|backspace|enter|modifier|nav|other","target":"#id","inputType":"insertText","deltaY":0,"coalesced":3}}
```

Record only key categories and timing. **Never record actual characters.** Include the number of samples from `getCoalescedEvents()` on `mousemove`. Browser times use the visitor’s clock relative to consent. HTTP and TLS times use the server clock, so allow for clock differences when comparing sources.

## Collection and analysis boundaries

- Collect only from **invited participants and our own agents**. Require a valid invitation token, show the collection notice and obtain consent before recording. A participant can withdraw and delete their data at any time.
- Supply fictional data on the page for every form. Never ask for a real password, phone number or email address. Use `noindex` and keep third-party analytics and ad scripts off the site.
- By default, retain only an IP prefix (/24 for IPv4 or /48 for IPv6) and ASN. Store data on this machine. Operators can set the retention period in days.

## Fields added in 0.3

Existing readers can continue using the original fields.

### Session fields

| Field | Meaning |
|---|---|
| `entry` | `direct` or `proxied`. A proxied session lacks client JA3/JA4, HTTP/2 frames, SYN and QUIC. This is expected. Releases through 0.2.1 lack this field. |
| `entry_changed` | True only if the session switched entries. Its `http` and `tls` rows also identify the entry. |
| `automation_traces` | Page-reported traces such as `webdriver`, `devtools_client`, `automation_globals` and `headless`. Use these only to keep the human baseline clean. **Never use them as features.** |
| `shared_link` | True only for shared invitations. Each person still gets an individual `participant_id`. |
| `cookies` | Whether the browser kept cookies. This field was already present in 0.2.1. |

### Fingerprint fields

- `connection` is now a random identifier everywhere. Behind nginx, 0.2.1 wrote a sequence number followed by `@` and the full IP address, violating the truncation rule. See the changelog.
- Rows with `source:"http"` also include `connection` so requests can be joined to their TLS and TCP connection.
- TLS and `http2.*` rows include `request` for the first request on the connection. The first connection has `context` set to `main`. Later connections use the initiator’s context. Requests made inside workers and frames now use `worker`, `serviceworker` or `iframe` where they previously used `main`.
- The last word in `request` can identify a site-initiated request, as in `GET empty/cors xhr`. Possible suffixes include xhr, beacon, image, font, video, module, prefetch, stream and socket.
- New names include `tcp.*` (source `tls`, category `other`), `quic.*`, `http2.request_priority` and `tls.extensions_sorted`. See the [feature catalogue](design.md) for the rest.

### Events and progress

`data.caller` appears only on script-triggered events in `events.jsonl`. Values include `playwright`, `puppeteer`, `pyppeteer`, `selenium`, `extension`, `page`, `anonymous` and `none`.

`extra/progress.json` gives the count for each group and the shortfall from 20.

## Files added in 0.4

The three core JSONL files remain compatible. Save raw readings first and compute features offline. This lets an analyst try new features without collecting another round.

### extra/surface.jsonl and extra/parts/

One line in `surface.jsonl` describes everything read in one environment. It maps each part to its content hash.

```json
{"session_id":"s_…","context":"main","realm":"page","phase":"start","t_ms":2310.4,"parts":{"shape/G-N":"<32 hex digits>","values/window":"…"}}
```

Each distinct part has one gzip-compressed JSON file at `extra/parts/<hash>.gz`. The `realm` values follow 0.3. The usual `phase` is `start`. The additional `by-new-frame` phase checks page functions again with a fresh iframe’s `Function.prototype.toString`.

| Part | Contents |
|---|---|
| `shape/*` | Key order, flags, getters, setters, function arity and constants for objects reachable from the global object. In `{"path":{"p":"prototype path","k":["7f2 getContext"],"odd":{}}}` the first number sums writable (1), enumerable (2) and configurable (4). Letters indicate getter (`g`), setter (`s`), function (`f`), constructor (`c`), object (`o`) or constant (`=`). Only functions whose source differs from the usual native form appear in `odd`. |
| `values/*` | Getter results as `{"path":value}`. Volatile readings such as window position, network and timing go in `values/moment` alongside the window and document parts. |
| `made/*` | Initial values of objects a script can construct. Paths include arguments, as in `new MutationObserver(function)`. Failed constructions retain the error text. `made/elements` lists initial values that differ from an unknown element. |
| `calls/*` | Results of calls that require no user prompt. `calls/gpu` covers graphics. `calls/moment` holds volatile results. |
| `calls/measured` | Tables with fixed inputs for `Math(values)`, `Date(values)` (time zone history), `Intl(values)`, `document.fonts(widths)`, `document.body(widths)` and `getComputedStyle(names)`. Each table includes its inputs. |
| `drift` | Both readings when the second differs from the first. |
| `events` | Page only. Lists which objects had listeners for which events. Without that list, absence is hard to interpret. |

Values that JSON cannot represent directly use tagged lists, including `["undefined"]`, `["number","NaN"]`, `["throws","NotAllowedError","…"]`, `["text",length]`, `["list",count]`, `["same","path"]` (the same object as at that path) and `["element","BODY","id"]`.

### extra/stream.jsonl

The stream covers browser events and their interface fields, subject to the exclusions below. Each line stores a short batch of one event type in columns. Ellipses below stand for omitted samples.

```text
{"session_id":"s_…","task_id":"t_…","page":"/tasks/form","page_load":"fc123d8e","batch":3,"type":"pointermove","interface":"PointerEvent","on":"window","n":14,
 "cols":{"#":{"d":[14,7,7]},"t":{"d":[276778,546],"x":10},"screenX":{"d":[…],"x":10000},"clientX":{"s":"screenX","o":-18},"=":[[true,"trusted isPrimary"],[0,"pressure tiltX"]]}}
```

- The header of `public/fp/columns.js` explains the five column encodings. See `analyzer/range_analyzer/raw.py` for a Python reader.
- `#` is the page-local sequence number. Use it to restore order across event types. `t` shares its origin with `t_ms`. `lag` measures delivery delay in milliseconds.
- `performance/*` contains the browser’s event timing, paint, layout shift and long frame measurements. `script/longanimationframe` lists scripts that ran in long frames. `source_kind` distinguishes this site, extensions and other sources.
- `type/coalesced`, `type/predicted` and `type/touch` are associated samples or contacts. Their `of` points to the parent event’s `#`.
- `scroll` and `scrollend` add `scrollLeft` and `scrollTop` for the resulting position in the page or an inner scroll area. The original events lack these fields.
- A trailing `@` denotes an element, keeping only its identifier and position. A trailing `.length` keeps only length. The `latches` bits are Caps Lock (1), Num Lock (2), Scroll Lock (4) and AltGraph (8).
- `change/member` records functions replaced after page load. Fields include `member`, `part` (`get`, `set` or `value`), `was` and `is` (`native`, `nameless`, `script`, `data` or `none`), `says` and `original_says` (current and original getter results, lengths only for text), `as_at_first` (restored), `focus_in_field` and `why`. `change/viewport` compares two readings at each viewport change. See [design](design.md).
- `sample/*` records timing and machine measurements. `took` is in milliseconds, `work` identifies the operation and `round` numbers the repetition. The design describes each table. `sample/cost` measures the overhead.
- **Never record which key was pressed or the contents of input.** The page skips these fields and the server rejects their column names. Key categories and pairing use the same `key_class` and `press_id` as `events.jsonl`.
- Only the task list records `pointerrawupdate`. In Chrome 159 a listener changed how `pointermove` samples were combined, from 47 events to 26 for the same motion. Task pages retain the samples in `pointermove/coalesced`.

### extra/requests.jsonl and raw connection bytes

Requests appear in arrival order, one per line.

```json
{"session_id":"s_…","t_ms":812,"connection":"9f3a1c20","n":7,"stream":13,"since_accept_ms":402.118,"since_last_ms":0.214,"version":"2","request":"GET script/no-cors","context":"main","path":"/s/fp/env.js","body_bytes":0,"order":"5b0c…","names":[":method",":authority","…"]}
```

`order` identifies a header name sequence. Only its first appearance includes `names`. Timing reflects the arrival of the request frame.

The following `fingerprints.jsonl` values use `{"base64": …, "blanked": [[offset, length], …]}`. Each range in `blanked` contains zeros.

| Name | Contents | Zeroed fields |
|---|---|---|
| `tls.hello_raw`, `quic.hello_raw` | Entire ClientHello | None. These messages contain no peer IP address. |
| `http2.raw` | First frame through first request | Path, Cookie, Referer and unrecognized header values. HPACK representation is retained. |
| `tcp.syn_raw` | SYN packet | Both addresses, ports, checksum, sequence number and timestamp values |

`tcp.port_range` gives the operating system range containing the source port.

### Additional session field

When `consent_generate` is true, the participant separately agreed to training models that imitate human actions. **Human data without this permission must stay out of generative models.**

Sessions with consent versions below 4 never receive the additional files in this section. Their original collection terms continue to apply.

### Checking completeness

`public/fp/exclusions.js` lists everything omitted and why. Each run of `test/e2e/completeness.test.mjs` asks the installed Chrome what it offers and prints coverage. It fails on any unrecorded item without a documented exclusion, including new APIs after an upgrade.
