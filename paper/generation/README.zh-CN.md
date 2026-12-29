# E4 · 生成的动作能冒充人手吗，能撑多久？

[English](README.md) · [论文实验入口](../README.zh-CN.md) · [实验设计](../../analyzer/docs/02-experiment-design.zh-CN.md)

骗过昨天的检测器说明不了什么，因为检测器也会学。这里两边轮流学。评判一个生成器，只用**专门针对它、从零重新训练**的检测器，在双方都没见过的人身上测，并取五种检测器里最强的那个。旧检测器会怎么说，也一并列出：两者的差距才是要找的结论。

范围：只用自己的靶场和公开录制的数据。不访问任何网站，不使用第三方检测器的结果，也没有接进任何浏览器产品。检测器和生成器同样是成果，每一轮两边都留下。

## 谁教谁

| 人 | 占比 | 用途 |
|---|---:|---|
| `generator` | 40% | 教生成器，以及训练过程中的判别网络 |
| `detector` | 40% | 训练并测试检测器，按人分五折 |
| `sealed` | 20% | 每个里程碑只打开一次，并留下记录 |

| 组 | 是什么 |
|---|---|
| `jump`、`straight`、`minimum jerk` | 没有模型、一条直线、教科书里的曲线 |
| `waymark` | Waymark 源码自己的轨迹规划器，经 `waymark.mts` 调用 |
| `another person` | 把别人录下的动作旋转、拉伸后套用 |
| `flow` | 只学人的动作 |
| `gan` | 同一个网络，只和判别网络对抗 |
| `adversarial-1..3` | 从 `flow` 出发，同时用人的动作、判别网络、分布差距和多样性训练；每轮换一批新的判别网络 |
| `people again` | 同一批人的动作画两遍：检测器不该发现任何东西 |
| `as recorded` | 不经过我们显示层的原始录制：看记录方式本身会泄露多少 |

所有组走同一批人的起点和终点，经过同一个显示层：坐标取整，每帧一个事件。不这样做，检测器学到的就是处理流程。

## 运行

需要 Python 3.11 或更高版本。有 4 GB 显存的显卡，一个晚上跑完；没有就要一周。

```bash
cd paper/generation
python -m pip install -r requirements.txt     # torch 按显卡选版本，见 pytorch.org
python people.py mousetask MouseTask_dataset.json.gz --out ../../out/people
A="--people ../../out/people --out ../../out/e4"
python study.py teach $A --arm flow
python study.py teach $A --arm gan
for r in 1 2 3; do python study.py teach $A --arm adversarial --round $r; done
python study.py move  $A --waymark ../../../waymark-browser
python study.py judge $A
```

接着经过真实浏览器再测一次，因为网页收到的和发出去的并不一样。人的动作也走同一条路：

```bash
python study.py paths $A && node replay.mjs --paths ../../out/e4/paths.jsonl --out ../../out/e4/seen.jsonl
python study.py judge $A --moves ../../out/e4/seen.jsonl --tag browser
```

`study.py bank` 把动作导出给[验证题靶场](../../challenges/README.zh-CN.md)，让不同的手给出同一个正确答案；`study.py judge --traces` 再评判那次运行录下的动作。`keys.py` 对打字做同样的事：每个键按多久，下一个键什么时候按下。两者的 `sealed --milestone 名称` 都留到最后用。

`gate.py teach` 训练验证题靶场自带的小检测器（`learned.json`，即那道门的 `learned` 层）。它学过的是教生成器的那批人，以及六种不靠学习的动作，没见过任何生成器，所以可以拿所有生成器来试它。`gate.py weigh --traces` 说明它在一次运行里认出了多少。

## 看结果

- **auc** 0.5 表示检测器分不出，1.0 表示每次都能分出。区间按人计算，不按动作条数计算。
- **found_at_5**：阈值让 5% 的真人误中时，能抓出多少。阈值在另外留出的人身上选定。
- `taught_on` = `shown`：检测器见过这个生成器。两者不同：检测器对没见过的生成器怎么说。
- **visit**：检测器对六个动作各打一个分，再取平均。网站看到的不止一个动作。
- **能骗多久**看 `...-soon.csv`：看过一次访问的 1、2、3、6 个动作之后，或同一个人的 1、2、5、10 段打字之后，各能认出多少。`how` = `mean` 是把每段的分数取平均。`how` = `hand` 是直接用多段一起训练的检测器，看每个数值在段与段之间变化多大。逐段都能过关的动作，连起来不一定像同一个人。
- JSON 里的 `shapes`：每个可测数值与真人的差距，旁边是真人对半分之后彼此的差距。
- `moves.json` 里的 `copies`：有多少动作离某条录制比 1% 的真人动作还近。明显高于 0.01 就是背下来了。

## 数据

鼠标：Freihaut 与 Göritz，[Study-Data: Longitudinal Study about the relationship between computer mouse usage and emotional states](https://zenodo.org/records/6559329)，CC BY 4.0。只读点选任务的时间和位置，不读个人信息。打字：Dhakal、Feit、Kristensson 与 Oulasvirta，[136M Keystrokes](https://userinterfaces.aalto.fi/136Mkeystrokes/)，CHI 2018，署名后可免费用于研究和非商业用途；只保留按键的种类、左右手和所在行，不保留按了哪个键。仓库里不放数据，也不放训练好的模型。

靶场自己的录制用 `python people.py range <range_analyzer learn 的输出目录>` 接入。只读取单独勾选过“可用于生成”的人。

## 限度

数据只有一个网站上的一种点选任务，用鼠标，2021 年录制。文件里没有目标的大小，所以哪一组都不知道。只管两次点击之间怎么动：什么时候动、动到哪里由别处决定，检测整个会话的一方也会看那些。触屏没有合适的公开数据，要等靶场自己的录制。对这五种检测器的结果，不能说明任何商业产品会怎样。
