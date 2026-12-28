# 数据契约 v1 · Export contract

The three core JSONL files contain sessions, fingerprint readings and named events. Join them by `session_id`. Additional files under `extra/` hold task results, request metadata, raw event columns and content-addressed browser readings. This note covers field meanings, the clock, privacy exclusions and the additions in 0.3 and 0.4. The 0.5.0 release keeps contract v1 and consent version 4. See the [operator guide](README.md) for export and validation commands.

核心数据由三个 JSONL 文件交接。新增字段保持兼容，改名或删字段要在变更记录里写明。

## sessions.jsonl（一行一个会话）
```json
{"session_id":"s_…","run_id":"r_…","participant_id":"p_…","started_at":"ISO-8601","consent_version":"4",
 "actor":{"type":"human|agent","tool":"plain-chrome|waymark|opendive|plain-chrome-cdp|other","tool_version":"…","config":{"persona":true,"humanize_pointer":true,"humanize_keys":true}},
 "device_class":"desktop|phone|tablet","network_note":"…"}
```
`actor` 由服务端按邀请链接的 token 决定（发链接时就登记好是谁在操作），不能让客户端自己报。

## fingerprints.jsonl（一行一项观测）
```json
{"session_id":"s_…","source":"http|tls|js","category":"navigator|screen|webgl|webgpu|canvas|audio|fonts|timezone|permissions|media|webrtc|storage|automation|headers|tls|other",
 "name":"navigator.hardwareConcurrency","value":16,"context":"main|iframe|worker|serviceworker","t_ms":1234.5}
```
同一项在主页面、iframe、worker 里要分别记，用来查不一致。

## events.jsonl（一行一个行为事件）
```json
{"session_id":"s_…","task_id":"t_…","page":"/tasks/form","seq":17,"t_ms":5321.7,"type":"mousemove|mousedown|mouseup|click|dblclick|contextmenu|keydown|keyup|beforeinput|input|compositionstart|compositionend|paste|wheel|scroll|touchstart|touchmove|touchend|pointerdown|pointerup|focus|blur|visibilitychange|resize",
 "trusted":true,"data":{"x":0,"y":0,"movementX":0,"movementY":0,"pointerType":"mouse|touch|pen","pressure":0,"key_class":"letter|digit|space|backspace|enter|modifier|nav|other","target":"#id","inputType":"insertText","deltaY":0,"coalesced":3}}
```
按键只记类别和时间，**不记录实际字符**；`mousemove` 要带 `getCoalescedEvents()` 的数量。

## 采集与分析的边界
- 只采集**受邀参与者和我们自己的 agent**：没有有效邀请 token 就不采集；进站先显示采集说明并要求同意，可随时撤回并删除自己的数据。
- 任务表单全部用页面给出的假数据，不让人输入真实密码、手机号、邮箱；不放第三方统计或广告脚本；`noindex`。
- IP 默认只存 /24（IPv6 /48）和 ASN；数据只存在本机，可配置保留天数。

## 0.3 新增字段（只加不改，旧的读取程序不用动）

sessions.jsonl：

| 字段 | 含义 |
|---|---|
| `entry` | `direct` 或 `proxied`：这次会话走的入口。`proxied` 时没有 JA3/JA4、HTTP/2 帧、SYN、QUIC，缺失不等于异常。0.2.1 及以前没有此字段 |
| `entry_changed` | 只在中途换过入口时为 `true`；这种会话的 `http`、`tls` 行另带 `entry` |
| `automation_traces` | 页面自己报告的自动化痕迹名单，可能的值：`webdriver`、`devtools_client`、`automation_globals`、`headless`。只用来保证真人基线干净，**不要当特征** |
| `shared_link` | 只在来自多人共用链接时为 `true`；`participant_id` 仍是一人一个 |
| `cookies` | 浏览器是否保留 cookie（0.2.1 已有，补记） |

fingerprints.jsonl：

