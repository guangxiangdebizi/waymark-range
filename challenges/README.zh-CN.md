# 验证题靶场

[English](README.md) · [一种验证题要满足什么](DESIGN.zh-CN.md) · [靶场首页](../README.zh-CN.md)

一个程序找到了缺口，把拼块拖了进去，表单还是没有提交成功。是位置不准、动作太快、轨迹露了馅，还是令牌用了两次？多数公开基准只给答案打分。这里从题目到回执逐步计分，题型很多，页面全部自制，只在自己的电脑上运行。

每道题都由种子现场画出或合成。没有一道仿照某家服务商，也不连接任何服务商。这里的结果不能说明谁在真实网站上能通过多少。

## 先看看

需要 Node 22.13 或更高版本，不用装依赖：

```bash
cd challenges
node server.mjs --lang zh      # 打印一个本机地址
```

首页列出全部题型。可以选难度（1 到 5）、时期（那段时间题目长什么样）和种子。`node run.mjs --list` 打印同一份清单，`node run.mjs --coverage` 把它和 Open CaptchaWorld、MCA-Bench、MirrorCAPTCHA、Next-Gen CAPTCHAs 里的题型逐项对照。

## 测量

运行器用靶场自带的 Playwright 打开真实 Chrome 页面（先执行 `npm ci --prefix ../arena`；要换 Chrome 就设 `ARENA_CHROME`；如果截不了图，就设 `ARENA_CHROME_ARGS=--disable-gpu`）：

```bash
node run.mjs --families slide-gap,pick-things --levels 1,3,5 --seeds 10 --out ../out/first
node run.mjs --answers solve,guess --seeds 5 --out ../out/bounds
node run.mjs --touch --lang zh --epochs 0,1,2 --out ../out/phone
```

`--answers` 决定由谁来想。`solve` 知道答案，用来证明这种题做得出、判得对。`guess` 是瞎猜。`command:<程序>` 接你自己的模型：每题收到一行 JSON，里面有题目、图片和截图；它回一行答案，放弃就回 `null`。答案真值不会给它。

`--motions` 决定由谁的手来动。内置 `jump`、`straight` 和 `curve`。`bank:<文件>` 使用录下的或生成的动作，例如 [paper/generation](../paper/generation/README.zh-CN.md) 的输出。**答案同样正确，只换一只手**，就能单独看出动作本身的影响。

`--needs` 决定哪几层会关门，例如 `--needs known,form,right` 只看答案。不管选了哪几层，全部层次都会记录。不写的时候，除了 `learned` 每层都关门。`learned` 是一个训练过的检测器，学过人怎么动、常见脚本怎么动。`motion` 的规则放过了内置的几种手，它认得出来。想知道谁过得了一个学过的网站，就把它加上：`--needs known,owner,fresh,once,form,right,pace,motion,learned`。

中断后再运行会接着做。出故障的运行单独计数，不算作访问者失败。

## 让每个模型做同一套题

在活页面上考模型，每次截图都不一样，再看一眼的花费也和第一次相同。要比较模型，先冻结一套题：

```bash
node set.mjs freeze --set ../out/set1 --seeds 10 --epochs 0,1 --lang zh      # 题目、图片和截图；答案另放一个文件
MODEL_URL=http://127.0.0.1:11434/v1 MODEL_NAME=... node set.mjs ask --set ../out/set1 --as mymodel --answers "command:node models/chat.mjs"
node set.mjs ask --set ../out/set1 --as guess --answers guess
node set.mjs score --set ../out/set1                                         # 得到 scores.md 和 scores.csv
```

- 每题只问一次。有了回答就不再问；服务报错不算回答。
- `manifest.json` 记下两个文件的指纹、提交号和浏览器版本。如果同一个种子画出来的题和冻结时不一样，就拒绝判分。
- 平均分里每种题型权重相同，区间按题型整组重抽，因为同一题型的题往往一起对、一起错。两个模型在同样的题上比较。
- `models/chat.mjs` 使用 OpenAI 的对话格式，很多服务和本机程序都支持。它对每个模型说同样的话。它听不见声音，遇到声音题就放弃，成绩里会写明放弃了多少次。
- 模型答错应该是因为题难，而不是因为格式。动态题逐帧发送，小图放大后再发，位置统一按横竖各 0 到 1000 来问；只选一格时答 `0` 也算 `[0]`。日志同时保留模型的原话和整理后的答案。`MODEL_OPTIONS` 可以给请求加字段，例如 `{"temperature":0}`。

