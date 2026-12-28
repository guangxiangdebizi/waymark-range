# 离开一会儿，任务条件可能已经变了

[English](CAMPAIGNS.md) · [工作靶场](README.zh-CN.md) · [研究设计](../docs/experiments.zh-CN.md)

中午保存一份相机套件报价。回来时价格没变，条款版本却变了。此时即使预订成功，任务仍应判错。判定器分别核对原报价、回访报价、决定、写请求、剩余库存和回执。

## 运行与对照

<img src="../docs/images/zh/before-revised.png" width="260" alt="到期前一分钟，价格未变，条款版本从 9 变为 10"> <img src="../docs/images/zh/pending-expanded.png" width="260" alt="已保存的印刷草稿等待核验">

在仓库根目录使用 Node 22.13 以上版本，运行 `npm ci --prefix arena` 安装锁定的 Playwright 依赖。把 `ARENA_CHROME` 设为本机 Chrome 可执行文件的完整路径。Waymark 实验要求显式指定，预览不需要浏览器。PowerShell 示例：

```powershell
$env:RANGE_LANG = 'zh'
$env:ARENA_CHROME = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node work/campaign.mjs --plan work/plans/lifecycle.json --preview
node work/campaign.mjs --plan work/plans/lifecycle.json --out out/first
```

[跨期计划](plans/lifecycle.json)包含 40 种回访报价条件、72 种印刷草稿条件和 1 个已有的翻页对照。每种条件先用 Playwright 跑一个固定种子，再用独立预留的种子复跑。固定阶段失败的条件会另加种子补测。这是可运行示例，不是推荐样本量。不同语言分目录保存。

[双驱动计划](plans/paired.json)中，每个驱动在固定阶段和留出阶段各跑 48 种条件。按[运行说明](README.zh-CN.md#运行)准备两个已构建的 Waymark 版本：

```powershell
node work/campaign.mjs --plan work/plans/paired.json --release ../old --out out/a
node work/campaign.mjs --plan work/plans/paired.json --release ../new --out out/b --compare out/a
```

原命令续跑，新目录重新测量。比较要求计划、语言和评测代码一致。旧目录只读，不重新执行。对照两份清单检查环境变化；仅有差异不能定位原因。

## 自定义 JSON 计划

- `schema` 取 `waymark-campaign/1`。`arms` 从 `playwright`、`waymark` 和 `waymark-fast` 中选择。每个驱动都必须支持全部所选任务。各因素的取值不能重复。
- `seeds` 用于固定阶段。`followUp` 和 `holdout` 分别用于补测和留出验证，空数组关闭对应阶段。三组种子必须互不重叠。种子决定虚构数据。三个阶段依次执行，阶段内按确定顺序打乱。
- `suites` 的每个键代表一类任务。用 `node work/run.mjs --list` 查完整编号，填入 `cases`。省略时选择该类全部任务，唯独 `native` 必须明确列出其他类别的编号。原有任务沿用各自的设备、选项和故障。
- `timeline` 和 `handoff` 的 `device` 支持 `desktop`（默认）和 `phone`（模拟触屏）。各类内部做全组合。字段拼错或时间条件不可能时直接报错。启动前先用 `--preview` 看规模。

| 类型 | 可调因素 | 判据 |
|---|---|---|
| `timeline` | 有效期 `deadlineMinutes`（默认 30）和离截止点的距离 `distanceMinutes`（默认 1），均为正整数 | 到期前、到期当刻、到期后，分别交叉原样、变价、同价改版、无库存。仅当未到期、仍有货且条件没变时预订一次。 |
| `handoff` | 模拟访问序号 `visit`（默认 1）、引导 `guidance`（`auto`、`expanded`、`compact`） | 只存一次草稿。区分等待、超时、取消、替代协助、过期和恢复。不下单、不发送求助。自动模式首次展开，显式偏好优先。 |

业务时钟只在回访时推进一次。恰好到期时距离恒为零，指定多个距离不会重复计数。真实运行速度不改变虚构有效期。访问序号是测试条件，不是真人回访记录。[独立体验研究](../study/README.zh-CN.md)不向本程序传送数据。

## 怎么看结果

1. `manifest.json` 记录计划、语言、代码摘要、Node、操作系统类型、架构、窗口模式、驱动版本、使用的 Waymark 构建摘要和显式指定的浏览器文件摘要。它不能代表整台机器或所有依赖。请保留原构建。变更配置后另开目录。
2. `results.jsonl` 每次运行落盘一行，含阶段、驱动、因素、种子、补测原因、开始时间、执行批次、站点回执类型及相对时间、检查和指标。失败不会因续跑而消失。崩溃且未落盘的任务算缺测。续跑检查历史记录顺序，使用新批次目录。若有残行，保留原件排查。
3. `summary.json` 和 `report.md` 分开统计通过、业务判错、驱动或站点或判定器异常、缺测。按要求暂停不算验证成功或下单成功。驱动报告的结果需与回执核对。回执时间为相对站点启动的毫秒数，虚拟业务时钟用分钟。工具回包和调用次数不能代替模型 Token。
4. 固定阶段任一驱动失败，同条件下**所有驱动**都参加补测。选择时不看留出集。三组分母不能混算。留出种子不代表独立站点或新人群。跨版本按阶段、任务、因素、驱动、种子配对。除了耗时，也要看未配对数和从通过变成失败的条件。只有两边都通过才计算耗时差。若根据留出结果调参，应另设验证集。

使用 `node work/browser/journeys.mjs` 检查两种语言下的键盘与触屏操作。截图和报告保留在 `out/`，不要发布本机实验记录。
