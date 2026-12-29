# 论文实验入口

[English](README.md) · [Waymark 靶场](../README.zh-CN.md) · [方法与证据边界](../docs/experiments.zh-CN.md)

先区分三个问题：快照正文字段缩短，完整工具返回是否仍会变长？合并读取减少了多少重复返回？计入失败与重试后，完成一次任务的费用真的降低了吗？三者需要不同的输入、分母和判据。

| 要验证的问题 | 程序入口 | 证据与限度 |
|---|---|---|
| E1：哪种页面表示保留了任务事实？ | [跨版本复算](representation/README.zh-CN.md) | 分别测正文、完整快照、补读，分开按页面等权与总量计算，核对事实和缺测。六个静态页面不能推算账单。 |
| E1b：把相同字段一起读取会改变什么？ | [运行配对业务实验](traffic/README.zh-CN.md) | 三种读取方式，真实浏览器调用，站点判定和数据必须一致。换种子复验。只测工具交互，不评判模型规划。 |
| E2：成功一次要花多少钱？ | [冻结全量计划和核算证据](ablation/README.zh-CN.md) | 原生排程、独立对照计划、统计注册和参考费用复核。真实执行仍需适配器、独立账本与模型服务。 |
| E4：生成的动作能不能冒充人手，能冒充多久？ | [双方轮流学习](generation/README.zh-CN.md) | 指针和打字，来自公开录制数据；人分成三组；同一个网络分别用流匹配、GAN 和对抗微调来教；每一组都由重新训练的五种检测器里最强的那种评判。只覆盖几秒长的动作，不是整段会话。 |
| E5a：能否分清一次性验证码和人机核验？ | [Waymark 自带基准](https://github.com/guangxiangdebizi/waymark-browser/tree/main/benchmarks/challenge) | 两套页面，各 400 页。旧的一套（英、中、德、日）是发版门禁。分层的一套按方案做：中、英、日、西四种语言，分顶层、嵌套框架、跨源框架、分格输入、稍后才出现五层；可以去掉结构信号再跑，可以和别的版本并排比，也能生成盲标材料。它随下一个 Waymark 版本发布。双人标注仍缺人。 |
| E5b：本地识别器第一次答得对吗？ | [绘制、冻结、只问一次、计数](recognition/README.zh-CN.md) | 900 张自绘图片：整串字符、单处缺口、有序对象，各三种制图方法、五个难度。全程离线，不推算任何网站。 |
| E5b 扩展：从题目到回执，断在哪一步？ | [验证题靶场](../challenges/README.zh-CN.md) | 77 种题型、五级难度、外观会变。答案、手、节奏和令牌各算一层。模型和真人可做同一套冻结题。尚未测过任何真人或模型。 |
| E5c：中断后能否正确恢复或停止？ | [核对中断结果](interruptions/README.zh-CN.md) | 100 个观察位，需先在本地规范化观测。正确停止和任务完成分开统计。Waymark 自带基准能用脚本扮演的人走完同样的一百次：`--only takeover --rounds 10`，十种起始状态。 |
| E6：长期运行是否稳定？ | [长稳采集与复核](reliability/README.zh-CN.md) | 4 个连续 72 小时轮次，逐分钟采样并核对实际时长。诊断、空档和断点不能拼成完整轮次。 |
| E7：获准的真实业务完成率如何？ | [现场观察与对照](field/README.zh-CN.md) | 分开统计 28 天总体、延长期、自然案例、演练及配对复刻。需独立授权的源端分母与回执。 |

上述结果不能代替工作区隔离（E3）、E4 中的触屏与整段会话行为、短时负载与故障矩阵，以及真实基准执行。[验证体验研究](../study/README.zh-CN.md)单独衡量使用体验，不计入这些实验。

## 本地起步

使用 Node 22.13 或更高版本，E4 和 E5b 另需 Python 3.11，依赖见 [E4](generation/requirements.txt) 和 [E5b](recognition/requirements.txt)。下面的命令不调用模型。需要可信 Waymark 开发环境的项目见各自说明。

```powershell
node --test "paper/*/*.test.mjs"
python -m unittest discover -s paper/recognition
python -m pytest -q paper/generation/test_generation.py
node paper/interruptions/cli.mjs plan
node paper/reliability/cli.mjs plan
node paper/field/cli.mjs --plan paper/field/plan.json
```

运行前先固定样本单位、独立来源、对照、版本和排程。原始记录、注册文件、报表和运行目录只在本地保存，放在仓库外或 `out/` 下。不要把真实账号数据填进示例文件。保留失败记录，看到结果后修改设计须另起版本。
