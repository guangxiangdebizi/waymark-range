# 架构

跟着一次访问看 Waymark 靶场 0.5.0 的各个模块怎样采集和比较数据，以及撤回后还有哪些文件需要处理。

[English](architecture.md) · [文档首页](README.zh-CN.md)

- [两种测试](#两种测试) · [一次访问](#一次访问)
- [一轮如何运行](#一轮如何运行) · [怎样判断差异](#怎样判断差异)
- [工作靶场](#工作靶场) · [模块索引](#模块索引)
- [存放位置与保留时间](#存放位置与保留时间) · [信任边界](#信任边界)
- [要改哪里](#要改哪里)

## 两种测试

**采集站点**观察浏览器在一次访问中的表现。**工作靶场**验收一项工作的结果。两边都能使用同一份 [Waymark Browser 构建](https://github.com/guangxiangdebizi/waymark-browser)，各自启动实例，分别出报告。

```mermaid
flowchart TD
    L["loop.py"] --> C["脚本操作的 Chrome"]
    L -->|MCP| W["Waymark Browser"]
    R["work/run.mjs"] -->|MCP| W
    R --> P["Playwright"]
    C --> S["采集站点"]
    W --> S
    W --> F["虚构网站"]
    P --> F
    S --> E["站点导出文件"]
    E --> A["离线分析器"]
    A --> B["浏览器报告"]
    F --> J["场景判定函数"]
    J --> T["工作报告"]
```

循环程序通过站点命令行工具申请邀请和导出数据，在本地调用分析器。工作靶场把预期记录和网站实际接受的操作交给判定函数。驱动程序通过 MCP 工具接口操作 Waymark。

## 一次访问

首次打开首页只能看到说明。邀请链接会打开参与说明。同意后才建立会话。第二个复选框用于**单独授权**，允许用操作节奏训练模仿真人动作的模型。

```mermaid
sequenceDiagram
    participant B as 浏览器
    participant S as 站点
    participant D as 存储
    B->>S: 打开私下收到的邀请
    S->>D: 检查令牌与剩余名额
    S-->>B: 显示参与说明和任务数
    B->>S: 同意并开始
    S->>D: 保存会话和授权
    S-->>B: 设置 Cookie 并打开任务列表
    B->>S: 发送页面、框架和线程的读数
    S->>D: 保存读数与网络信息
    loop 每个任务
        S-->>B: 显示按种子生成的题目
        B->>S: 分批发送事件并提交答案
        S->>D: 保存事件和判题结果
    end
    opt 查看和撤回
        B->>S: 打开我的数据
        S-->>B: 显示本次会话
        B->>S: 确认撤回
        S->>D: 按参与编号删除并清理导出
        S-->>B: 要求浏览器清除标记
    end
```

管理员在[创建邀请](../arena/src/server/invites.mjs)时就指定操作者、轮次和任务选项。使用共享邀请时，如果浏览器还保留该链接的会话，可以沿用之前的参与编号。请保存任务列表上的个人撤回地址。只凭共享链接无法确定要删除谁的数据。

<details>
<summary>同意后到第一道题之间发生了什么？</summary>

1. [服务器](../arena/src/server/app.mjs)核对令牌、有效期、名额、同意选项和磁盘空间。创建会话后检查浏览器能否回传 Cookie。不能时可以用带会话密钥的网址继续。
2. 两个入口都可用时，自动选择线路的邀请先走代理。选路页尝试直连，也可以留在代理入口。会话中的 `entry` 记录实际入口。比较前还要检查 `entry_changed` 和各行的 `entry`。
3. 在任务列表上，[浏览器](../arena/public/fp/run.js)先找上次的标记，再检查函数，向框架和工作线程取读数，并发出测试请求。服务器可以描述同意时已经建立的连接，观测记录归入新会话。
4. 浏览器发送具名读数和大块数据的索引，只上传服务器缺少的块。随后尝试写入标记并采样计时。即使某项测量迟迟没有返回，25 秒后也会放开开始按钮。之后的任务页会重复一小组自动化检查。
5. [出题程序](../arena/src/tasks/index.mjs)按种子、题型和重复序号生成题目。页面收到题面，答案留在服务器。提交成功就算做完，即使有项目答错。要看正确性，查 `extra/tasks.jsonl` 的 `ok` 和 `checks`。

</details>

## 一轮如何运行

一**组**（arm）对应一套有名称的驱动设置。一次**访问**对应一个会话。一**轮**用同一个轮次编号汇集各组。先启动站点，按[双组对照说明](../README.zh-CN.md#与-waymark-跑一轮)准备好环境，在仓库根目录运行下面的命令。

```bash
python loop.py --arms arms/pair.json --run r_pair --machine m_demo --tasks slider --reps 1
```

1. **展开各组设置。** [loop.py](../loop.py) 要求有脚本操作的 Chrome（`plain-chrome-cdp`）。[pair.json](../arms/pair.json) 把它和 Waymark 配成一对。派生组的 `from` 指向前面的一组，`change` 只能改一个键。
2. **启动驱动。** 每个要跑的 Waymark 组有自己的目录和本机回环端口。程序从 `/health` 读取版本。[Chrome 驱动](../arena/tools/drive-chrome.mjs)使用 Playwright。[Waymark 驱动](../arena/tools/drive-waymark.mjs)按固定步骤调用 MCP 工具。指定 `--people` 才会为 `person` 组等待本机的参与者。
3. **依次访问。** 每重复一遍，就为每个要跑的组各发一次新邀请。轮次编号是出题种子。循环程序的 `--reps` 重复访问，站点邀请的 `--reps` 在一次访问中重复任务。
4. **导出和比较。** 程序关闭本轮的 Waymark 实例，向 `plays.json` 追加驱动结果，再取回本轮导出。如果全部失败，就不生成新报告。部分失败时可能已经生成报告，但退出码仍为非零。
5. **读文件。** 先看 `out/r_pair/` 下的 `plays.json`、`samples.json` 和 `report.md`。`tells.json` 按组统计指纹检查命中次数。重复原命令会增加访问。保持分组文件和轮次编号不变，加 `--report-only` 就能只读本地导出，无需启动浏览器或重新取数。

<details>
<summary>对照组选谁，样本怎样计数？</summary>

报告开头的比较使用分组文件中**第一个由脚本操作的 Chrome**。后面的原始值表使用各组设置的对照，还会把派生组与原组比较。没有显式指定对照时，派生 Chrome 组优先与原组比，其次找设备、代理变量和入口相同的 Chrome，最后找其他 Chrome。读表时先核对组名。

| 查看位置 | 单位和门槛 |
|---|---|
| [站点进度](../arena/src/server/progress.mjs) | 每种操作者和设备以 20 份为目标。要求指纹采集完成，计划任务均已提交。自动化组按会话计，真人按参与编号去重，并排除带自动化痕迹的访问。 |
| [循环样本数](../loop.py) | 每组以 20 份为目标。统计导出的自动化会话和过滤痕迹后去重的真人编号。可能包括未做完的会话。还要看机器数。 |
| [单轮比较](../analyzer/range_analyzer/round.py) | 每项读数每侧至少要有五次可用访问。`--min-visits` 可以提高门槛。以 Chrome 为对照时，真人组单列。 |

一次访问能检验流程。一台电脑跑二十次，仍然只代表这一台电脑。带标签的研究要考虑[独立分组](../analyzer/docs/03-study-protocol.zh-CN.md)。换构建又想保持题目不变，可在不同数据目录里复用种子。使用循环程序时保留轮次编号，换新的 `ARENA_DATA` 和 `RANGE_OUT`，重启站点。

</details>

## 怎样判断差异

`report.md` 的开头和单独运行的[单轮比较命令](../analyzer/README.zh-CN.md#比较一轮)用同一套方法。后者写出 `leaks.md` 和 `leaks.json`。先看对照组、采集覆盖情况和样本提示。**没采到的项目只能算未知。**

| 报告层次 | 判断依据 |
|---|---|
| 第一层 · 规则判出 | 被测组触发已知检查，对照一次也没触发。两边有足够的可判定访问，命中比例的 95% Wilson 置信区间互不重叠。 |
| 第二层 · 稳定不同 | 值、列表成员、排列顺序或数值区间能稳定区分两组，现有规则还没覆盖这项发现。还要核对条件和方向。 |
| 第三层 · 尚无结论 | 次数少、只有一侧采到、对照也命中、时有时无、相差太小、痕迹来自对照或实验条件不同，都可能留下疑问。 |

**举例。** 假设脚本操作的 Chrome 每次都报告 `navigator.webdriver` 为真，被测组每次都为假。差异可重复，但痕迹出现在 Chrome 一侧。[方向判断](../analyzer/range_analyzer/polarity.py)将其归为 `control_tell`。仅凭与脚本控制的 Chrome 一致，也无法判断操作是否像真人。

<details>
<summary>沿着一个读数看 Python 代码</summary>

1. [schema.py](../analyzer/range_analyzer/schema.py) 读入三个核心文件。[arena.py](../analyzer/range_analyzer/arena.py) 拆开复合读数。[signals.py](../analyzer/range_analyzer/signals.py) 统一检查使用的别名。HTTP 和 JavaScript 的用户代理仍是两个来源。
2. [fingerprint.py](../analyzer/range_analyzer/fingerprint.py) 检查一致性。[behavior.py](../analyzer/range_analyzer/behavior.py) 计算点击持续时间等指标。[rules.py](../analyzer/range_analyzer/rules.py) 跳过缺失输入。单轮报告逐条统计规则。加权规则分数用于另行开展的带标签分析。
3. [contrast.py](../analyzer/range_analyzer/contrast.py) 按来源、名称、上下文和请求类型或执行环境分开比较。一次访问中同一个值反复出现也只算一次。一侧每次都见到、另一侧从未见到的值或列表成员可能入选。请求头顺序按两两相对位置比较。`context.failed` 本身就表示发生了一次失败。
4. 对会波动的数字，可以按每次访问的中位数比较。两组范围要分离，空隙至少等于较宽一组的极差。两组中位数的绝对值之差至少要达到较大值的 20%，或中位数符号不同。只有去掉离群值才分开的，仍留待确认。
5. [round.py](../analyzer/range_analyzer/round.py) 单列预期的设备变化、环境波动和纯版本号变化。引擎版本差异也可能解释 API 差异。它会提示轮次、设备类别、登记完整时的机器集合不同，或一组里混入多种配置。这些问题会影响稳定差异的归类。实际入口和题目还要自行核对。
6. 方向判断还覆盖 `automation.webdriver.value`、对照组更高的调试探针名称或堆栈读取次数，以及对照组更低的 `event.mousemove.buttons`。[wording.py](../analyzer/range_analyzer/wording.py) 按主题归并证据。后面的原始值表筛选较简单，表里的差异可能在开头仍属待确认。

</details>

## 工作靶场

[work/run.mjs](../work/run.mjs) 查找场景，选出有驱动实现的组合，按种子打乱场景、组和种子的执行顺序。每个站点使用本机回环地址，按种子生成记录。可选 `waymark`、`waymark-fast` 和 `playwright`。场景给出固定操作步骤。有些场景需要独立的 Waymark 实例、调整进程时钟或单独运行。

例如，[ops/publish-unsure](../work/scenarios/ops/studio.mjs) 模拟发布后回复丢失。即使驱动没收到回复，网站也可能已经接受发布。判定函数可以查回执，确认有没有重复发布。至少执行一项检查、全部通过且驱动没有报错，才算成功。站点自身出错也会导致检查失败。带 `known` 标记的失败仍会列在报告里，单凭它不会让命令以失败退出。

<details>
<summary>按要验收的结果查找工作场景</summary>

| 检查内容 | 已有场景 |
|---|---|
| 采集与搜索 | [作品列表](../work/scenarios/metadata/feed.mjs)、[作品详情](../work/scenarios/metadata/works.mjs)、[排名和广告](../work/scenarios/search/results.mjs) |
| 写入与分析 | [草稿、发布和回复](../work/scenarios/ops/studio.mjs)、[表格、图表和文件](../work/scenarios/analysis/books.mjs) |
| 重复执行 | [操作流程与恢复](../work/scenarios/sop/desk.mjs)、[定时任务](../work/scenarios/cron/daily.mjs) |
| 设备与负载 | [手机页面](../work/scenarios/phone/pages.mjs)、[并发操作](../work/scenarios/scale/crowd.mjs) |
| 故障与副作用 | [故障与恢复](../work/scenarios/stable/stock.mjs)、[误导性页面和操作](../work/scenarios/safe/trap.mjs) |

在仓库根目录运行 `node work/run.mjs --list` 查看当前的场景编号和支持的驱动方法。[设计文档](../work/DESIGN.zh-CN.md)还包含规划中的工作。

</details>

## 模块索引

第一列链接到目录，第二列列出主要文件。

| 目录 | 文件与职责 | 文档 | 测试 |
|---|---|---|---|
| [根目录](../)和 [arms](../arms/) | `loop.py` 展开配置、驱动访问、写出比较结果 | [循环](../arena/README.zh-CN.md#闭环设置) | [循环测试](../tests/test_loop.py) |
| [arena/bin](../arena/bin/) 和 [deploy](../arena/deploy/) | `arena.mjs` 启动站点、管理数据。`nginx-range.conf` 配置代理 | [部署](../arena/README.zh-CN.md#部署) | [入口](../arena/test/e2e/entries.test.mjs) |
| [arena/src/server](../arena/src/server/) | `app.mjs` 处理会话与路由。`net.mjs` 和 `proxied.mjs` 处理连接 | [入口](signals.zh-CN.md#各入口能看到什么) | [传输](../arena/test/unit/transport.test.mjs) · [代理](../arena/test/unit/proxied.test.mjs) |
| [服务端数据](../arena/src/server/) | `ingest.mjs` 检查输入。`store.mjs`、`parts.mjs` 和 `export.mjs` 管理文件 | [契约](../arena/CONTRACT.zh-CN.md) | [数据](../arena/test/unit/data.test.mjs) · [数据块](../arena/test/unit/parts.test.mjs) |
| [arena/public](../arena/public/) 和 [catalog](../arena/catalog/) | `fp/run.js`、`recorder.js` 和 `raw.js` 采集。`catalog.mjs` 描述具名记录 | [清单](signals.zh-CN.md) | [覆盖](../arena/test/e2e/completeness.test.mjs) · [同意](../arena/test/e2e/consent.test.mjs) |
| [出题端](../arena/src/tasks/)和[任务页](../arena/public/tasks/) | `index.mjs` 出题和判分。`common.js` 提交答案 | [设计](../arena/design.zh-CN.md) | [任务](../arena/test/unit/tasks.test.mjs) |
| [arena/tools](../arena/tools/) | `drive-chrome.mjs` 和 `drive-waymark.mjs` 操作站点 | [双组对照](../README.zh-CN.md#与-waymark-跑一轮) | [浏览器检查](../arena/test/e2e/) |
| [analyzer/range_analyzer](../analyzer/range_analyzer/) | `round.py` 和 `contrast.py` 比较访问。`analysis.py` 评估研究数据。`learn.py` 准备数据 | [分析器](../analyzer/README.zh-CN.md) | [单轮](../analyzer/tests/test_round.py) · [流程](../analyzer/tests/test_pipeline.py) · [训练数据](../analyzer/tests/test_learn.py) |
| [work/src](../work/src/) | `arms.mjs` 运行驱动。`server.mjs` 托管站点。`faults.mjs` 模拟故障 | [运行](../work/README.zh-CN.md) | [核心](../work/test/core.test.mjs) |
| [work/sites](../work/sites/) 和 [scenarios](../work/scenarios/) | 站点的 `feed.mjs` 生成示例网站，场景目录下的同名文件定义判定函数 | [约定](../work/DESIGN.zh-CN.md#接口约定) | [判定函数](../work/test/judges.test.mjs) |

## 存放位置与保留时间

**撤回会删除一个参与编号名下的全部会话。** [删除程序](../arena/src/server/store.mjs)会移除个人邀请和对应会话，清除不再使用的数据块，并从已登记、仍在原路径且可写的导出中移除相应行和多余的块。其他人仍能使用共享邀请。仅撤销邀请链接会保留已有会话。

除另有说明外，下表路径相对于 `ARENA_DATA`，默认为站点工作目录下的 `./data`。

| 位置 | 保存内容 | 保留时间 |
|---|---|---|
| `invites/` | 用令牌哈希命名的邀请信息 | 默认有效期 14 天，个人限一次，共享限 200 次。过期后不能用。撤销邀请或删除个人数据才会移除相应文件。 |
| `sessions/<id>/` | 含密钥哈希的 `session.json`、各类 JSONL、压缩事件流和 `parts/` | 撤回、管理员删除或按会话开始时间到期。默认 90 天，启动时及每六小时清理。`ARENA_RETENTION_DAYS=0` 关闭到期清理。 |
| `pool/` | 按内容哈希共享的压缩块，支持时用硬链接 | 没有会话再链接时清理。 |
| `exports.json` 和 `deletions.jsonl` | 导出路径，以及删除时间、原因和次数 | 没有自动过期机制。删除日志不含参与编号和会话编号。 |
| 浏览器 | 安全会话 Cookie、标签页中待重发的事件批次、[站点标记](signals.zh-CN.md#存储标记) | 会话 Cookie 一天。未发送批次可在同一标签页重试。标记 Cookie 和 HTTP 缓存按保留期设置，最长 365 天，关闭到期清理时也是 365 天。其他存储各有期限。 |
| 命令行导出目录 | 三个核心文件和 `extra/`，包括 `progress.json` | 登记的导出可随删除清理。进度汇总要重新导出才会刷新。 |
| `RANGE_OUT/<run>/` 和其他输出目录 | 本轮导出、驱动文件、日志、浏览器配置目录、报告、分析与训练产物 | 站点无法清除派生文件、移走的副本、备份和远端下载。需要另行删除。 |
| 工作靶场输出，默认 `out/work-latest/` | `results.jsonl`、`report.md`、`files/` 和运行状态 | 单独管理。再次运行会跳过已记录的组合，失败的也跳过。重跑请换空目录。 |

撤回响应让 Cookie 过期，要求浏览器清除站点数据，并运行 [marks.js](../arena/public/fp/marks.js)。只在服务器端删除后，浏览器再次打开首页或邀请页时，站点可以通过遗留的标记 Cookie 发现对应数据已删除。如果浏览器不再回来，或者缺少这个 Cookie，标记可能留下。关闭标签页不会撤回数据。

## 信任边界

- **访客与站点。** 邀请、会话和撤回地址都要保密。服务器指定操作者标签，检查会话并过滤提交。JavaScript 读数来自浏览器自身。另一来源的框架使用一次性密钥。[父页](../arena/public/fp/run.js)检查框架窗口和来源，[框架](../arena/public/fp/frame.js)检查父页来源。
- **代理与站点。** 只信任代理写入的 `X-Range-*`。后端监听回环地址，代理要覆盖这些字段。检查日志中是否有链接和地址。参见[部署示例](../arena/deploy/nginx-range.conf)。
- **主机与分析。** 遵守参与说明，真人数据和分析留在服务器上。只有纯自动化轮次才使用可选的 SSH 取回功能。经过过滤的数据仍可能识别设备。模仿训练时使用[授权过滤](../analyzer/README.zh-CN.md#准备训练数据)参数 `for_generating=True`。
- **驱动与网站。** 只用自己拥有的系统、虚构任务资料和独立浏览器配置。工作靶场使用本地网站。[已发表方法比对](../analyzer/README.zh-CN.md#已发表的方法)会执行另行提供的代码，先检查代码和许可。

## 要改哪里

| 要改的内容 | 从这里开始 | 一并检查 |
|---|---|---|
| 邀请或同意 | [邀请](../arena/src/server/invites.mjs)和[页面文案](../arena/src/server/pages.mjs) | [版本判断](../arena/src/server/config.mjs)和[撤回](../arena/src/server/app.mjs) |
| 新观测或排除项 | [探针](../arena/public/fp/)和[排除清单](../arena/public/fp/exclusions.js) | [接收](../arena/src/server/ingest.mjs)、[目录](../arena/catalog/catalog.mjs)和[契约](../arena/CONTRACT.zh-CN.md) |
| 任务或分组 | [出题](../arena/src/tasks/index.mjs)、[页面](../arena/public/tasks/)或[分组文件](../arms/) | [两种驱动](../arena/tools/)和[循环校验](../loop.py) |
| 规则或解释 | [检查](../analyzer/range_analyzer/fingerprint.py)、[规则](../analyzer/range_analyzer/rules.py)和[方向](../analyzer/range_analyzer/polarity.py) | [报告措辞](../analyzer/range_analyzer/wording.py)和[单轮样例](../analyzer/tests/round_sample.py) |
| 工作或故障模式 | [站点](../work/sites/)、[场景](../work/scenarios/)和[故障](../work/src/faults.mjs) | [判定函数要拒绝的样例](../work/test/judges/) |

**下一页** · [查阅观测清单 →](signals.zh-CN.md)
