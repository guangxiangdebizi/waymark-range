[Chinese edition](04-published-methods.zh-CN.md)

# Which published features can the records reproduce?

This historical comparison used range version 0.4 with form, search, reading, and shopping tasks. Optional comparisons require separately authorized local code. See the [notice](../../NOTICE.md).

**Method.** During the same visit, the external code read the page directly. We then recomputed features from exported records alone and compared the numbers one by one. The tools were `arena/tools/published.mjs` and `python -m range_analyzer published`. See the [analyzer guide](../README.md) for usage. A local copy of FP-Agent supplied the external code, including FingerprintJS 4.6.2 and its bundled CreepJS version.

## Results

| Source | Size | Result |
|---|---|---|
| FP-Agent browser features | 418 | **All 418 matched.** We ran its feature code on both inputs. |
| FP-Agent behavioral features | 50 | **All 50 matched** on each of nine pages. |
| FingerprintJS 4.6.2 | 41 sources | 35 exact matches, five comparable range readings, and one partial match |
| CreepJS | 25 sections | See the table below. |
| BotD | Uncounted | **Unchecked.** The records contain all signals attributed to BotD in the catalogue. We did not verify each one against the original. |

For behavioral durations (holds, intervals, and scrolling), we allowed up to 3 ms difference because the external listener checked its clock after our listener ran. We treated scrolls shorter than 1 ms as having no duration. Otherwise one 0.1 ms clock tick could decide whether a value existed. All other features required exact matches.

**The comparison closed ten gaps.** The previous completeness check missed them because they required measurements with specific arguments.

- Our list lacked 47 of 52 fonts. Width measurements cannot reliably detect icon fonts, so we also checked whether they load.
- We added seven generic font widths, 24 `Math` results, and event types recognized by `createEvent`.
- We checked the time zone offset in the year 1113, several `Intl` strings, all style property names, and all WebGL constants. Previously we checked only WebGL limits.
- Raw `scroll` events lacked position because the event itself omits it. We now record positions even for small scrollable elements on the page.

## FP-Agent's 418 browser features

The 418 features use 29 FingerprintJS sources. The matching values below let us compute every feature.

| Feature | Count | Source |
|---|---|---|
| Fonts | 53 | Browser surface `document.fonts(widths)` |
| Language | 121 | `navigator.language` |
| Time zone | 144 | `timezone.name` |
| Platform, `osCpu`, vendor, vendor flags | 13 + 9 + 4 + 5 | `navigator.*`, `window.vendor_flavors` |
| Plugins | 10 | `navigator.plugins` |
| Color gamut, contrast, forced colors, HDR, inverted colors, monochrome, reduced motion | 4 + 6 | `media.queries`, `media.queries_more` |
| Screen dimensions, four edges, color depth | 2 + 4 + 1 | `screen.*` |
| Touch | 3 | `touch.support`, browser surface `document.createEvent(kinds)` |
| Math | 24 | Browser surface `Math(values)` |
| Generic font widths | 7 | Browser surface `document.body(widths)` |
| Audio, CPU cores, memory | 3 | `audio.fingerprint`, `navigator.*` |
| Cookies, three storage types, `openDatabase` | 5 | `storage.*`, browser surface |

## FP-Agent's 50 behavioral features

| Feature | Count | Source |
|---|---|---|
| Mouse movement count, presence, direction, turns, curvature | 14 | `mousemove`, `mousedown`, and `mouseup` events |
| Presence and ratio of presses to releases for five mouse buttons | 10 | `mousedown` and `mouseup` events |
| Scroll presence, distance, and duration | 10 | `scrollLeft` and `scrollTop` from `scroll` and `scrollend` |
| Key presence, interval, hold time, unmatched events, and corrections | 13 | `press_id` and `key_class` from `keydown` and `keyup`. **The actual key is unnecessary.** |
| Paste, `input`, and `change` | 3 | Event stream |

## FingerprintJS 4.6.2 and its 41 sources

- **Exact matches (35)** include fonts, fontPreferences, audio, screenFrame, osCpu, languages, colorDepth, deviceMemory, screenResolution, hardwareConcurrency, timezone, sessionStorage, localStorage, indexedDB, openDatabase, cpuClass, platform, plugins (names compared), touchSupport, vendor, vendorFlavors, cookiesEnabled, colorGamut, invertedColors, forcedColors, monochrome, contrast, reducedMotion, reducedTransparency, hdr, math, pdfViewerEnabled, architecture, dateTimeLocale, and webGlBasics.
- **Comparable range readings (5)** include canvas (different drawing), webGlExtensions (same readings under different names), applePay, privateClickMeasurement, and audioBaseLatency (we store readings and FingerprintJS uses its own codes).
- **Partial coverage (1)** applies to domBlockers. FingerprintJS checks about 200 selectors and 45 filter lists, only on mobile devices and Safari. The range checks nine class names.

## CreepJS

| Section | Result | Notes |
|---|---|---|
| navigator.appVersion, doNotTrack, globalPrivacyControl, maxTouchPoints, vendor, oscpu, mimeTypes, plugins, properties, bluetoothAvailability | Match | |
| navigator.userAgent, system, device, userAgentData, language, permissions, webgpu | Inputs available | We did not reconstruct every string CreepJS assembles from these values. |
| windowFeatures, htmlElementVersion | Match | Names and order matched. |
| css.computedStyle | Match | All style property names |
| screen, voices, intl | Match | |
| canvasWebgl parameters and extensions | Match | The GPU description uses the recorded graphics card name. |
| maths | Match | Only single-argument functions compared. We recorded `pow`, `hypot`, and `atan2` without comparing them. |
| timezone location, locationEpoch, offset | Match | |
| offlineAudioContext sampleSum and compressorGainReduction | Match | Individual samples and the spectrum sum were omitted. We use our own readings. |
| fonts.fontFaceLoadFonts | Match | Windows font set only |
| headless.headless | Match | Inputs available for likeHeadless, stealth, and platformEstimate. We did not reconstruct them. |
| features, cssMedia | Inputs available | Site security policy blocked the CreepJS stylesheet. Only matchMedia was comparable. |
| canvas2d, clientRects, svg, media, css.system, consoleErrors, capturedErrors, lies, trash | Comparable range readings | Drawings, measured shapes, formats tested, and triggered errors differ. |
| resistance | Partial | CreepJS uses a list to identify privacy browsers. The range lacks that list. |
| workerScope | **Unchecked** | The CreepJS worker did not start on this site. The range records equivalent values in three worker types. |

## Limits

- The comparison used one headless Chrome environment. It did not cover phones, Safari, Firefox, or visible browser windows.
- The review covered only the two versions bundled with FP-Agent. It did not check newer upstream releases.
