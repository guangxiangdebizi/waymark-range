# Changelog

## Unreleased

- Add [paper experiments](paper/README.md): paired representation recounts, measured tool-reply traffic, full-size cost plans and evidence checks, interruption outcomes, long-run collection and offline field cohorts. Separate software checks, scheduled units and completed observations.
- Add [first-answer recognition](paper/recognition/README.md) (E5b): 900 pictures drawn here in three kinds, frozen components, one question each, and counts that keep refusals and unknown outcomes. Offline only.
- Add the [challenge range](challenges/README.md): 77 kinds of challenge drawn or composed from seeds, five levels, looks that change by epoch, and counterparts for the kinds of four published benchmarks (`run.mjs --coverage`). A gate records eight layers for each answer and five for each token. Plans may stay fixed, rise or adapt.
- Add frozen sets (`challenges/set.mjs`): questions and key apart, digests, one first answer for each question, intervals over kinds and differences on the same questions. Recorded answers can be taken to the form by different hands, and people can be given the same questions in a study with consent and withdrawal.
- Let agents act on the challenge pages themselves: from pictures of the page in the browser of the range (`--answers acts:...`), or with a browser of their own at addresses of a frozen set (`server.mjs --visits`). Both stand beside the answers on paper in one score.
- Add [generators against detectors](paper/generation/README.md) (E4) for pointer movements and typing, with people split by a digest, sealed people for named milestones and re-recording in a real browser. Detectors are asked after one, two, three and six movements, one by one and as one hand, and can judge what the challenge range recorded.
- Give the gate of the challenge range a layer that has learned: a small detector, taught on people and the usual scripts (`paper/generation/gate.py`), looks at every answer's movements. It finds the built-in hands, which the rules let through. It is always recorded and closes the gate only where `--needs` names it.
- A held button's bar is a film: the page was told the time before, and a model that sees only pictures could not know it.
- The test of merged pointer events in the arena compares relative differences: it failed at random on busy computers.

- Add 12 quote-revisit jobs and six draft-interruption jobs for Waymark and Playwright. Check the decision, state transition, requests and actual writes separately.
- Add [campaigns](work/CAMPAIGNS.md) with configurable factors, frozen baselines, failure-triggered follow-ups, held-out seeds and matched build comparisons.
- Add a separate [local usability study](study/README.md) with picture and word-list formats, adaptive guidance, optional timing, withdrawal and offline analysis. It shares no records with the arena.
- Add bilingual keyboard and touch checks. The arena recording contract and consent version are unchanged.

## 0.5.0

First public release. The arena, analyzer, comparison loop and work range now ship together.

- Compare scripted Chrome with a supplied Waymark build on one computer. Local mode is the default. SSH requires explicit configuration. The loop can use the local test key without installing it system-wide.
- Run seeded jobs against fictional sites. Judges use expected values, requests and receipts to check outcomes, including unintended writes. The work report lists results and failed checks by seed.
- Fixed an observer effect in Chrome 156. Asking the parent window for a new frame’s property descriptors could give the frame’s lazy `Temporal` objects the parent’s prototypes. The recorder now asks the frame itself. It also documents the unused advertising APIs in this build.
- English is the default for the site, its tasks, the made-up work sites and every report. `RANGE_LANG=zh` or `lang=zh` on an invitation gives the complete Chinese edition. The export records the language of a visit, and a comparison of visits in different languages says so.
- Added public setup and hosting guides, synthetic network fixtures and contribution instructions.
- The arena writes `arena_version` as release metadata. The JSONL contract remains v1. Consent stays at version 4 because it gates collection of the raw record. The analyzer training export keeps schema version 1. Existing sessions retain the version recorded when they began. The MCP clients still negotiate protocol `2025-06-18`.

## 0.4.0

- Added raw browser readings across pages, frames and workers, per-page checks for changed functions, timing samples and return-visit marks. Content-addressed blocks reduce duplication.
- Added compressed event columns, coalesced and predicted samples, request timing and order, ClientHello bytes, masked HTTP/2 frames and masked SYN data. Existing named signals remain available. See the [export contract](arena/CONTRACT.md).
- Limited `pointerrawupdate` to the task list because listening can change pointer delivery. Left out device connection listeners that interfere with the back-forward cache. The completeness test checks observed APIs against documented exclusions.
- Introduced consent version 4, a separate opt-in for training an imitation model and a participant download. Older sessions continue without raw collection. Withdrawal and retention also cover the new files and shared parts.
- Added single-change sensitivity checks, optional comparisons with published methods, and `range_analyzer learn` for static and sequence exports with group splits. The comparison work exposed gaps in font, math, timezone, style, WebGL and scroll readings.

## 0.3.0

- **Privacy correction for older installations.** Through 0.2.1, proxied TLS connection labels could contain a full IP. They now use random IDs. Run `node bin/arena.mjs redact` from the configured arena to clean old sessions and registered exports. Clean copied or moved data separately.
- Added direct and proxied entries sharing one store, entry selection and fallback, and a certificate renewal hook. Worker and frame requests are attributed to their own contexts.
- Added Linux SYN measurements and observation of QUIC Initial packets. Full HTTP/3 settings, QPACK and priorities remain outside coverage.
- Fixed a control measurement. Playwright's `--disable-field-trial-config` removed a ClientHello extension in Chromium 159 and changed JA4. The Chrome driver now leaves that flag out. Check other builds independently.
- Added shared invitations with personal withdrawal, automation-trace exclusions for the human baseline and a 20-group progress check. Added comparison arms for phone emulation, proxies, graphics, settings and people.
- Added connection timeouts, rate and storage limits and expanded the signal catalogue.
