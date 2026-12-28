# 参与 Waymark 靶场

[English](CONTRIBUTING.md)

只在自己的系统上测试，参与者须已同意。测试和示例只用合成数据。邀请链接、浏览器配置、地址、录制、导出文件和私有报告不要放进 Issue 或合并请求。敏感问题请私下告诉维护者。

## 运行检查

在仓库根目录操作，先准备好[本地环境](README.zh-CN.md#在一台电脑上启动)。单元测试不需要启动站点。

```bash
python3.11 -m venv ../.range-venv
. ../.range-venv/bin/activate
python -m pip install -r analyzer/requirements.txt
(cd arena && npm ci && npm test)
python -m unittest discover -s tests
(cd analyzer && python -m pytest -q tests)
(cd work && npm test)
```

默认测试英文版。再设 `RANGE_LANG=zh` 跑一遍，检查中文版。

跑浏览器测试时，把 `ARENA_CHROME` 设为 Chrome 的绝对路径。采集站的测试文件一次只跑一个。可选的键盘测试还需要把 `ARENA_WAYMARK` 指向 [Waymark Browser](https://github.com/guangxiangdebizi/waymark-browser) 的源码目录。

```bash
export ARENA_CHROME="$(command -v google-chrome)"
(cd arena && npm run test:e2e)
node work/run.mjs --arms playwright --only metadata/feed-pages --out out/work-check
```

每次为工作靶场换一个新的输出目录，已完成的场景才会重跑。

## 提出改动

- 新增观测项：说明网页能读到什么、什么情况会误报、采集时不记录什么。核对同意页、删除流程和[导出契约](arena/CONTRACT.zh-CN.md)。更新 `arena/catalog/catalog.mjs` 和两种语言的说明文字，运行 `(cd arena && npm run catalog)`，同时测试观测项和对照组。
- 新增[工作场景](work/README.zh-CN.md)：定义按种子生成的数据、要求的结果和禁止的副作用。加一个测试，证明看似合理的错误答案会被判错。
- 修复问题：给出最小的复现步骤和回归测试，写明跑过哪些命令。界面和文档有英文、中文两份，改动时一起更新，一个页面只用一种语言。复用外部材料前先看[第三方说明](NOTICE.zh-CN.md)。
