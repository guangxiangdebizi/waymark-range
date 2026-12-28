# Verification study

[简体中文](README.zh-CN.md) · [Waymark Range](../README.md)

How does a person experience the same kind of task as a picture and as a list of words? This is a **fictional CAPTCHA usability exercise**. It does not authenticate anyone, control access, load third-party challenges or interact with the arena, the work runner or a browser agent.

## Run on your own computer

<img src="../docs/images/en/study.png" width="900" alt="The session setup screen with two rounds, no time limit and an unchecked consent box">

From the repository root, with Node.js 22.13 or later:

```sh
node study/server.mjs
```

Open [http://127.0.0.1:9740/](http://127.0.0.1:9740/) on that computer. The server binds only to IPv4 loopback. Set `STUDY_PORT=0` to choose an available port; use the URL printed by the server. Set `RANGE_LANG=zh` before starting for Chinese. No package install, profile, invitation or certificate is needed.

1. Pick a round count, presentation order, guidance policy and optional timer. Each round has two trials, one assigned to pictures and one to words. Keep the same first format in each round or alternate it. Two alternating rounds by default let each format go first once.
2. Read the notice and opt in. Find the repeated shape. **Use word list** reads as a list with a screen reader; it presents the same items in the same order. All controls work with standard buttons and form controls. Tab through them; use Enter or Space on buttons. Choosing a name ends that trial.
3. Switch format or toggle guidance during a trial. **Fixed** starts every trial without guidance. **Adaptive** is an experimental rule: after an incorrect, skipped or timed-out trial it adds item numbers and a reading tip on the next trial. After a correct response it returns to standard mode. Each change is reversible. A manual override applies only to this trial.
4. **Skip trial** ends one trial. **Stop study** ends the session; only an in-progress trial becomes cancelled. Rate effort if you wish. Start the next trial when ready. Review the history or download a summary at any point after consent.

Timing is off by default. A positive whole number of seconds applies to each trial separately. Switching format and changing guidance do not reset the deadline. Elapsed time includes interruptions while the browser's monotonic clock advances; it is not active attention. If a callback runs late, a response at or after the deadline counts as a timeout at the specified limit. Time spent rating effort is excluded.

## Privacy and withdrawal

The server serves four static assets and a page. It has no submission endpoint or access log. The exercise generates new items in the tab and compares choices there. It does not record or send prompts, answers, typing, individual gestures, identifiers or timestamps. No browser storage, cookies, analytics or remote dependencies are used.

**Withdraw & reset**, reload or leave the page to clear this tab's study state. No session resumes. A downloaded JSON file is outside the page's control. Keep it private and remove any copies separately. Avoid screenshots or screen recordings of a participant's trials.

## Read a local summary

`waymark-study/1` records the protocol, study state, denominators and ended trials. It is a snapshot, not a participant identifier. Two snapshots of the same session are not two participants.

- `planned = started + unstarted`; `started = ended + pending`. A pending trial has no final result. A closed page without a final snapshot is not a measured abandonment.
- `answered = correct + incorrect`. Ended trials also include `skipped`, `timeout` and `cancelled`. Report accuracy among answers separately from correct answers per start. An empty denominator is unknown. A complete session means the schedule ended, not that all answers were correct.
- Each `visit` is a **round in one tab**, not a later visit to the site. Compare `position` within rounds and retain order, language and timer. Trials are newly drawn; the schedule can be repeated, but individual prompts are not replayed.
- Compare `planned` with final `mode`, and `assignedGuidance` with final `guided`. The flags `switched` and `overridden` also mark mixed exposure when a person changes back. `reason` describes the automatic starting rule, not the participant's motivation.
- `elapsedMs` is duration, not preference. Optional `effort` is an unvalidated self-report, with `unspecified` for a missing rating. This tool has not established that either format or guidance policy improves accessibility. Repetition, self-selection, task difficulty and prior outcomes can all change observed results. A text list still requires reading and comparison.

## Compare sessions offline

Run `node study/analyze.mjs first.json second.json` with one final export per session. The command checks counts, trial order, adaptive decisions and timing. It groups by language, rounds, order, policy and timer. It excludes identical snapshots and rejects potentially overlapping nonempty histories. Independent but identical records are indistinguishable. Empty histories cannot establish distinct sessions.

`byRound` retains unreached sessions at each observed round. `rounds.byAssignment` pairs only the two trials in the same round of one snapshot; positive median duration differences mean slower picture assignments. Read `bothAnswered`, switches, order and effort alongside it. Guidance follows earlier outcomes, so a raw guided/unguided comparison is confounded. Bounds for pending responses are not confidence intervals. A snapshot is not a person; identity and withdrawals are unknown.

Run `node --test study/*.test.mjs` for synthetic protocol and analysis checks. With the [browser prerequisites](../work/README.md#run), `node study/browser.mjs` checks navigation and withdrawal without choosing answers. Neither test establishes screen-reader usability or WCAG conformance. [Research design](../docs/experiments.md).