- `connection` 现在一律是随机编号。0.2.1 在 nginx 后面时写的是 `序号@完整 IP`，违反“IP 截断”，见变更说明。
- `source:"http"` 的行也带 `connection`，可以把请求和它所在的 TLS、TCP 连接对上。
- `tls` 行和 `http2.*` 行带 `request`：这个连接上的第一个请求。首个连接的 `context` 是 `main`，其余连接取发起者的 `context`；worker、iframe 内部再发的请求现在也归到 `worker`、`serviceworker`、`iframe`，以前归在 `main`。
- `request` 结尾可能多一个词，如 `GET empty/cors xhr`，是本站主动触发的请求类型：xhr、beacon、image、font、video、module、prefetch、stream、socket。
- 新名称：`tcp.*`（`source:"tls"`、`category:"other"`）、`quic.*`、`http2.request_priority`、`tls.extensions_sorted`，以及 `design.md` 目录里的其他新项。

events.jsonl：`data.caller`，只出现在脚本触发的事件上，值为 `playwright`、`puppeteer`、`pyppeteer`、`selenium`、`extension`、`page`、`anonymous`、`none`。

`extra/progress.json`：每组已有多少份、还差多少份到 20。

## 0.4 新增文件（三份 JSONL 不变，旧的读取程序不用动）

原则：先存原始读数，特征以后离线算。想到新特征时不用重新采集。

### extra/surface.jsonl 与 extra/parts/

`surface.jsonl` 一行是一个环境里读到的全部内容，分成若干块，每块只写内容的哈希：

```json
{"session_id":"s_…","context":"main","realm":"page","phase":"start","t_ms":2310.4,"parts":{"shape/G-N":"<32 位十六进制>","values/window":"…"}}
```

块的内容在 `extra/parts/<哈希>.gz`（gzip 压缩的 JSON），同样的内容只存一份。`realm` 与 0.3 相同；`phase` 为 `start`，另有 `by-new-frame`：用新建 iframe 里的 `Function.prototype.toString` 再看一遍本页的函数。

| 块 | 内容 |
|---|---|
| `shape/*` | 从全局对象能走到的每个对象：键的顺序、标志位、getter/setter、函数的参数个数、常量。`{"路径": {"p": 原型的路径, "k": ["7f2 getContext", …], "odd": {…}}}`。数字是标志位之和（1 可写，2 可枚举，4 可配置）；字母 `g` 取值函数、`s` 赋值函数、`f` 函数、`c` 构造函数、`o` 对象、`=` 常量。`odd` 只列源码文本不是标准原生写法的函数 |
| `values/*` | 所有取值函数的回答，`{"路径": 值}`。`values/window`、`values/document` 之外，每次都会变的（窗口位置、网络、计时）放在 `values/moment` |
| `made/*` | 脚本自己能造的对象的初始值，路径里写着给了什么参数，如 `new MutationObserver(function)`；造不出来的记错误原文。`made/elements` 是各种元素与未知元素不同的初始值 |
| `calls/*` | 不需要问人就能回答的函数的回答；`calls/gpu` 是显卡，`calls/moment` 每次都变 |
| `calls/measured` | 拿固定的参数量出来的表：`Math(values)`、`Date(values)`（时区历史）、`Intl(values)`、`document.fonts(widths)`、`document.body(widths)`、`getComputedStyle(names)`。参数写在表里 |
| `drift` | 第二次读时不一样的值，前后两个都在 |
| `events` | 只有页面有：监听了哪些对象的哪些事件。没有它，“没出现”说明不了什么 |

JSON 写不出的值是一个列表，第一项说明类别：`["undefined"]`、`["number","NaN"]`、`["throws","NotAllowedError","…"]`、`["text",长度]`、`["list",个数]`、`["same","路径"]`（与那个路径是同一个对象）、`["element","BODY","id"]` 等。

### extra/stream.jsonl

浏览器提供的全部事件，每个事件带它接口上的全部字段。一行是一小段时间里同一种事件的一批，按列存：

```json
{"session_id":"s_…","task_id":"t_…","page":"/tasks/form","page_load":"fc123d8e","batch":3,"type":"pointermove","interface":"PointerEvent","on":"window","n":14,
 "cols":{"#":{"d":[14,7,7]},"t":{"d":[276778,546],"x":10},"screenX":{"d":[…],"x":10000},"clientX":{"s":"screenX","o":-18},"=":[[true,"trusted isPrimary"],[0,"pressure tiltX"]]}}
```

