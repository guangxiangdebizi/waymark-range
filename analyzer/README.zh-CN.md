[英文版](README.md)

# 离线分析器

使用 Python 3.11。按照[本机操作指南](../README.zh-CN.md)激活环境，进入 `analyzer/` 目录。[靶场](../arena/README.zh-CN.md)导出 `sessions.jsonl`、`fingerprints.jsonl`、`events.jsonl`，补充数据在 `extra/` 中。运行 `python -m pip install -r requirements.txt` 安装依赖，用 `python -m pytest -q tests` 运行测试。测试使用合成数据。

报告默认使用英语。设 `RANGE_LANG=zh` 使用中文，设 `RANGE_LANG=en` 使用英语，其他值会让命令停止。在仓库根目录运行 `python loop.py --lang zh --run r_demo --arms arms/pair.json --report-only`，可用已有的导出数据生成中文报告。开始新一轮时，`--lang` 也决定靶场及访问链接的语言。报告开头会列出访问时记录的语言，如果比较涉及多种语言，会给出警告。没有语言字段的旧导出文件仍可读取。

## 比较一轮

```bash
python -m range_analyzer round ../out/r_pair --control chrome
```

命令在导出目录中生成 `leaks.md` 和 `leaks.json`，可以用 `--out` 指定其他位置。如果只有一个 `plain-chrome-cdp` 组，可以省略对照组名称，否则请指定。整轮报告开头也用这个方法比较。

先看分组、对照和样本量警告。报告分开列出规则判出的差异、还没有规则的稳定差异和暂时不能下结论的观察。不同执行环境和请求类型分开比较。预期的设备变化、版本号和网络延迟等当时的条件都可能造成差异。没采到不代表一致。每组至少访问五次，可以用 `--min-visits` 提高门槛。整轮脚本还会单独检查是否有 20 个独立组。达到任何一个门槛都不能代替真人基线。

## 评估带标签的实验

使用多组独立的真人和 agent 数据，真人须已同意参与。一次脚本运行中的会话共用轮次编号，可能只算一个独立组。要合并多批数据，从靶场导出到新的私有目录，不加 `--run`。在本目录使用与服务器相同的环境，本机示例如下。

```bash
(cd ../arena && node bin/arena.mjs export --out ../out/study)
python -m range_analyzer --sessions ../out/study/sessions.jsonl \
  --fingerprints ../out/study/fingerprints.jsonl --events ../out/study/events.jsonl \
  --out ../out/analysis
```

阅读 `report.md` 和 `result.json`。加载器检查[数据契约](../arena/CONTRACT.zh-CN.md)，发现疑似输入文字就会停止。先看不合格的行、数据覆盖情况以及不能下结论的原因，再看模型得分。规则阈值来自经验。原始设备读数可能识别出某台机器，因此学习型检测器使用推导出的一致性和行为特征。注意检查误报、留出数据上的表现和特征稳定性。

- `--group-mode strict` 把有关联的轮次、参与者和电脑放在划分的同一侧。放宽分组条件可能使结果偏乐观。发布结论时请说明划分方式。
- `--folds`、`--seeds`、`--bootstrap` 和 `--fpr` 控制评估方式。可用参数见 `--help`。
- `--signal-map` 接受 JSON 格式的别名，例如 `{"js":{"webdriver":["wd_flag"]}}`。`--ja4-map` 指定 JA4 到浏览器内核的 JSON 对照表，相应的内核检查需要这份表。

## 准备训练数据

```bash
python -m range_analyzer learn ../out/study --out ../out/learn --sealed 0.2
```

`learn` 支持多个输入目录。它写出静态表、时间序列、标签、分组和留出集，不训练模型。开始训练后固定 `--salt` 和 `--split-by`。如果靶场版本不同，请查看警告。静态编码中，−1 表示不存在，−2 表示训练时没见过，−3 表示没有测量。模型可能从缺失的列认出采集器版本。

```python
from range_analyzer.learn import load
data = load("../out/learn")
codes, numbers = data.static()
pointer = data.sequences("pointer", length=256, for_generating=True)
```

模仿行为时务必指定 `for_generating=True`，过滤掉没有单独同意这种用途的参与者。按照本站同意书的约定，不得将参与者文件复制到主机以外。有人撤回同意后，删除派生文件，用清理后的导出数据重新生成。靶场无法替你清理训练目录、报告或模型。

## 已发表的方法

[覆盖情况](docs/04-published-methods.zh-CN.md)介绍如何用另行提供的代码做可选比较。请先阅读[许可说明](../NOTICE.zh-CN.md)。只运行可信且有权使用的代码。下列命令会执行 `FP_AGENT_DIR` 中的本机 JavaScript 和 Python 代码。请将变量设为获准使用的代码目录，并使用空的输出目录。

```bash
node ../arena/tools/published.mjs --code "$FP_AGENT_DIR" --out ../out/comparison
python -m range_analyzer published ../out/comparison/export \
  --theirs ../out/comparison/theirs.json --code "$FP_AGENT_DIR"
```

## 设计说明

[调研](docs/01-research.zh-CN.md)回顾已发表的观测项和数据集。[对抗闭环设计](docs/02-experiment-design.zh-CN.md)区分工程修复和拟议的建模工作。[实验协议](docs/03-study-protocol.zh-CN.md)涵盖对照组、独立性和评估指标。提议的实验与上面的命令分开说明。
