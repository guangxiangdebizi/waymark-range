# E2 · 先冻结任务，再测每次成功的成本

[English](README.md) · [论文实验入口](../README.zh-CN.md)

本模块调用 Waymark 协议 v4 自带的排程、课程映射、统计注册检查和账本核验代码。不部署站点、不调用推理服务。只指定可信、已按锁文件安装依赖（含 `tsx`）的 Waymark 源码目录，因为会执行其中的程序。已用 [Waymark 0.41.0](https://github.com/guangxiangdebizi/waymark-browser/tree/890a1875900a10b3f36922d86a10ec8fef45c71a/benchmarks/ablation) 和 Node 22.17 实测排程与注册，单装 CLI 不够。

## 1. 生成全量计划并独立复核

本地准备未经修改的 [WebArena 官方任务清单](https://github.com/web-arena-x/webarena/blob/dce04686a56253aefba7b18a4fa0937cf1dc987b/config_files/test.raw.json)。另一份输入是 Waymark 内置的 [WorkArena](https://github.com/ServiceNow/WorkArena/tree/e885130962f61fb64ac305497996a46cfc7d18f0) 与 [BrowserGym](https://github.com/ServiceNow/BrowserGym/tree/2706238abbbb9793cd55193b3417aae207979128) 固定版本导出的 L1 课程。两者都先校验摘要，不提交上游题目。以下 PowerShell 命令在靶场根目录执行。

```powershell
$wm = '..\waymark-browser'
$raw = '..\test.raw.json'
node paper/ablation/cli.mjs plan --waymark $wm --manifest $raw --design paper/ablation/design.json --out out/e2
# 在独立位置保存输出的 digest。复核时从该位置读回，赋给 $digest。
node paper/ablation/cli.mjs verify --waymark $wm --manifest $raw --plan out/e2 --digest $digest
```

输出目录不能已存在。摘要绑定源码、协议、实验设计、各组顺序、聚类、官方种子表和补充对照排程。复核会重新展开原生计划。要改变模型名、重复数或随机种子，另存设计文件。本协议下限是两个模型、三次重复。

| 项目 | 默认计划位 | 口径 |
|---|---:|---|
| WebArena 主比较 | 29,232 | 812 题 × 6 组 × 3 次 × 2 模型 |
| 机制拆分 | 9,744 + 4,872 | 单开差分、单开条件读取，以及相同断言下的串行动作对照 |
| WorkArena L1 主比较 | 11,880 | 33 类 × 10 个官方位置 × 6 组 × 3 次 × 2 模型 |
| 外部对照 | 6,852 + 4,872 | BrowserGym 和独立检索对照 |
| 复用曲线 | 5,940 | 三组共享 540 笔来源，后续 5,400 单，累计前缀取 1、2、5、10 |
| 总数以外 | 6,852 + 至多 180 | 背景观察窗口、候选库单独验证 |

基础设计 63,648 位，加串行断言与检索对照共 **73,392 位**。`webarena/` 与 `workarena/` 共 55,728 个原生计划位。另 17,664 位与单独计数的背景、候选验证写入 `comparators.jsonl`，需要独立执行器。计划位不等于请求或结果。WebArena 按原始模板文本聚类、按站点组合分层，不能用数字模板编号替代。WorkArena 种子位置不等于官方种子值。

## 2. 固定分析选择

```powershell
node paper/ablation/reference.mjs $wm out/standard-reference.json
node paper/ablation/cli.mjs register --waymark $wm --manifest $raw --plan out/e2 --digest $digest --prices out/standard-reference.json --routes paper/ablation/routes.json --settings paper/ablation/settings.json --out out/e2-reg
```

这会生成两份候选注册文件和规范化摘要。需在观察结果之前独立留存；本地生成文件不能证明预注册时间。主检验族含每个模型五个配对比较。单项开关、二乘二交互、相同断言比较另列。默认整簇抽样和置换各 10,000 次，未假设等效界限。

参考价工具保留 Waymark 的 DeepSeek 历史费率（2026-12-20），不是当前报价。网关字段仅为协议标签；假日日历缺失时，峰时段可能无法定价。[GPT-5.4 模型卡](https://developers.openai.com/api/docs/models/gpt-5.4)对应标准文本参考价，不含地域附加费和单独计费的缓存写入。程序按单次请求选择上下文档，不证明整场会话账单。费用无法确定时停止估计；更换研究设计时应提供复核过的同币种价格表和公开路由标签，不要输入凭据。

## 3. 核对独立证据

真正执行后，使用上游 `analysis/cli.ts` 的 `--registration` 和 `--registration-sha`，旧的 `--spec` 已不可用。另行保存已发布账本快照的根摘要。WebArena 原生复核器的本地缓存里也需有同一份官方文件。一次核对一个基准的完整计划，不接收分片冒充全量。

```powershell
node paper/ablation/cli.mjs audit --waymark $wm --manifest $raw --plan out/e2 --digest $digest --registration out/e2-reg/webarena.json --registration-sha $registration --snapshot $snapshot --root $root --tables $tables --out out/e2-cost
```

检查计划、版本、运行清单、原生核验器、主检验族、统计表重算和计费归属。未成功的花费保留在总额中，不可判任务不从任务分母删除；成功数为零时单位成功费无有限值。只导出汇总参考金额，实付字段为空。

**执行缺口**：已核对版本中的两个真实环境适配器仍是占位实现。L3 库只验证回放连通性，不能证明迁移到未见过的数据。当前不能用这个版本获得并核验完整的真实主实验结果；脚本、局部批次和本地报价任务均不能替代。用 `node --test paper/ablation/*.test.mjs` 检查模拟输入的契约。
