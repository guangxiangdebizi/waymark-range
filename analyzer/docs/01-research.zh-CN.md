[英文版](01-research.md)

# 调研：检测 AI agent、行为生成与真人数据集

核对日期：2026-12-23。**原文** 是来源自己写的内容；**推断** 是根据它得出的判断，来源没有这么说。

部分论文仅查阅了存档摘录，引用数字时请核对原表。

## 先说结论

1. **行为是目前最稳的信号，指纹很容易过拟合到机器。** FP-Agent 只用行为时 F1 为 0.9994；另一篇论文用它的数据按整台设备留出后，浏览器特征的 AUC 从 0.980 掉到 0.618。
2. **只改一层没用。** 只伪装浏览器，或只模拟鼠标键盘，都还会被认出来；两层一起改才通过了那篇论文里的全部检查。
3. **隐藏手段经常适得其反。** 多层指纹论文发现，stealth 模式往往让 agent 更容易被发现。
4. **近乎满分的结果要打折看。** 几篇论文的真人样本很小，划分方式也没有说清是否按人隔离。

## 一、两篇论文

### FP-Agent（[arXiv 2605.01247](https://arxiv.org/abs/2605.01247)，2026-05-02）

**原文**
- 7 个 agent（Atlas、ChatGPT Agent、Claude for Chrome、Comet、Manus、Browser Use、Skyvern），每个 1000 次；真人是 56 名本科生。任务是订机票、购物、论坛。
- 418 个指纹特征、50 个行为特征，用 XGBoost 多分类，80/20 划分。
- 含真人时的 F1：只用指纹 0.8223，只用行为 0.9994，合用 1.0000。
- 换到没见过的任务，只用行为的 F1 降到 0.63 至 0.80。
- 具体破绽：agent 点击前只有一个 mousemove，指针像瞬移；Browser Use 按键间隔约 5 毫秒、按住约 10 毫秒；Comet 和 Atlas 用脚本粘贴；ChatGPT Agent 在自称 Mac 时按 Ctrl+V。
- Browser Use 源码设定的间隔是 18 毫秒，页面实际收到的却是 5.31 毫秒，作者归因于渲染进程的事件缓冲。
- 代码在 [GitHub](https://github.com/ethanbwang/fp-agent)，数据在 [OSF](https://osf.io/j6b5p)。

**推断**
- 论文没说 80/20 是否按参与者划分。如果同一个人同时出现在两边，满分会偏乐观。
- 论文写 546 条真人记录，但 56 人 × 3 任务 × 3 次是 504，两者对不上。
- “设定 18、收到 5”说明：**生成器的好坏只能看页面收到的事件，不能看生成器的输出。**

### AgentShield（[arXiv 2610.41181](https://arxiv.org/abs/2610.41181)，2026-10-30，将发表于 IEEE S&P 2027）

**原文**
- 测了 14 个客户端。用一个 22 个字段、逐步显现的注册表单，记录字段出现到首次操作的反应时间、按键时长、鼠标移动数和点击数。
- 检测器是 12 个特征的逻辑回归，评估时轮流留出一个 agent。
- 在用户本机运行的 agent 能躲过网络和环境检查。
- 让 agent 自己“慢慢打字、多动鼠标、随机等待”后，所有 agent 得分都超过 0.80，其中 Nova 从 0.143 升到 0.944，反而更像机器。
- 真人基线是 6 名作者，论文自己说偏小。代码见 [GitHub](https://github.com/moizali01/AgentShield-SP27)。

**推断**
- 6 名熟悉实验的作者不能代表普通用户，也估不出低误报。
- 用提示词要求模型“装得像人”不是有效方案，动作生成要放在执行层。

## 二、2026 年其他检测 agent 的工作

| 来源 | 原文要点 | 对我们的意义（推断） |
|---|---|---|
| [多层指纹 2606.30119](https://arxiv.org/abs/2606.30119)（2026-06） | 6 个 agent、9 个受保护站点。三层合用准确率约 0.993，浏览器层单独 0.931，TLS 单独约 0.45。stealth 模式往往更易被发现 | 先删掉多余的伪装，再考虑加新的。真人基线只有两台 Linux 机器 |
| [MARK 2606.20910](https://arxiv.org/abs/2606.20910)（2026-06） | 6 个 agent、30 名真人。TLS、HTTP、时序、行为分别建模，合用准确率 0.971，代码在 [GitHub](https://github.com/SPIN-UMass/AI-agent-fingerprint) | 作者的交叉验证没有说明按机器隔离 |
| [UI 轨迹 2605.14786](https://arxiv.org/abs/2605.14786)（2026-05） | 14 个模型，仅凭页面操作与节奏识别是哪个模型，F1 最高 96%。加随机延迟能骗过旧检测器，但**用新数据重训后基本恢复** | 每轮都必须重训检测器再判断有没有进步 |
| [最小特征集 2607.26935](https://arxiv.org/abs/2607.26935)（2026） | 1025 个 Playwright 会话。鼠标事件率加瞬移点击比例两个特征，就能在各级伪装下保持 100% 召回。连重放真人轨迹也被识破，作者归因于 Playwright 的事件生成方式 | 轨迹再像，注入方式不对也没用。真人数据来自验证码游戏，与 agent 的任务不同 |
| [协同伪装 2611.31962](https://arxiv.org/abs/2611.31962)（2026-11） | 改造 Chromium 并配合学习型键鼠生成器。默认输入时，FP-Agent 给出的“像真人”平均概率只有 0% 至 22%；加上行为模型后，30 个会话全被判为真人。只见过规则式模拟器的检测器，对学习型生成器的 AUC 约 0.50。新训练的分类器仍能部分区分（键盘 0.68、鼠标 0.72） | 最接近我们的目标，也最能说明“骗过现成检测器”不等于“像人”。剩下的破绽在点击前停顿和动作间节奏 |
| [Turing Test on Screen 2604.09574](https://arxiv.org/abs/2604.09574)（2026-04） | 手机触摸 agent 的拟人化基准。原始 agent 识别率约 0.98 至 0.995。插入假动作会把行程规划的成功率从 0.75 拉到 0.15 | 停止条件里必须有任务成功率 |
| [ActReal 2608.30038](https://arxiv.org/abs/2608.30038)（2026-08） | 系统层触摸与传感器合成，事件级通过率 77.5%；加入传感器联合检测后更低 | 只靠触摸坐标不够，手机上还有传感器 |
| [Akamai 遥测研究](https://www.akamai.com/blog/security-research/2026/aug/identifying-agentic-automation-behavioral-telemetry)（2026-08-19） | agent 请求中 63.2% 没有任何鼠标事件，只有 1.0% 有足够的移动数据。自监督模型的 AUC 0.981，PR-AUC 0.661 | “没有数据”本身就是信号，不能当缺失值丢掉。样本极不平衡时要同时看低误报表现 |

**关于调试协议探针。** 原文：[Castle 的分析](https://castle.io/blog/why-a-classic-cdp-bot-detection-signal-suddenly-stopped-working-and-nobody-noticed)指出，利用 `Error.stack` 触发副作用来发现 CDP 的老办法，已因 V8 在 2025 年 5 月 7 日和 9 日的两次提交失效。推断：探针会随 Chrome 版本失效，没触发不等于没用 CDP，报告里必须写明浏览器版本。

**关于表明身份。** 原文：IETF 的 [Web Bot Auth 草案](https://datatracker.ietf.org/doc/draft-ietf-webbotauth-httpsig-protocol/)让自动化客户端给请求签名，目前是工作组草案，不是 RFC。推断：遇到支持它的网站，签名比模拟真人更稳妥。

## 三、行为的生成与检测

| 类别 | 来源与原文要点 | 推断 |
|---|---|---|
| 鼠标 | [BeCAPTCHA-Mouse](https://arxiv.org/abs/2005.00890)：函数法和 GAN 两类合成轨迹，用 Sigma-Lognormal 神经运动特征加随机森林，单条轨迹约 93% 准确率 | 速度曲线的分解特征比几何形状更有用 |
| 鼠标 | [DMTG](https://arxiv.org/abs/2410.18233)：用扩散模型加熵控制生成轨迹，相对其他生成器使检测准确率下降 4.75% 至 9.73%。商业验证码的详细结果没有公布 | 降幅不大。协同伪装论文称没找到它的公开实现 |
| 鼠标 | [TraceWeave](https://huggingface.co/Manfufu/TraceWeave)：第三方复现 DMTG。作者自测分类器仍有 80% 至 87% 的识别率，没写权重许可 | 训练数据 99% 以上是给图片配解说的轨迹，不是网页操作，不建议直接用 |
| 键盘 | [BeCAPTCHA-Type](https://arxiv.org/abs/2207.13394)：核密度与神经网络两类合成。检测器训练集 500 人时准确率接近 1.00，只有 20 人时明显变差 | 检测器的训练人数直接决定我们能不能相信“通过” |
| 键盘 | [2601.17280](https://arxiv.org/abs/2601.17280)：直方图采样、统计模仿和 LSTM 三种伪造，对只看时间的检测器几乎 100% 通过 | 单看按键时间不够，要连同事件顺序、并键、纠错一起看 |
| 触摸 | [BeCAPTCHA](https://arxiv.org/abs/2005.13655)：触摸检测器遇到没见过的生成方法时，准确率降到 50% 至 64%；加上加速度计后是 69% 至 86% | 必须留出没见过的生成器来评估 |

## 四、公开真人数据集与许可

“能否商用”是我读许可文字后的理解，不是法律意见。

| 数据集 | 内容 | 许可（原文） | 能否用于 Waymark（推断） |
|---|---|---|---|
| [Boğaziçi 鼠标](https://data.mendeley.com/datasets/w6cxr8yc7p/2) | 24 人，约 2550 小时日常使用 | CC BY 4.0 | 可以，需署名。人数少 |
| [电子考试鼠标](https://data.mendeley.com/datasets/3rfsbcmgfw) | 1755 人，约 3199 万事件 | CC BY 4.0 | 可以，需署名。场景是考试 |
| [GUIDÆTA](https://arxiv.org/abs/2511.20328) | 235 万鼠标事件，带界面上下文 | CC BY（论文声明，数据在 [OSF](https://osf.io/fhvbm/)） | 可以，需署名。OSF 页面没有核对 |
| [Localized Narratives](https://google.github.io/localized-narratives) | 84.9 万张图片的指针轨迹 | CC BY 4.0 | 许可可以，但动作是边说边指，不是点击 |
| [BrainRun 触摸](https://zenodo.org/records/2598135) | 2218 名用户，约 311 万次点按与滑动 | CC0 | 可以。来自手机游戏 |
| [CaptchaSolve30k](https://huggingface.co/datasets/Capycap-AI/CaptchaSolve30k) | 3 万个验证码小游戏会话 | 标 Apache-2.0，另附条款：禁止重新识别身份和生物识别，允许训练生成模型与自动化 agent，再分发须带同样限制 | 大体可以，但两套条款的关系没有说清，用前请法务看 |
| [Aalto 1.36 亿按键](https://userinterfaces.aalto.fi/136Mkeystrokes/) | 16.8 万人 | “研究与非商业用途免费，需署名” | **不能直接用于商业产品** |
| [SapiMouse](https://www.ms.sapientia.ro/~manyi/sapimouse/sapimouse.html) | 120 人 | 页面没有许可 | 先问作者 |
| [Balabit](https://github.com/balabit/Mouse-Dynamics-Challenge) | 10 个账号 | 页面没有许可，只要求引用 | 先问权利人 |
| [BeCAPTCHA-Mouse](https://github.com/BiDAlab/BeCAPTCHA-Mouse) | 约 9000 条合成轨迹 | 需签署协议并邮件申请 | 使用前核对协议 |
| [HuMIdb](https://github.com/BiDAlab/HuMIdb) | 600 多人，14 种传感器 | 需研究机构正式人员签署协议 | 需先确认资格 |
| [Buffalo 键鼠](https://www.buffalo.edu/cubs/research/datasets.html) | 键盘与鼠标 | 需邮件申请，页面没有许可 | 先申请 |
| [FP-Agent](https://osf.io/j6b5p)、[AgentShield](https://github.com/moizali01/AgentShield-SP27) | 真人与 agent 的完整采集 | 能看到的页面里没有许可 | 可看方法，未获许可前不要拿来训练 |

**推断：公开数据只适合预训练和检查特征代码，不能充当我们的真人对照组。** 设备、任务、采样方式都不同，检测器会学会区分“数据来源”，而不是“人和 agent”。最终判断必须用靶场里同一批任务的真人数据。
