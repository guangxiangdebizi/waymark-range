# E1 · 模型究竟收到了多少内容？

[English](README.md) · [Waymark 原始 E1 采集器](https://github.com/guangxiangdebizi/waymark-browser/tree/main/benchmarks/representation)

快照的文字字段、整个 MCP 返回、返回加后续读取是三个不同的量。这里先把两个版本的同一页面、同一轮加载配对，再让每个页面只占一份权重。单个字段少 75% 不等于整项任务节省了 75% 的成本。

## 采集与运行

1. 在两个干净、可信的 Waymark 代码目录中按原版 E1 要求准备依赖，各运行一次 `npm run bench:representation -- --out ../capture-A`，第二次换成新的 `../capture-B`。使用相同的六份本机虚构页面、浏览器、就绪条件、加载顺序、视口及分词器。原始目录保留不动。
2. 在 Range 根目录用 Node 22.13 以上版本执行。输出目录必须是新目录，父目录必须存在，且应放在两份输入之外。私有结果可放在 `out/`。

```sh
node paper/representation/compare.mjs --baseline ../capture-A --candidate ../capture-B --out out/e1-pair --recount ../waymark-browser
node --test paper/representation/*.test.mjs
```

工具读取 `manifest.json`、`run.json`、`counts.csv`、`diagnostics.csv`、`integrity.csv` 和 `truth.csv`。省略 `--recount` 时只用标准库比较导出的计数。**论文用表建议重算。** 重算参数只指向可信的 Waymark 目录，其中须有匹配的页面、读取声明和已安装的 `js-tiktoken`。程序使用该代码目录的库，不从采集目录加载代码。它检查本机词表文件摘要、实际返回的 HTML 摘要、快照载荷、读取分段、字符数、字节数、文本摘要与分词计数。每次工具回复先分别计数再相加。上游的真值标注没有重新生成。

默认要求所有显式配置相同。若有意比较不同设置，用 `--vary key1,key2` 列出 `configOverrides` 中变化的全部字段。其余配置漂移、分词器或页面不符、浏览器产品版本或加载顺序不同、同一格重复均会报错。依赖变动列在 `changed.dependencies` 中；有变动时只能描述整个版本组合的差异，不能归因于某行代码。平台、字体等环境因素仍需核对。

## 结果解释

- `coverage.csv`：各页每次加载两侧的覆盖情况。任何所选视图或分词器缺失、页面状态无效、读取记录缺失或截断，该页从两侧全部指标中排除。相比按可用列各算各的，分母更严格。退出码 2 表示不完整、1 表示输入错误、0 表示比较完整。分母为零时结果为空。
- `pages.csv`：每页在重复加载上的均值。`delta` 是候选版减基线版的 Token 数。`l0_text_field` 只统计快照文字字段，`l0_snapshot` 统计完整返回，`l0_plus_reads` 再加预先规定的读取。三者对照 `html_initial`。
- `comparisons.csv`：`*EqualPageReduction` 是逐页计算 `1 - 视图 / HTML` 后取平均；`*PooledReduction` 在各页取加载均值后计算 `1 - 视图之和 / HTML 之和`。`pooledCandidateVsBaseline` 对比前后版本的同种视图。正值为减少。`changePercentagePoints` 是等权降幅的百分点变化。变大、变小、持平按页面计。
- `summary.json`：输入文件摘要、覆盖与分母、聚合对比、每轮保留的事实和可操作目标数量。表中不写页面正文、模型回复、原始错误或采集目录路径。两个版本全量重算包括 2 × 6 × 3 × 4 × 2 = 288 个格子，只是本比较用到的四种视图，不等于重新验证上游全部列。

独立单位是静态页面，不是加载轮次，也不代表线上站点。保留了某个事实不代表模型理解了它。本地分词不能替代供应商用量、实际账单或每项成功任务的成本。采集文件和结果应留在本机。
