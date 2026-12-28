[Chinese edition](01-research.zh-CN.md)

# Research on agent detection, behavior generation, and human datasets

The review covers browser signals, behavioral measurements, and dataset permissions as of December 23, 2026. The results belong to the individual studies. Waymark Range did not produce them. **Reported** identifies the source's own claims. **Interpretation** gives our conclusions.

For some papers, the review used only archived excerpts. Check the original tables before quoting any numbers.

## Main findings

1. **Behavior appears to be the most reliable signal.** Fingerprints can overfit to machines. FP-Agent achieved an F1 of 0.9994 using behavior alone. A separate study using its data found that holding out whole devices reduced browser feature AUC from 0.980 to 0.618.
2. **Both layers matter.** Changing the browser alone or simulating mouse and keyboard input alone left recognizable differences. Only changes to both layers passed all the checks in the study.
3. **Concealment can backfire.** The multilayer fingerprinting study found that stealth mode often made agents easier to detect.
4. **Treat near-perfect scores cautiously.** Several studies used very small human samples or left it unclear whether splits kept each person's data together.

## Two studies in detail

### FP-Agent ([arXiv 2605.01247](https://arxiv.org/abs/2605.01247), May 2, 2026)

**Reported**

- Seven agents (Atlas, ChatGPT Agent, Claude for Chrome, Comet, Manus, Browser Use, and Skyvern) ran 1,000 times each. The human group comprised 56 undergraduates. Tasks included booking flights, shopping, and using a forum.
- The authors used 418 fingerprint features and 50 behavioral features with multiclass XGBoost and an 80/20 split.
- With humans included, F1 was 0.8223 for fingerprints, 0.9994 for behavior, and 1.0000 for both.
- On unseen tasks, behavior alone yielded F1 scores of 0.63 to 0.80.
- Some agents produced only one mousemove before clicking, so the pointer appeared to jump. Browser Use had about 5 ms between keys and 10 ms of hold time. Comet and Atlas pasted via scripts. ChatGPT Agent used Ctrl+V while reporting a Mac.
- Browser Use specified an 18 ms interval in its source, but the page received events 5.31 ms apart. The authors attributed this to event buffering in the renderer.
- See the [code](https://github.com/ethanbwang/fp-agent) and [data](https://osf.io/j6b5p).

**Interpretation**

- The paper leaves participant isolation in the 80/20 split unclear. Putting the same person on both sides could inflate a perfect score.
- The paper lists 546 human records, while 56 people × 3 tasks × 3 repetitions gives 504. The figures disagree.
- The difference between 18 and 5 ms shows why **the events the page receives are the measure of a generator's performance**.

### AgentShield ([arXiv 2610.41181](https://arxiv.org/abs/2610.41181), October 30, 2026, scheduled for IEEE S&P 2027)

**Reported**

- The study tested 14 clients on a registration form that revealed 22 fields in stages. It recorded time from field appearance to first action, key hold time, mouse movements, and clicks.
- The detector used logistic regression on 12 features. Evaluation held out one agent at a time.
- Agents running on the user's computer could pass network and environment checks.
- When asked to type slowly, move the mouse more, and wait at random, every agent scored above 0.80. Nova went from 0.143 to 0.944. The agents looked more automated.
- The authors acknowledged the small human baseline of six authors. See the [code](https://github.com/moizali01/AgentShield-SP27).

**Interpretation**

- Six authors familiar with the experiment cannot represent ordinary users or support a low false positive estimate.
- Prompts asking a model to act human were ineffective. Action generation belongs in the execution layer.

## Other agent detection research from 2026

| Source | Reported | Interpretation for the range |
|---|---|---|
| [Multilayer fingerprinting 2606.30119](https://arxiv.org/abs/2606.30119) (June) | Six agents on nine protected sites. Accuracy was about 0.993 across three layers, 0.931 for browsers alone, and about 0.45 for TLS alone. Stealth mode often made detection easier. | Remove unnecessary overrides before adding more. The human baseline used just two Linux machines. |
| [MARK 2606.20910](https://arxiv.org/abs/2606.20910) (June) | Six agents and 30 people. Separate TLS, HTTP, timing, and behavior models reached 0.971 accuracy together. [Code](https://github.com/SPIN-UMass/AI-agent-fingerprint) | The authors did not specify whether cross-validation separated machines. |
| [UI traces 2605.14786](https://arxiv.org/abs/2605.14786) (May) | Actions and timing alone identified which of 14 models was in use with F1 up to 96%. Random delays fooled the old detector. **Retraining on new data restored most performance.** | Retrain the detector every round before judging progress. |
| [Minimal feature set 2607.26935](https://arxiv.org/abs/2607.26935) | Across 1,025 Playwright sessions, mouse event rate and the share of clicks without movement maintained 100% recall across concealment levels. The authors attributed detection of replayed human traces to how Playwright generates events. | Event delivery matters even for realistic paths. The human data came from CAPTCHA games with different tasks. |
| [Coordinated camouflage 2611.31962](https://arxiv.org/abs/2611.31962) (November) | The study combined modified Chromium with a learned keyboard and mouse generator. FP-Agent's mean probability of a human was 0% to 22% with default input. It classified all 30 sessions as human with the model. A detector trained only on rule-based simulators scored about 0.50 AUC against learned generators. Fresh classifiers still distinguished them in part (keyboard 0.68, mouse 0.72). | This comes closest to our goal and shows the limits of passing an existing detector. Pauses before clicks and timing between actions still stood out. |
| [Turing Test on Screen 2604.09574](https://arxiv.org/abs/2604.09574) (April) | A benchmark of humanlike touch behavior on phones. Detection rates for the original agents were about 0.98 to 0.995. Adding decoy actions cut itinerary planning success from 0.75 to 0.15. | Include task success in stopping criteria. |
| [ActReal 2608.30038](https://arxiv.org/abs/2608.30038) (August) | System-level touch and sensor synthesis passed 77.5% of event checks. Joint sensor checks reduced that rate. | Touch coordinates alone omit phone sensor information. |
| [Akamai telemetry study](https://www.akamai.com/blog/security-research/2026/aug/identifying-agentic-automation-behavioral-telemetry) (August 19) | Of agent requests, 63.2% had no mouse events and only 1.0% had enough movement data. A self-supervised model achieved 0.981 AUC and 0.661 PR-AUC. | Keep missingness as a signal. Check performance at low false positive rates when classes are very imbalanced. |

**Debugging protocol probes.** [Castle's analysis](https://castle.io/blog/why-a-classic-cdp-bot-detection-signal-suddenly-stopped-working-and-nobody-noticed) reports that V8 changes on May 7 and 9, 2025 broke the classic CDP check that relied on an `Error.stack` side effect. We infer that a probe can stop working across Chrome versions. A negative result cannot rule out CDP. Record the browser version in the report.

**Declaring automation.** The IETF [Web Bot Auth draft](https://datatracker.ietf.org/doc/draft-ietf-webbotauth-httpsig-protocol/) lets automated clients sign requests. At review time it was a working group draft and had yet to become an RFC. We consider signing the more reliable approach on sites that support it.

## Generating and detecting behavior

| Input | Source and reported findings | Interpretation |
|---|---|---|
| Mouse | [BeCAPTCHA-Mouse](https://arxiv.org/abs/2005.00890) generated paths with functions and GANs. A random forest with Sigma-Lognormal neuromotor features reached about 93% accuracy per path. | Decomposing the speed curve seems more useful than geometry alone. |
| Mouse | [DMTG](https://arxiv.org/abs/2410.18233) combined diffusion and entropy control. Detection accuracy fell by 4.75% to 9.73% relative to other generators. Detailed commercial CAPTCHA results were unavailable. | The reduction was modest. The coordinated camouflage authors reported finding no public implementation. |
| Mouse | [TraceWeave](https://huggingface.co/Manfufu/TraceWeave) is a third-party DMTG reproduction. The author's classifier still detected 80% to 87%. No license was specified for weights. | More than 99% of training paths came from image narration. Avoid direct use for web interactions. |
| Keyboard | [BeCAPTCHA-Type](https://arxiv.org/abs/2207.13394) used kernel density and neural synthesis. Detector accuracy approached 1.00 with 500 training participants and dropped substantially with only 20. | The number of training participants determines how much confidence to place in a pass. |
| Keyboard | [2601.17280](https://arxiv.org/abs/2601.17280) found that histogram sampling, statistical imitation, and LSTM generation passed nearly 100% of timing-only checks. | Include event order, overlapping keys, and corrections alongside timing. |
| Touch | [BeCAPTCHA](https://arxiv.org/abs/2005.13655) found 50% to 64% touch detection accuracy on unfamiliar generation methods, or 69% to 86% with accelerometer data. | Hold out unfamiliar generators for evaluation. |

## Public human datasets and licenses

The commercial use column gives the reviewer's reading of the terms. Consult legal counsel for advice.

| Dataset | Contents | Terms reported by the source | Interpretation for Waymark |
|---|---|---|---|
| [Boğaziçi mouse](https://data.mendeley.com/datasets/w6cxr8yc7p/2) | 24 people, about 2,550 hours of daily use | CC BY 4.0 | Usable with attribution. Few participants. |
| [Online exam mouse](https://data.mendeley.com/datasets/3rfsbcmgfw) | 1,755 people, about 31.99 million events | CC BY 4.0 | Usable with attribution. Exam setting. |
| [GUIDÆTA](https://arxiv.org/abs/2511.20328) | 2.35 million mouse events with UI context | CC BY according to the paper. [Data on OSF](https://osf.io/fhvbm/) | Usable with attribution. The review did not check OSF. |
| [Localized Narratives](https://google.github.io/localized-narratives) | Pointer paths for 849,000 images | CC BY 4.0 | Terms appear compatible. People point while speaking instead of clicking. |
| [BrainRun touch](https://zenodo.org/records/2598135) | 2,218 users, about 3.11 million taps and swipes | CC0 | Usable. Mobile game data. |
| [CaptchaSolve30k](https://huggingface.co/datasets/Capycap-AI/CaptchaSolve30k) | 30,000 CAPTCHA game sessions | Marked Apache-2.0. Additional terms prohibit reidentification and biometric recognition, allow training generative models and automated agents, and require the same restrictions on redistribution. | Likely usable. Ask counsel how the two sets of terms interact before use. |
| [Aalto 136 million keystrokes](https://userinterfaces.aalto.fi/136Mkeystrokes/) | 168,000 people | Free for research and noncommercial use with attribution | **No direct commercial product use.** |
| [SapiMouse](https://www.ms.sapientia.ro/~manyi/sapimouse/sapimouse.html) | 120 people | No license on page | Ask the authors. |
| [Balabit](https://github.com/balabit/Mouse-Dynamics-Challenge) | 10 accounts | Citation requested, no license shown | Ask the rights holder. |
| [BeCAPTCHA-Mouse](https://github.com/BiDAlab/BeCAPTCHA-Mouse) | About 9,000 synthetic paths | Signed agreement and email request | Review the agreement before use. |
| [HuMIdb](https://github.com/BiDAlab/HuMIdb) | Over 600 people, 14 sensor types | Agreement signed by research institution staff | Confirm eligibility first. |
| [Buffalo keyboard and mouse](https://www.buffalo.edu/cubs/research/datasets.html) | Keyboard and mouse events | Email request, no license on page | Apply first. |
| [FP-Agent](https://osf.io/j6b5p) and [AgentShield](https://github.com/moizali01/AgentShield-SP27) | Full human and agent recordings | No license on the pages reviewed | Study the methods. Obtain permission before training. |

**Interpretation.** Use public data only for pretraining and testing feature code. Differences in devices, tasks, and sampling can teach a detector to recognize data sources. Final comparisons need a human control group doing the same tasks on the range.
