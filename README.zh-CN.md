# Waymark 靶场 0.5.0

[English](README.md) · [Waymark Browser](https://github.com/guangxiangdebizi/waymark-browser) · [变更记录](CHANGELOG.md) · [MIT](LICENSE)

<div align="center">

[![CI](https://github.com/guangxiangdebizi/waymark-range/actions/workflows/ci.yml/badge.svg)](https://github.com/guangxiangdebizi/waymark-range/actions/workflows/ci.yml)
[![MIT](https://img.shields.io/badge/license-MIT-2b7489)](LICENSE)

<img src="docs/images/zh/mydata.png" width="760" alt="访问者自己的数据页：网站读到 249 项，其中两项因为页面和后台线程说法不一致而标黄">

*一次访问读到的内容：249 项。标黄的两项，是页面和后台线程的回答对不上。*

[文档入口](docs/README.zh-CN.md) · [图解一次访问](docs/tour.zh-CN.md) · [架构](docs/architecture.zh-CN.md) · [记录哪些信号](docs/signals.zh-CN.md) · [安全政策](SECURITY.md)

</div>

**[论文实验入口](paper/README.zh-CN.md)**：比较完整工具回包、实测同一任务的不同读取方式、冻结全量基准计划、核对长期运行与真实业务证据。原始记录和参与者数据不入库。

**主干新增**：[验证题靶场](challenges/README.zh-CN.md)，KINDS 种题型全部由种子现场画出，各五级难度，外观随时间变化；从题目到回执逐层计分，真人、模型和不同的手可以在同一套冻结题上比较。[生成器与检测器对抗](paper/generation/README.zh-CN.md)，指针和打字模型只由重新训练的检测器评判，评判用的人双方都没见过。

[跨期实验](work/CAMPAIGNS.zh-CN.md)覆盖到期前、恰好到期和到期后的回访，支持同条件跨版本配对，失败补测和留出种子分开统计。[验证码体验研究](study/README.zh-CN.md)可对照图形与文字、固定与自适应引导。另见[方法与证据边界](docs/experiments.zh-CN.md)。

面向浏览器开发者、智能体作者和研究人员。在自己的站点上看网页能从浏览器和操作者那里得知什么。把自动化浏览器与同一台电脑上的普通 Chrome 比较。再用有标准答案的虚构站点，检查智能体能否把工作做完。

**只在自己的系统上使用，只邀请同意参与的人。** 请保密链接、记录和报告。页面、任务和报告默认是英文，设置 `RANGE_LANG=zh` 后全部换成中文。

## 各部分如何配合

`loop.py` 让 [Waymark](https://github.com/guangxiangdebizi/waymark-browser) 和脚本操作的 Chrome 在[采集站](arena/README.zh-CN.md)做同样的任务。站点在同意后保存观测结果。[分析端](analyzer/README.zh-CN.md)离线读取导出文件，报告差异。改一个设置或换一个版本再测。[工作靶场](work/README.zh-CN.md)独立测试同一个 Waymark 版本。它的站点记录实际发生的事，单凭工具返回成功无法通过任务。

## 为什么开源

网站能从浏览器里看到什么，我希望每个人都能在自己搭的网站上亲手验证。我把 Waymark Range 开源，想为全球的网络安全、AI 安全和数据安全出一份力。我希望各个国家、企业、其他组织和个人都能从一项用得上的测试开始，逐步完善自己的安全基础设施。我坚信开源是互利、合作、共赢的事：我分享的测试也许能帮你发现我漏掉的问题，你的也能帮到我。不管你在哪里、做哪一行，如果你也有同感，欢迎和我同频共振，一起进步。

| 谁在用 | 用 Waymark Range 可以做什么 |
| --- | --- |
| 让 AI 在浏览器里工作的企业 | 在[模拟网站](work/DESIGN.zh-CN.md)上检查：没得到发布许可，草稿是否仍是草稿。 |
| 网站运营或安全防守人员 | [对比直连和经代理的访问](arena/README.zh-CN.md)，查清哪些连接信息在代理后看不到。 |
| 隐私或数据保护团队 | [演练撤回同意](arena/README.zh-CN.md)，核对已登记且仍可写的导出文件里是否删掉了对应记录。 |
| 研究人员或教师 | 用[离线分析器](analyzer/README.zh-CN.md)区分两种情况：没有测到，还是测到的值与脚本控制的 Chrome 一致。 |
| 公共机构 | 在自管服务器上[设置会话数据保留天数](arena/README.zh-CN.md)。 |
| 在自己电脑上使用的个人 | [给自己发一条私人邀请链接](arena/README.zh-CN.md)，用测试数据试做滑块任务。 |

想补充测试，或发现了不涉及安全问题的错误，可以用一个简短的虚构例子[提 Issue](https://github.com/guangxiangdebizi/waymark-range/issues)。请勿公开邀请链接或会话文件。

## 在一台电脑上启动

在仓库根目录用 POSIX shell。需要 Node.js 22.13 或更高版本、带 venv 的 Python 3.11、OpenSSL 和本机 Chrome。以下命令使用无头模式。如果 Chrome 名称不同，直接把 `ARENA_CHROME` 设为可执行文件的绝对路径，替换 `command -v` 的结果。

```bash
export RANGE_LOCAL=1 ARENA_PORT=9730 ARENA_FRAME_PORT=9731 ARENA_STUN_PORT=0
export ARENA_CHROME="$(command -v google-chrome)" ARENA_TEST_CERT=1 ARENA_E2E_HEADED=0
python3.11 -m venv ../.range-venv
. ../.range-venv/bin/activate
python -m pip install -r analyzer/requirements.txt
(cd arena && npm ci && node bin/arena.mjs cert)
(cd arena && exec node bin/arena.mjs serve) &
site_pid=$!
```

等到输出 `arena 0.5.0`，在同一个 shell 里让 Chrome 访问一次，检查从邀请到报告的全过程。下次启动时证书还在就跳过 `cert`。

```bash
python loop.py --arms arms/chrome.json --run r_smoke --tasks slider --reps 1
(cd arena && node bin/arena.mjs validate --dir ../out/r_smoke)
```

主页是 `https://localhost:9730`。没有邀请时打开只能看到说明。第二个端口用于内嵌页面。脚本只让临时测试浏览器信任本地测试证书的公钥。保持这个 shell 和站点运行，继续下一轮。结束时执行 `kill "$site_pid"`。

## 站点保留什么

- 有效邀请和明确同意才能开始会话。操作者标签由发邀请的人设置。另有一个可选的勾，允许用参与者的操作节奏训练模仿动作的模型。只用任务提供的虚构资料。
- 记录浏览器和设备特征，页面、内嵌框架和 worker 的读数，绘制及计时样本，HTTP 和连接信息，任务结果，鼠标和触摸轨迹，滚动，按键类别与时间，焦点和可用的运动事件。本站的记号用于测量再次访问。
- 记录器排除具体按键、输入的文字、选中文字和剪贴板内容。不请求位置、摄像头或麦克风权限。服务器在内存里能看到地址，保存 IPv4 的 /24 或 IPv6 的 /48 前缀，可以离线查网络和国家。直连时可以保存原始握手字节和遮去敏感字段的 HTTP/2、SYN 数据。导出文件按敏感数据处理。见[数据契约](arena/CONTRACT.zh-CN.md)。
- **我的数据**供参与者查看和下载。**撤回**会删除该参与编号的会话、个人邀请和仍在原路径的已登记导出文件中的相关记录。共用邀请仍供他人使用。撤回时清除浏览器记号。在服务器端删除后，浏览器下次回来时可以清理，否则部分记号可能留存。
- 会话默认保留 90 天，服务器启动时及其后每六小时检查一次。`ARENA_RETENTION_DAYS=0` 关闭自动清理。邀请有效期单独计算。移走的副本、备份、浏览器配置目录和衍生文件（含报告和训练数据）需由运营者清理。按同意页的承诺把参与者数据留在服务器上。

## 与 Waymark 跑一轮

1. 准备已构建的 [Waymark Browser](https://github.com/guangxiangdebizi/waymark-browser) 目录（0.40.2 或更新），包括依赖和 `dist/index.js`。如果源码目录和本仓库并列，运行 `(cd ../waymark-browser && npm ci && npm run build)`。将 `RANGE_RELEASE` 指向该目录。
2. 选一个不含个人信息的机器编号。保持站点运行，让每种浏览器做一道短题。脚本会启动独立的 Waymark 实例。两组使用同一个 Chrome 可执行文件。Waymark 驱动通过 MCP 执行固定步骤。本地测试会关闭 Waymark 的外部 IP 检查和启动页。

```bash
export RANGE_RELEASE="$(cd ../waymark-browser && pwd)"
python loop.py --arms arms/pair.json --run r_pair --machine m_demo --tasks slider --reps 1
(cd arena && node bin/arena.mjs progress --run r_pair)
```

3. 查看 `out/r_pair/plays.json` 里有没有失败的访问。重复同一命令会追加访问。要跑全部桌面题，省略 `--tasks` 并换一个批次编号。换版本时重新设 `RANGE_RELEASE` 并换批次编号。批次编号也是题目种子。要跨版本固定题目，保持编号相同，为每份数据分别指定 `ARENA_DATA` 和 `RANGE_OUT` 目录并重启站点。
4. 用 `arms/default.json` 比较更多设置。每个衍生组只改一个键。其他示例覆盖显卡、手机模拟、窗口、代理和真人。见[脚本设置](arena/README.zh-CN.md#闭环设置)。

## 读报告

先看 `out/r_pair/report.md`。解释差异前检查**样本够不够**和 `samples.json`。脚本要求每组 20 份。站点进度按智能体完成的会话数和没有自动化痕迹的独立参与者人数计数。脚本也可能读到未完成的会话，要核对进度和任务结果。一次访问只能提供线索。

先看网络和显卡表，再看规则命中（`tells.json`）、各环境和请求中的原始差异、行为中位数与范围。缺失的读数表示未知。分析端单独的[单轮比较](analyzer/README.zh-CN.md)要求双方各至少五次访问才判断稳定差异。脚本的样本要求仍然适用。

## 工作靶场

```bash
node work/run.mjs --list
node work/run.mjs --arms playwright --only metadata/feed-pages --out out/work-demo
```

本地站点按种子生成数据。裁判把回答和站点接受操作的凭据与标准答案核对。草稿不能发布，列表中每条预期记录都要恰好出现一次。用 `--arms waymark,playwright --release "$RANGE_RELEASE"` 在支持的任务上对比两种驱动。查看输出目录里的 `results.jsonl` 和 `report.md`。重复命令会跳过已完成的场景、组别和种子组合。换版本要换输出目录。见[工作示例与故障](work/README.zh-CN.md)。

## 为受邀者部署

按[部署指南](arena/README.zh-CN.md#部署)替换示例域名，配置 TLS、私有存储和保留期限，避免日志写入邀请链接和 IP。服务与命令行使用相同的配置。邀请前先试撤回。私下发送链接。使用共用链接时，请参与者保存自己的撤回地址。

```bash
(cd arena && node bin/arena.mjs invite --type human --shared --run r_people)
(cd arena && node bin/arena.mjs progress --run r_people)
```

localhost 链接只在本机有效。参与者数据在服务器上分析。可选的 SSH 取回功能会把导出文件复制到另一台电脑，仅用于只有智能体的批次。

## Waymark Browser 与修复

[Waymark Browser](https://github.com/guangxiangdebizi/waymark-browser) 是 MIT 许可的浏览器项目，Python 包名为 `waymark-browser`。本仓库负责测量。复现差异、检查对照组、单独改一项，再跑浏览器对比和相关工作任务。提交问题时请用最小的合成示例，不要附会话文件。

- [0.3 变更记录](CHANGELOG.md)中有一次对照错误。Playwright 的一个启动参数改变了 Chromium 159 的 TLS ClientHello 和 JA4。靶场从对照组去掉了该参数。
- [0.4 变更记录](CHANGELOG.md)说明怎样记录浏览器函数和页面加载后的变化。[浏览器变更记录](https://github.com/guangxiangdebizi/waymark-browser/blob/main/CHANGELOG.md)里有 0.38.0 的实际修复。代答显卡查询的脚本在靶场六次访问中都被发现。新账号现在默认用本机显卡。0.37.0让手机键盘占用页面空间，等待键盘的评论框因此可以打开。[手机场景](work/scenarios/phone/pages.mjs)会测试这个行为。

## 局限

脚本操作的 Chrome 自己可能带有 `navigator.webdriver` 等自动化痕迹。没有经同意、做过相同任务的真人记录，和它一样也不能说明像真人。模拟手机的窗口代替不了真手机。一台电脑无法代表所有硬件。

经示例 TLS 代理的 443 端口，站点看不到客户端的 JA3/JA4、HTTP/2 帧、TCP SYN 或 QUIC Initial。比较前先看 `entry`。直连入口可观测 QUIC 首包，未提供完整 HTTP/3 服务。

[贡献与测试](CONTRIBUTING.zh-CN.md) · [第三方声明](NOTICE.zh-CN.md)
