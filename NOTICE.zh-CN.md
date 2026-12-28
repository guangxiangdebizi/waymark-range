# 第三方来源与许可证

本仓库没有复制任何第三方源码。下表说明借了哪些思路或公式，以及能不能直接借代码。许可证是在 2026-12-24 从各仓库的默认分支读到的；这不是法律意见。

| 项目（读的提交） | 许可证 | 能否借代码 | 本项目怎么用 |
|---|---|---|---|
| CreepJS `10aa672` | MIT；名称另有商标政策 | 能，需保留版权声明；不能用 CreepJS 的名字给产品命名 | 借了“撒谎检测”的思路和部分检查项，`arena/public/fp/lies.js` 自己写，文件头注明 |
| BotD `0daaded` | MIT | 能 | 借了检查项清单，`arena/public/fp/automation.js` 自己写 |
| FingerprintJS `2edf95c` | MIT（当前版本） | 能 | 借了特征类别；音频参数和 canvas 文字是业内通行写法 |
| brotector `98b3309` | MIT | 能 | 借了 CDP 探针和“看调用栈认出工具”的思路；它靠替换页面函数，本站只在事件监听里看，不替换 |
| TrackMe（tls.peet.ws）`a748b75` | GPL-3.0 | 不能并入非 GPL 项目 | 只用来核对 HTTP/2 指纹的格式和查漏，解析器自己写；它的 peetprint 没有实现 |
| JA4（TLS 客户端部分）`97a6b51` | BSD-3-Clause | 能 | 按规范实现，用规范里的例子做测试 |
| JA4T、JA4H 等 JA4+ | FoxIO License 1.1，专利申请中，限制商业化 | 内部使用可以，对外卖要授权 | 没有实现。TCP 只存原始字段和 p0f 式签名，请求头顺序直接存原值；要 JA4T 时可由这些字段算出 |
| p0f v3 | LGPL-2.1（据其文档，未打开仓库） | 没有借 | 只按公开的签名格式说明自己写 `arena/src/server/syn.mjs` |
| QUIC（RFC 9000、9001、9369） | 公开标准 | — | `arena/src/server/quic.mjs` 按标准写，用 RFC 附录的密钥做测试 |
| JA3 | BSD-3-Clause（据 FoxIO 的许可证 FAQ，未打开 JA3 原仓库） | 能 | 按公开算法实现 |
| FP-Agent `a9bdba8` | 仓库里没有许可证文件 | 不能，默认保留所有权利 | 参考特征定义。可选对照工具只加载用户自行提供的本地副本。要用它的代码请先联系作者 |
| AgentShield-SP27 `fc688b3` | 仓库里没有许可证文件 | 不能 | 只参考“字段逐个出现、测反应时间”的做法 |
| BeCAPTCHA-Mouse `daaad5a` | 仓库只有说明；数据集要签协议 | 不能 | 只参考论文的特征 |
| ip2asn（iptoasn.com） | PDDL 1.0，公有领域 | 能 | 可选的离线数据，不随包分发 |
| playwright-core（测试及对照驱动） | Apache-2.0 | 作为开发依赖 | 在 arena 目录用 `npm ci` 安装 |

随机数算法 mulberry32 为公有领域，作者 Tommy Ettinger。
