# Waymark 靶场 0.5.0

从这里选择要做的事，了解怎样在自己的站点上观察浏览器、解读结果，或在虚构网站上验收一项工作。

[English](README.md) · [项目首页](../README.zh-CN.md) · [Waymark Browser](https://github.com/guangxiangdebizi/waymark-browser)

- [在一台电脑上试用](#在一台电脑上试用)
- [比较浏览器](#比较浏览器)
- [读报告](#读报告)
- [为受邀者部署](#为受邀者部署)
- [添加一项观测](#添加一项观测)
- [添加工作场景](#添加工作场景)
- [理解数据](#理解数据)
- [跨版本实验](../work/CAMPAIGNS.zh-CN.md)
- [对比验证体验](../study/README.zh-CN.md)
- [实验设计与文献](experiments.zh-CN.md)
- [复现实验与导出论文数据](../paper/README.zh-CN.md)

## 在一台电脑上试用

先按[本机启动步骤](../README.zh-CN.md#在一台电脑上启动)搭建站点，让脚本操作 Chrome 完成一次滑块任务，再校验导出文件。第一次试跑无需构建 Waymark。报告在 `out/r_smoke/report.md`。

- **想看页面**，先读[图解导览](tour.zh-CN.md)。参与页面默认英文，设置 `RANGE_LANG=zh` 后是中文。首次访问要通过私下收到的邀请链接才能进入任务。
- **想试一项工作**，按[工作靶场运行指南](../work/README.zh-CN.md#运行)跑 `metadata/feed-pages`。它会自己启动站点，检查每条作品是否都采到了、有没有重复。

## 比较浏览器

按[双组对照步骤](../README.zh-CN.md#与-waymark-跑一轮)使用 [pair.json](../arms/pair.json)。一组（arm）对应一套有名称的驱动方式和设置。两组在同一台电脑上做同一道题。对照组是脚本操作的 Chrome。要和真人比较，还要另行收集经本人同意的访问记录。

参考[循环参数](../arena/README.zh-CN.md#闭环设置)，每次只改一项设置。再看[一轮如何运行](architecture.zh-CN.md#一轮如何运行)。比较时留意任务清单、入口和浏览器版本是否相同。

## 读报告

| 手上的文件 | 先看哪里 |
|---|---|
| `out/r_pair/report.md` | 先在 `plays.json` 查失败的访问，在 `samples.json` 查各组样本量。再看[怎样判断差异](architecture.zh-CN.md#怎样判断差异)。 |
| 站点导出目录 | [比较一轮](../analyzer/README.zh-CN.md#比较一轮)会生成 `leaks.md` 和 `leaks.json`。有多组独立数据时，可[评估带标签的研究数据](../analyzer/README.zh-CN.md#评估带标签的实验)。 |
| 工作靶场结果 | 按场景、组名和种子在 `results.jsonl` 里找记录。对照[工作报告](../work/README.zh-CN.md#阅读结果)查看没通过的检查。 |

## 为受邀者部署

先看[站点部署](../arena/README.zh-CN.md#部署)和[邀请命令](../arena/README.zh-CN.md#邀请和数据)。选端口前，先了解[各入口能看到什么](signals.zh-CN.md#各入口能看到什么)。核对参与说明和[删除范围](architecture.zh-CN.md#存放位置与保留时间)，先用一份私有测试数据试验导出和撤回。

参与者的数据留在服务器上。私下发送邀请链接。只填写任务给出的虚构资料。使用共享邀请时，提醒每位参与者保存自己的撤回地址。

## 添加一项观测

1. 先查[观测清单](signals.zh-CN.md)和[采集端设计与目录](../arena/design.zh-CN.md)，核对[有意排除的内容](signals.zh-CN.md#有意排除的内容)。
2. 按[观测提案模板](../.github/ISSUE_TEMPLATE/new-signal.md)说明读什么、怎样对照、什么情况会误报。
3. 核对参与说明，按需更新[数据契约](../arena/CONTRACT.zh-CN.md)，再按[目录和测试说明](../arena/README.zh-CN.md#测试和特征目录)检查。

## 添加工作场景

先读[站点与判定函数的约定](../work/DESIGN.zh-CN.md#接口约定)。为[按种子生成的站点](../work/sites/feed.mjs)编写[场景和判定函数](../work/scenarios/metadata/feed.mjs)。给它一个[看似合理的错误答案](../work/test/judges/metadata.mjs)，验证它能找出问题。在[场景提案](../.github/ISSUE_TEMPLATE/new-work-scenario.md)中列出禁止发生的副作用。运行 `node work/run.mjs --list` 可查看已实现的任务和驱动。

## 理解数据

[架构](architecture.zh-CN.md)介绍模块与存储。[观测清单](signals.zh-CN.md)指出每个读数来自哪段代码。[导出契约](../arena/CONTRACT.zh-CN.md)说明字段格式。用 `session_id` 关联文件。[离线分析器](../analyzer/README.zh-CN.md#准备训练数据)在提供真人操作节奏供模仿训练时，需要核对单独授权。

<details>
<summary>调研、实验与已发表的方法</summary>

部分实验还在设计阶段。

- [调研](../analyzer/docs/01-research.zh-CN.md)介绍观测项和数据集。
- [对抗闭环设计](../analyzer/docs/02-experiment-design.zh-CN.md)区分浏览器修复和模型实验。
- [实验协议](../analyzer/docs/03-study-protocol.zh-CN.md)说明对照、独立分组和指标。
- [对照已发表的方法](../analyzer/docs/04-published-methods.zh-CN.md)说明[可选的比对流程](../analyzer/README.zh-CN.md#已发表的方法)覆盖哪些项目。

</details>

<details>
<summary>版本、贡献与许可</summary>

- [更新记录](../CHANGELOG.md) · [贡献与检查](../CONTRIBUTING.zh-CN.md) · [问题报告模板](../.github/ISSUE_TEMPLATE/bug.md)
- [MIT 许可](../LICENSE) · [第三方说明](../NOTICE.zh-CN.md) · [站点说明](../arena/NOTICE.zh-CN.md)

</details>

**下一页** · [图解导览 →](tour.zh-CN.md)
