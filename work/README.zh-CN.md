[英文版](README.md)

# 工作靶场

需要冻结实验条件、交叉设备和时间因素、自适应补测或跨版本配对时，使用[跨期实验](CAMPAIGNS.zh-CN.md)。以下单项运行方式仍然可用，包括 `--only timeline,handoff`。

浏览器助手能否正确完成任务，只做一次，而且没有意外的副作用？这里用的都是通过本机回环地址访问的虚构网站。种子决定网站里的记录。判定程序核对答案、请求和网站实际接受的操作。驱动按固定步骤操作，不调用语言模型。另见[设计说明](DESIGN.zh-CN.md)和[浏览器测量](../README.zh-CN.md)。

## 选择语言

默认使用英语。启动进程前设置 `RANGE_LANG=zh` 可切换至中文，`RANGE_LANG=en` 可切回英语。其他值会使运行停止。网站、场景列表、任务说明、检查项和报告使用同一语言。不同语言请使用不同输出目录。

例如，订单表可以筛选“已退款”，按“金额”排序。创作者页面将播放量简写为“1.2万”等形式，计数器的 `title` 属性保留准确数值。切换语言不会改变种子决定的订单编号、金额、排名或故障。

三个 `metadata/table-*` 场景专门测试阅读不同语言表格的能力。表格整页使用场景指定的中文、德文或阿拉伯文，任务说明和报告仍使用所选语言。少量特殊字符用于测试输入和回读。上传和下载文件保留原文件名。英文说明用本地文件网址指定示例视频。

## 运行

使用 Node 22.13 或更高版本。在 `work/` 下运行以下命令。列出场景和测试判定程序都不需要浏览器。

```bash
npm test
RANGE_LANG=zh npm test
node run.mjs --list
RANGE_LANG=zh node run.mjs --list
```

使用 Playwright 对照组时，先安装竞技场锁定版本的依赖，将 `ARENA_CHROME` 指向 Chrome 可执行文件。不设置时默认使用已安装的 Chrome 通道。

```bash
(cd ../arena && npm ci)
export ARENA_CHROME="$(command -v google-chrome)"
export RANGE_LANG=zh
node run.mjs --arms playwright --only metadata/feed-pages --out ../out/work-demo-zh
```

使用 [Waymark 浏览器](https://github.com/guangxiangdebizi/waymark-browser)时，将 `RANGE_RELEASE` 指向包含 `dist/index.js` 及其依赖的构建目录。运行程序会启动独立实例，关闭外部 IP 检查和启动页。下面的命令用两个驱动完成同一任务，以便比较。

```bash
RANGE_LANG=zh node run.mjs --arms waymark,playwright --only metadata/feed-pages \
  --release "$RANGE_RELEASE" --seed 1 --reps 1 --parallel 1 --out ../out/work-pair-zh
```

- `--only` 接受用逗号分隔的场景编号或前缀，省略时运行全部。`--list` 列出每个场景支持的驱动。驱动会跳过尚未实现的场景。
- `--arms` 默认为 `waymark`。`waymark-fast` 要求快速输入，`playwright` 直接操作 Chrome。`WAYMARK_RELEASE` 可以为 `--release` 提供默认值。`--headed` 会显示对照组窗口，也会请求显示共享 Waymark 实例的窗口。
- 建议从 `--parallel 1` 开始。有些场景会增加实例、停止测试浏览器或调整进程时钟。请使用资源足够的机器。浏览器和网站保留各自的时钟。
- [故障类型](src/faults.mjs)包括延迟、错误状态码、断开连接、截断响应、写入后响应丢失、挂起和退出登录。例如，发布后丢失响应时，应先回读核实再决定是否重试。

## 阅读结果

每次运行向 `results.jsonl` 追加一行，`lang` 为 `en` 或 `zh`。没有此字段的旧记录按中文处理。运行程序拒绝在同一目录追加其他语言的结果，不修改已有记录。再次运行时会跳过已有的场景、驱动和种子组合，包括失败的组合。更换构建或重跑失败项时使用空目录。默认目录为仓库根目录下的 `out/work-latest`。

`report.md` 列出成功次数及成功率的 95% 置信区间、各场景的中位用时、可获取的调用次数和回复字符数，以及按种子列出的失败情况。样本越少，区间越宽。请在 JSONL 中核查各检查项，包括遗漏和重复记录。出现未标记 `known` 的失败时，命令以非零状态退出。报告可能含有路径和硬件信息，请妥善保管。

添加任务时，在 `sites/` 定义网站和数据，在 `scenarios/` 定义任务、操作步骤和判定程序。在[英语](i18n/en.json)和[中文](i18n/zh.json)词表里添加相同的键和占位符。两个驱动都应使用稳定的选择器或词表中的标签。在 `test/judges/` 为每个检查项添加错误答案示例。参见[贡献指南](../CONTRIBUTING.zh-CN.md)。
