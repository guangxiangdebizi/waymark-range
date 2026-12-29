# E5b · 第一次回答对不对？

[English](README.md) · [论文实验入口](../README.zh-CN.md)

第三次才认对的识别器，前两次已经失败了。E5b 对每张图只向组件**问一次**，只统计最先返回的结果。题目有三类：图中的整串字符、单处缺口的位置、按顺序选出指定对象。

全程离线，图片都由这里的程序绘制，不仿任何产品。没有网页、网站、登录或提交步骤，答案只写进文件。**数字只反映对这些图片的本地识别，不能推算任何网站的通过率。**

## 题目

| 类别 | 三种制图方法 | 判对条件 |
|---|---|---|
| `text` 整串字符 | `type`：字体轮廓 · `stroke`：扭曲平面上到笔画的距离 · `matrix`：灯珠点阵 | 整串一致，不分大小写 |
| `gap` 缺口位置 | `shapes`：色块拼画 · `relief`：计算出的地形 · `mosaic`：带接缝的碎块 | 左边缘误差不超过 5 像素 |
| `ordered` 有序选择 | `characters`：字体汉字，用文字点名 · `icons`：轮廓图标，用图条点名 · `tiles`：笔画方牌，用文字点名 | 全部对象顺序正确，每个点离中心不超过 24 像素 |

3 类 × 3 来源 × 5 难度 × 20 样本 = **900**。各难度的参数、容差、不同时出现的易混字符，以及开发集和测试集各自的模板、字体与图形，都写在 [`design.json`](design.json)。两个集合的这些素材互不重复，只有字母表相同，但字体和笔画不同。

## 运行

需要 Python 3.11 以上。绘制正式集要用 `draw/base.py` 列出的 Windows 字体，`set.json` 会记下字体文件的摘要。字体在别处时用 `--fonts` 指定目录。

```powershell
python -m pip install -r paper/recognition/requirements.txt
python paper/recognition/cli.py make --split test --batch test-1 --out out/e5b
python paper/recognition/cli.py freeze --set out/e5b --waymark ..\waymark-browser
python paper/recognition/cli.py run --set out/e5b --waymark ..\waymark-browser
python paper/recognition/cli.py report --set out/e5b --out out/e5b-report
python -m unittest discover -s paper/recognition
```

`--python` 指定装有 `ddddocr` 的 Python，`--arm` 只跑一个组件。程序只读取 Waymark 目录，不改动它。

1. `make` 按种子绘图，重复的在同一难度补画，写出 `manifest.jsonl`、`assets.zip`，真值单独放在 `truth.jsonl`。`set.json` 记录三者的摘要。
2. `freeze` 把每个组件启动一次，固定其文件、版本和模型，并注明当时这套题是否已有结果。
3. `run` 在每次提问**之前**先把 `source, family, asset_hash, seed, truth_version, component_build, attempt=1` 写到磁盘。第一次返回、拒答、报错或满 10 秒无回应，这道题就封账，不再问第二次。中途崩溃后用 `--resume` 继续问没问过的题，当时正在问的那道一直记为未知。
4. 只有 `report` 会打开真值。拒答、超时和组件失败都留在分母里，算没答对。未知数 U 给出 S/N 与 (S+U)/N 两个界，退出码为 2。表格分别按类别、来源、难度、逐一去掉一个来源、每个格子，以及同一批题上的组件两两对照列出。

看到结果后再改难度或真值，就是另一个实验：提高 `truthVersion`，换新批次名，旧结果保留。

## 组件

组件清单在 [`arms.json`](arms.json)，也可用 `--arms` 换一份。可用 `expects` 写明版本，版本不符就不能以这个名字冻结。能逐行读写 JSON 的命令都可以接入：

```text
→ {"id": "hello", "op": "hello"}                          ← {"id": "hello", "build": {...}}
→ {"id": "…", "kind": "text", "images": {"image": PNG}}   ← {"id": "…", "answer": "A7KM"}
→ {… "kind": "gap", "images": {"background", "piece"}, "start": {"x", "y"}}   ← {… "answer": 171}
→ {… "kind": "ordered", "images": {"canvas"[, "prompt"]}[, "names": […]]}     ← {… "answer": [[x, y], …]}
```

图片用 base64。`{"refused": "原因"}` 和 `{"error": "原因"}` 也算回答。来源、难度、种子和真值从不发给组件。

- **`waymark-0.41.0`**：Waymark 目录里的识别进程（`python/ocr_worker.py`，ddddocr 1.6.1），调用方式与 `localSolvers.ts` 相同。浏览器截图换成同样内容的图片，拼图块停在起始位置，省去拖动和点击。`reveal` 比较按下前后的画面，静止图片没有变化可比。
- **`waymark-0.41.0-gapfix`**：假设性对照，不是 Waymark 的发行版。识别进程相同，只改正读代码时发现的两处缺口计算问题：0.41.0 搜索的截图里还留着拼图块，又把匹配结果的中心当成了左边缘。
- **`reference`**：不含训练模型，只用阈值、轮廓和模板匹配，用来说明这些图片对简单方法有多难。

## 公开数据单独列表

`uci` 用 [UCI 手写数字](https://archive.ics.uci.edu/dataset/80/optical+recognition+of+handwritten+digits)（CC BY 4.0）的官方测试部分 `optdigits.tes` 建一套题。它只有单个字符，不能当整串正确率。`clevr` 从 [CLEVR](https://cs.stanford.edu/people/jcjohns/clevr/) 场景图（CC BY 4.0，18 GB）派生有序选择题：取三个描述唯一且周围没有遮挡的对象。它只在合成场景上测试过，没有在 CLEVR 上跑过。MVTec AD 限非商业使用，这里没有采用。这些结果都不与 900 个样本合并。

## 限度

- 真值来自生成程序，没有人工标注。`sheet` 会导出不带答案的拼图页和空白登记表，供两个人各自独立核对。
- 三个来源出自同一作者，不代表任何总体。请逐个来源看结果；区间（Wilson，95%）只针对样本，不能推到第四个来源。
- 耗时是在一台电脑上逐个组件、经管道测得的，不含浏览器。
- [E5a](https://github.com/guangxiangdebizi/waymark-browser/tree/main/benchmarks/challenge)（区分一次性验证码与人机核验）在 Waymark 自己的仓库里测量。