- 列的五种写法见 `public/fp/columns.js` 开头；Python 读法见 `analyzer/range_analyzer/raw.py`。
- `#` 是这个页面里的事件序号，用来把不同类型排回原来的先后；`t` 是事件时间（起点同 `t_ms`），`lag` 是事件到我们手里晚了多少毫秒。
- `performance/*` 是浏览器自己量的（事件计时、绘制、布局移动、长帧），`script/longanimationframe` 是长帧里跑过的脚本，`source_kind` 说明它来自本站、扩展还是别处。
- `类型/coalesced`、`类型/predicted`、`类型/touch` 是附属的采样点或触点，`of` 指向所属事件的 `#`。
- `scroll` 和 `scrollend` 另带 `scrollLeft`、`scrollTop`：滚动后停在哪里，页面和页面里的小框都记。事件本身没有这两项。
- 列名结尾的 `@` 表示页面元素（只有编号和位置），`.length` 表示只记了长度。`latches`：1 大写锁定，2 数字锁定，4 滚动锁定，8 AltGraph。
- `change/member` 是页面打开以后被换掉的函数：`member`、`part`（`get`、`set`、`value`）、`was` 和 `is`（`native`、`nameless`、`script`、`data`、`none`）、`says` 和 `original_says`（现在的和原来的取值函数各说什么；文字只记长度）、`as_at_first`（是不是又换回来了）、`focus_in_field`、`why`。`change/viewport` 是可视区域每次变化时的两种读法。见 `design.md`。
- `sample/*` 是时间和机器的样本，`took` 是毫秒，`work` 是做了什么，`round` 是第几轮；各表见 `design.md`“时间和机器”。`sample/cost` 是测量本身的开销。
- **不记录按了哪个键，也不记录输入的内容。** 页面不读，服务端按列名再拒一次。按键的类别和配对用 `events.jsonl` 里同样的 `key_class`、`press_id`。
- `pointerrawupdate` 只在任务列表页记录：在 Chrome 159 上，只要有人监听它，`pointermove` 的合并方式就会变（同样的移动，47 次变成 26 次）。任务页上每个采样点都在 `pointermove/coalesced` 里。

### extra/requests.jsonl 与连接的原始字节

`requests.jsonl` 一行一个请求，按到达顺序：

```json
{"session_id":"s_…","t_ms":812,"connection":"9f3a1c20","n":7,"stream":13,"since_accept_ms":402.118,"since_last_ms":0.214,"version":"2","request":"GET script/no-cors","context":"main","path":"/s/fp/env.js","body_bytes":0,"order":"5b0c…","names":[":method",":authority","…"]}
```

`order` 是头名顺序的编号，`names` 只在第一次出现时写。时间取自这个请求的帧到达的时刻。

`fingerprints.jsonl` 里新增的名称，值都是 `{"base64": …, "blanked": [[位置, 长度], …]}`，`blanked` 是涂成零的部分：

| 名称 | 内容 | 涂掉的 |
|---|---|---|
| `tls.hello_raw`、`quic.hello_raw` | 整个 ClientHello | 无（里面没有地址） |
| `http2.raw` | 从第一帧到第一个请求 | 路径、Cookie、Referer 和不认识的头的内容；写法（HPACK）保留 |
| `tcp.syn_raw` | SYN 包 | 双方地址、端口、校验和、序号、时间戳数值 |

`tcp.port_range` 是源端口属于系统的哪个取值范围。

### sessions.jsonl 新增

`consent_generate`：为 `true` 时，本人另外勾选了“可以用来训练模仿真人动作的模型”。**没有这个字段的真人数据不能进生成模型。**

说明版本低于 4 的会话没有本节的任何文件，也不会有：它们只同意了旧说明里的内容。

### 采得全不全

哪些不采、为什么，全部写在 `public/fp/exclusions.js` 一个文件里。测试 `test/e2e/completeness.test.mjs` 每次向本机装的 Chrome 询问它有什么，既没采到又没写理由的，测试就失败，并打印覆盖率。Chrome 升级后多出来的东西也会在这里报出来。
