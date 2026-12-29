# 验证题靶场：约定

[English](DESIGN.md) · [怎样运行](README.zh-CN.md)

这里的验证题，指网站在放行一份表单之前提出的问题。靶场收了很多种，全部自制，只在本机运行。它测的是访问者、程序或模型能走多远，以及**停在哪里**：看、答、动手，还是答案后面那道门。

## 两个方向

**横向。** `families/` 里一个文件一种题。分组：`read` 读字、`choose` 选图、`point` 点位、`move` 拖动、`count` 计数、`reason` 推理、`motion` 看动态、`hear` 听音、`silent` 无感、`elsewhere` 换个渠道。`like` 写明它对应公开基准里的哪些题型，缺口一眼可见（`node run.mjs --coverage`）。

**纵向。** 每种题五级难度，参数在看到任何结果之前就写进文件。外观随时期改变：底色、配色、拼块形状、干扰方式会换，问题不换。两种语言。鼠标、手指或只用键盘都能做。用不了某种感官的人可以换一种（`instead`）。从问题到开门有九层，从令牌到表单还有五层：

| 层 | 何时成立 |
|---|---|
| `known` | 这道题确实是靶场出的 |
| `owner` | 作答的就是被问的那位访问者 |
| `fresh` | 没有超过作答时间 |
| `once` | 之前没有通过，次数还没用完 |
| `form` | 答案的格式是对的 |
| `right` | 答案正确 |
| `pace` | 用时不短于这种题至少需要的时间 |
| `motion` | 过程中的事件没有或很少出现 `src/behaviour.mjs` 列出的迹象 |
| `learned` | 检测器认为动作不像脚本（`src/learned.mjs`）。[gate.py](../paper/generation/gate.py) 用 73 个人的动作和六种脚本训练它，阈值定在真人每一百次访问误判一次。它没见过任何生成器。只有 `--needs` 写上它才会关门。手指操作、要描的线和限时点击不作判断 |
| `signed`、`unspent`、`in time`、`same session`、`same action` | 令牌由靶场签发、没有用过、没有过期，并且由同一会话用在当初指定的操作上 |

每次作答都记录全部层次，前面某层失败了，后面照样记。`--needs` 决定哪几层会关门，其余仍然写进记录。这样就能分清“答对了但门没开”和“答错了”。

## 一种题

`export default` 一个对象，或一组对象。

| 字段 | 含义 |
|---|---|
| `id`、`group`、`mode` | 短横线命名；`GROUPS` 之一；`MODES` 之一（见 `src/families.mjs`） |
| `skills`、`senses`、`instead` | 访问者要会做什么（取自 `SKILLS`）；`['sight']`、`['hearing']`、两者或都不要；替代题型的 id，不需要时为 `null`。顺着它一直换下去，最后总是文字题：看不了就听，听不了就读，读屏软件或盲文点显器就够用 |
| `like` | `{ '基准名': '它在那里的名称' }` |
| `levels` | 五个对象；越往后越难，难在哪里由参数名说明 |
| `atLeast` | 真人至少需要的毫秒数，默认 400 |
| `trace` | 不该有动作的题写 `'nothing'` |
| `make({ rng, level, set, style, lang, seed, now })` | `set` 是 `levels` 里对应的一项。返回 `{ ask: { key, values }, view, assets, truth }` |
| `judge(answer, truth, { took, trace, now, session, id, client })` | 返回 `{ right, off }`；根本不成答案时返回 `{ form: false }`。`off` 表示差多少，没有意义时省略 |
| `solve(truth, view, now)` | 一个正确答案。驱动在浏览器里照着做一遍，证明这种题做得出、判得对。答案在另一个页面上时（`mail`、`device`），驱动会打开那个页面，确实读到了才往下做 |
| `guess(view, rng)` | 不看题的人能给出的最好答案，只能根据 `view` |
| `routes` | 题型自带的站内路径，例如签发方、收件箱、第二台设备：`{ '/path': ({ method, body, now, T, rows }) => ({ value, status }) }` 返回 JSON，或用 `{ page, script }` 返回一个页面，标题取 `page.<page>Title`。`rows` 只含这位访问者被问过的题 |

测试会检查每一种题：

1. 参数相同，字节相同。随机只来自 `rng`。
2. `view` 和 `assets` 不能透露答案：没有文字、顺序、数量，也没有能猜出答案的文件名。图片在服务端画好（`src/paint.mjs`），声音也在服务端合成。
3. `solve` 在每一级都正确。瞎猜不会对，除非碰巧，碰巧的概率在报告里写明。
4. 没有哪个答案明显更常见：永远给出最常见的答案，不能比碰运气更好。
5. 不能像任何一家的产品：没有标志、名称，也不仿版式和图片。字体、形状和物品来自 `src/shapes.mjs`，或在题目里自己画。
6. 所有文字来自 `i18n/en.json`、`i18n/zh.json` 和旁边的分册（`en.<part>.json`），两种语言的键相同：`name.<id>` 以及 `ask` 用到的键。`ask.values` 的值如果是一个键，会换成访问者的语言。
7. 动态题的答案不能从任何单独一帧里看出来，帧数也不能给出提示。`test/motion.test.mjs` 会把帧读回来，对比隐藏图形里外两侧。

## 各种作答方式

`p` 表示一张图：`{ src, w, h }`；或用 `sheet` 上下拼成的多帧：`{ src, w, h, frames, step, wait?, once? }`。带 `once` 的影片出现在屏幕上才开始放，并有按钮可以重看。`src` 是 `assets` 里的名字。位置一律按图片像素计算，与显示大小无关。

| 方式 | `view` | 答案 |
|---|---|---|
| `type` | `picture: p`、`sound: { src }`、`text` 任选，`kind: 'text' \| 'number' \| 'code'`；`mail` 或 `device`：答案所在页面的路径，`resend`：重新发送的路径；`trap: [{ name, label, hide, first }]`：隐藏字段，内容以 `client.trap` 传给 `judge` | 字符串 |
| `pick` | `tiles: [p 或 { say }]` 加 `columns`；或 `board: { picture: p, columns, rows }`，在一张图上分格；`many`；可能一个都没有时写 `none: true`；`show: p` 放对照图；还可以有 `sound`、`text` | 位置列表，按行从 0 数起 |
| `point` | `picture: p`，已知点数时写 `count` | 按顺序的 `[[x, y], ...]` |
| `slide` | 三选一：`back: p, piece: { src, w, h }, track: [[x, y], ...], turns`；`turning: { src, w, h, turns }`；`frames: p` | 沿途 0 到 1 |
| `drag` | `back: p`、`items: [{ src, w, h, x, y }]` | 每件物品的中心 `[[x, y], ...]` |
| `swap` | `tiles: [p]`、`columns`；一次交换两块 | 每个位置上是哪一块 |
| `hold` | `signal: p`：按住期间播放的影片；题面已给出时长时为空 | 按住的毫秒数 |
| `trace` | `picture: p`、`start: [x, y]` | 线上的点 |
| `react` | 多帧的 `picture: p`；按键 1 到 9 等于点图片九宫格的中心 | 从开始算起的 `[[毫秒, x, y], ...]` |
| `check`、`work` | 见 `check-box`、`work-hash` | 真、数字 |
| `token` | `issuer`：路径，`type`、`challenge`；页面把随机数和题目摘要发给签发方 | 签发方给的内容 |
