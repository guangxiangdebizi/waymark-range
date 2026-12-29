# 长稳实验

[English](README.md) · [靶场首页](../../README.zh-CN.md)

要回答的问题：**两种写入负载下，30 路本地客户端能否连续工作 72 小时？** 按混合、全写、全写、混合（ABBA）依次测，每种负载独立启动两轮。固定分母为 **288 机器小时**，准备、每轮 5 分钟预热和失败后重跑的机时另算。每分钟观测和每小时中位数不能充当独立轮次。

## 不启动浏览器，直接核对记录

从靶场根目录使用 Node 22.13 以上版本。查看计划、读记录、核验和单测均无需安装额外依赖。

```powershell
node paper/reliability/cli.mjs plan
node paper/reliability/cli.mjs inspect --run ../one-Waymark-run
node paper/reliability/cli.mjs verify --out out/reliability
node --test paper/reliability/*.test.mjs
```

`inspect` 接受 Waymark 原有 `wm-longrun/1` 记录：`state.json`、`samples.jsonl` 和可选的 `gaps.jsonl`。[Waymark 890a187](https://github.com/guangxiangdebizi/waymark-browser/blob/890a187/benchmarks/concurrency/longrun.ts) 的原采样程序固定全写，默认每小时采样，可以将多次启动后的工作时长累加。旧记录缺少按轮变换的负载证据和单调时钟，只能做描述分析，不能计入正式分母。旧格式中，尝试和回读可能落在不同采样区间。

`verify` 读取每个实验位及其下独立的尝试目录，打印 JSON。返回码 0 表示观察时长齐全，2 表示缺测或证据被拒绝。命令或独立输入有误时返回 1。保留失败记录；若某轮中断，必须重新跑完整轮次，不把不同进程拼成连续 72 小时。

## 用本机源码构建采集

准备受信任、干净、已安装锁定依赖并构建出 `dist/` 的 Waymark **源码仓库**，只安装 CLI 不够。程序直接加载该仓库的 `Agent.turn`、`Measures`、`BenchSite`、账本预置、进程树采样和清单模块。靶场启动独立无窗口服务、本地数据目录和虚构页面，客户端各有 MCP 连接、具名工作区和目标页。这是固定本地负载，不代表 30 个真实模型、桌面窗口测试或线上站点。

将 `ARENA_CHROME` 设为已安装的 Chrome 可执行文件路径，输出目录放在 Waymark 源码外。实验机需要足够空间保留所有账本和浏览器数据，切勿公开这些记录。命令不调整电源模式，不添加定时任务，也不会自动重启停止的实验。

```powershell
node paper/reliability/cli.mjs collect --source ../waymark-browser --out out/reliability --slot mixed-1 --smoke
```

诊断模式用单路、三轮和 1 MiB 账本，输出至 `diagnostics/`，不计入正式机时。仅在安排好连续 **72 小时** 后去掉 `--smoke`，每次只跑一个实验位，依次为 `mixed-1`、`all-write-1`、`all-write-2`、`mixed-2`。全程固定版本、机器和电源条件。若采样进程异常退出，下次开始前先检查上一轮是否仍有浏览器在运行。

- 正式轮次预置至少 100 MiB，预热结束后复核实存字节，按单调时钟每分钟采样。混合组在 `(lane + turn) % 3 == 0` 时写入，编号从零起；全写组每轮写入。逐路启动数用于重算计划写入量。实际尝试、正确回读、目标页回执和错页写入分开统计。结束时尚在途的轮次未计入完成数。
- 每轮需 4,320 条有序的分钟记录。核对缺测、最大采样间隔、中断、实际时钟与经过时长、失败、吞吐、内存、句柄和进程数。`inFlight` 是客户端在途轮数，不是未经观测的应用内部队列。完整轮次内按小时取中位数，再求各小时两两斜率的中位数。缺测不当零。
- 时长齐全不代表没有故障。核验器检查源码和构建标识、浏览器、顺序、重复、时间、样本摘要和计数关系。摘要能发现意外改动，不能鉴别整套伪造记录；需保留原始日志和独立机器证据。提交号无法证明机器独占或电源策略。
- 此模块只验证长稳试验，不能代替开环和闭环短矩阵、故障恢复、真实模型核验或真人业务实验。