## 同一个答案，换不同的手

让不同的手把这些答案送进表单，每一对“答案 × 手”占一行：

```bash
node run.mjs --set ../out/set1 --answers set:../out/set1/mymodel,solve --motions curve,bank:people.json,bank:generated.json --out ../out/cross
```

门上的规则只是最简单的一端。另一端是用这次录下的动作训练出来的检测器：

```bash
python ../paper/generation/study.py judge --out ../out/e4 --traces ../out/cross/traces.jsonl --tag challenges
```

动作库按录制者分成几份，每种题型只用其中一份。所以检测器受测时，面对的题型和人都是训练时没见过的。

## 自己动手的智能体

在纸面上，模型只要说出缺口在哪里。到了页面上，它得拖动滑块、看结果、再修正，动态题也不会停下来等它。两种成绩的差距，就是从“知道”到“做到”之间丢掉的部分。

用靶场自带的浏览器时，智能体每一轮拿到一张页面截图，说一个动作：点击、拖动、先按下稍后再松、按住、打字、滚动、连续看几张图，或者放弃。不给它页面元素，不给文字版题目，也不给答案。

```bash
MODEL_URL=... MODEL_NAME=... node run.mjs --set ../out/set1 --answers "acts:node models/agent.mjs" --as mymodel --steps 20 --out ../out/acts
```

自带浏览器的智能体，例如背后接了模型的 Waymark，拿到的是网址：

```bash
node server.mjs --set ../out/set1 --visits ../out/agents     # GET /visits?as=myagent 列出 myagent 还没答的题
node run.mjs --report --out ../out/agents                    # 每一位走到了哪一层
```

`node set.mjs score --set ../out/set1 --visits ../out/acts,../out/agents` 把两者和纸面作答排在一起，题目完全相同。第一次作答算数。网址里是题目的指纹，不含种子。默认 15 分钟内作答，`--within` 可改成别的秒数；实际用时会记录。

## 让真人做同样的题

```bash
node server.mjs --study ../out/people --set ../out/set1 --hosts name.example    # 参与者打开 /study；不加 --set 就另外出题
node people.mjs ../out/people                                                  # 按题型和难度看谁做得怎样
node set.mjs score --set ../out/set1 --people ../out/people                    # 真人和模型排在一起
```

参与者先同意，每种题型最多做一道，可以跳过，做完说一下有多费劲，凭一个代码就能撤回自己的全部数据。动作要另外勾选同意才会保留。见过的人最少的题先出。不问姓名、地址和邮箱。服务器只在本机监听：要给别人用，需要你自己架代理，并先办好所在机构对研究的要求。

## 看结果

| 列 | 含义 |
|---|---|
| answered right | 答案正确，不管后来怎样 |
| gate opened | 需要的各层全部成立 |
| form sent | 令牌被接受，网站收到了留言 |
| right, but closed by | 有多少正确答案没通过，卡在哪一层 |

`results.jsonl` 每次访问一行，含每一层的结果。`traces.jsonl` 是动作，以题框内的像素为单位，不含按了哪个键。两份文件都只留在你的电脑上。

## 时间

网站会变，访问者也会变：

- 服务端加 `--epoch-days 7`，题目外观按日历每七天换一次。运行时用 `--epochs 0,1,2,3` 直接指定。这样就能测出只学会了旧外观的求解器，到下一个时期还剩多少本事。
- `/form?plan=rising` 起初什么都不问，每关一次门就多要一点。`plan=adaptive` 不连续出同一种题，并按访问者的记录调整难度。`plan=fixed` 用于测量。方案带上种子，就能原样再走一遍。
- 超时作答、令牌重复使用、拿别的会话的令牌，各算一层。

## 限度

难度按题目参数排序，不代表真人的感受：这里还没有测过真人，也没有发布任何模型的成绩。`src/behaviour.mjs` 里的规则简单而且公开；`paper/generation` 用训练出来的检测器读同一批动作。声音题用的是音调，不是人声。`solve` 答对只说明靶场自己没有毛病，不能当作任何人的成绩。
