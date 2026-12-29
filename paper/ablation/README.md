# E2 · Freeze the work before measuring cost

[Simplified Chinese](README.zh-CN.md) · [Experiment index](../README.md)

This bridge calls the **actual Waymark protocol v4** planner, curriculum mapper, registration validator and ledger verification code. It neither provisions websites nor calls an inference provider. It executes code from the given source tree: use a trusted checkout with its locked dependencies, including `tsx`. Tested with [Waymark 0.41.0](https://github.com/guangxiangdebizi/waymark-browser/tree/890a1875900a10b3f36922d86a10ec8fef45c71a/benchmarks/ablation) and Node 22.17. The CLI distribution alone is insufficient.

## 1. Materialize and independently check a plan

Use the unmodified [WebArena task manifest](https://github.com/web-arena-x/webarena/blob/dce04686a56253aefba7b18a4fa0937cf1dc987b/config_files/test.raw.json) as a local input. The other input is Waymark's pinned L1 curriculum, exported from [WorkArena](https://github.com/ServiceNow/WorkArena/tree/e885130962f61fb64ac305497996a46cfc7d18f0) and [BrowserGym](https://github.com/ServiceNow/BrowserGym/tree/2706238abbbb9793cd55193b3417aae207979128). Source digests are checked before expansion. Do not commit upstream task records. From Range:

```sh
wm=../waymark-browser
raw=../test.raw.json
node paper/ablation/cli.mjs plan --waymark "$wm" --manifest "$raw" --design paper/ablation/design.json --out out/e2
# Save the printed digest independently, then supply it as $digest.
node paper/ablation/cli.mjs verify --waymark "$wm" --manifest "$raw" --plan out/e2 --digest "$digest"
```

Use a fresh output directory. The study digest binds the source, protocol, design, arm orders, clusters, official seed map and supplemental schedules. Reverification expands the native schedules again. The default two-model, three-repetition design is a **planned workload**, not results. Change model IDs, repetition count and randomization seed in a new design. At least two models and three repetitions are required by this protocol.

| Ledger | Slots | Meaning |
|---|---:|---|
| WebArena primary | 29,232 | 812 tasks × 6 arms × 3 repetitions × 2 models |
| WebArena mechanism controls | 9,744 + 4,872 | Separate delta and conditional read, plus serial actions with identical assertions |
| WorkArena L1 primary | 11,880 | 33 task types × 10 official positions × 6 arms × 3 repetitions × 2 models |
| External controls | 6,852 + 4,872 | BrowserGym and separate retrieval control |
| Reuse | 5,940 | 540 source orders shared across policies, 5,400 subsequent orders; cumulative prefixes 1, 2, 5, 10 |
| Outside this total | 6,852 + up to 180 | Background windows and conditional validation of library candidates |

The base design has 63,648 slots. Adding the serial-assertion and retrieval controls gives **73,392**. Native `webarena/` and `workarena/` plans represent 55,728. The other 17,664 are reservations in `comparators.jsonl`, alongside the separately accounted background and conditional windows. They require independent executors. A slot is not a request. No training records or answers are exported. Seed positions are table indices, not official seed values. WebArena clusters by raw template text within sorted site combinations, not by numeric template ID.

## 2. Freeze analysis choices

```sh
node paper/ablation/reference.mjs "$wm" out/standard-reference.json
node paper/ablation/cli.mjs register --waymark "$wm" --manifest "$raw" --plan out/e2 --digest "$digest" --prices out/standard-reference.json --routes paper/ablation/routes.json --settings paper/ablation/settings.json --out out/e2-reg
```

This creates two candidate registrations and their canonical digests, **not proof of prior registration**. Record them outside the output directory before seeing outcomes. Each model contributes five paired primary contrasts to the correction family. The two single openings, the 2×2 interaction and the serial-assertion control stay separate. The reference uses 10,000 cluster draws and permutations. No equivalence margin is assumed.

The default models remain distinct. The supplied reference builder retains Waymark's historical DeepSeek schedule (2026-12-20, not a current quote). The default gateway route is a public protocol label, not an endpoint. Missing holiday coverage can leave peak rates unresolved. The [GPT-5.4 reference](https://developers.openai.com/api/docs/models/gpt-5.4) covers standard text only; regional surcharges and separately priced cache writes are not modeled. Waymark selects a context band per request; that does not establish a session-wide bill. Unresolved charges block estimates. A frozen reference is never an invoice. For another study supply your own reviewed same-currency price table and public route labels; never supply credentials.

## 3. Verify independent evidence

After actual execution, use the upstream `analysis/cli.ts` with `--registration` and `--registration-sha`, not the old `--spec`. Provide a separately recorded published ledger root. WebArena's native rechecker requires the same pinned file in the Waymark cache. One audit covers a complete single-benchmark plan, not a partial shard.

```sh
node paper/ablation/cli.mjs audit --waymark "$wm" --manifest "$raw" --plan out/e2 --digest "$digest" --registration out/e2-reg/webarena.json --registration-sha "$registration" --snapshot "$snapshot" --root "$root" --tables "$tables" --out out/e2-cost
```

Verification checks the plan, build, manifest, native verifier, full family, table reproduction and the allocation of charges. Failed and not-judgeable cells stay in the denominator. A zero success count has no finite cost per success. Only aggregate reference amounts are exported. `paidAmount` is null.

**Execution boundary:** in the tested source, the two live benchmark adapters are stubs. The L3 library establishes connectivity, not transfer to unseen values. The audit cannot validate a complete live result on that source; it is not a paper-readiness certificate. No scripted run, partial batch or local quote scenario can fill these cells. Use `node --test paper/ablation/*.test.mjs` for synthetic contract checks.
