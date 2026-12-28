# Third-party sources and licences

[中文](NOTICE.zh-CN.md)

This repository does not bundle third-party source code. The table records ideas and formats used here and the reuse terms noted when the upstream default branches were reviewed on 2026-12-24. It describes those revisions only and is not legal advice.

| Project and revision | Licence | Reuse of source | Use here |
|---|---|---|---|
| CreepJS `10aa672` | MIT, with a separate trademark policy | Keep the copyright notice. Do not name a product CreepJS. | The idea of checking for altered functions and some checks. Independent implementation credited in `arena/public/fp/lies.js`. |
| BotD `0daaded` | MIT | Permitted | Checklist for our own `arena/public/fp/automation.js`. |
| FingerprintJS `2edf95c` | MIT at this revision | Permitted | Feature categories. The audio parameters and canvas text follow common practice. |
| brotector `98b3309` | MIT | Permitted | Ideas for a CDP probe and recognising tools from stacks. The recorder looks inside event listeners without replacing page functions. |
| TrackMe (tls.peet.ws) `a748b75` | GPL-3.0 | Do not incorporate into a non-GPL project | Cross-check of HTTP/2 fingerprint format and coverage. Independent parser. No peetprint. |
| JA4 TLS client `97a6b51` | BSD-3-Clause | Permitted | Implemented from the specification and tested with its example. |
| JA4T, JA4H and other JA4+ methods | FoxIO License 1.1, patent pending, commercial restrictions | Internal use allowed. Selling requires permission. | Not implemented. TCP fields and a p0f-style signature are stored, as is header order. The fields could be used to compute JA4T. |
| p0f v3 | LGPL-2.1 according to its documentation. Repository not inspected. | No code used | `arena/src/server/syn.mjs` follows the public signature format. |
| QUIC (RFC 9000, 9001, 9369) | Public standards | — | `arena/src/server/quic.mjs` follows the standards. Tests use keys from the RFC appendices. |
| JA3 | BSD-3-Clause according to FoxIO’s licence FAQ. Original repository not inspected. | Permitted | Implemented from the published algorithm. |
| FP-Agent `a9bdba8` | No licence file found | All rights reserved by default. Ask the authors before using their code. | Feature definitions. Optional comparisons load a separate local copy supplied by the operator. |
| AgentShield-SP27 `fc688b3` | No licence file found | No permission to copy | Idea of revealing fields in sequence to measure reaction time. |
| BeCAPTCHA-Mouse `daaad5a` | Repository contains documentation only. Dataset requires an agreement. | No permission to copy | Features described in the paper only. |
| ip2asn (iptoasn.com) | PDDL 1.0, public domain | Permitted | Optional offline database, supplied separately. |
| playwright-core (tests and control drivers) | Apache-2.0 | Development dependency | Installed by `npm ci` in `arena/`. |

The mulberry32 random number algorithm by Tommy Ettinger is in the public domain.
