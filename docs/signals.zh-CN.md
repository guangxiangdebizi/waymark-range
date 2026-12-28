# 站点记录什么

在这里可以查到 Waymark 靶场 0.5.0 的每类观测来自哪里、能帮助解释什么，以及哪些内容不会写入记录。

[English](signals.md) · [文档首页](README.zh-CN.md) · [导出契约](../arena/CONTRACT.zh-CN.md)

- [各入口能看到什么](#各入口能看到什么) · [怎样读导出](#怎样读导出) · [网络与 TLS](#网络与-tls)
- [HTTP](#http) · [框架与工作线程](#框架与工作线程) · [浏览器自述与客户端提示](#浏览器自述与客户端提示)
- [屏幕与引擎](#屏幕与引擎) · [图形](#图形) · [音频](#音频)
- [字体与布局](#字体与布局) · [自动化痕迹](#自动化痕迹) · [存储标记](#存储标记)
- [接口快照](#接口快照) · [计时](#计时) · [事件记录](#事件记录)
- [指针](#指针) · [按键](#按键) · [触摸](#触摸)
- [滚动](#滚动) · [焦点](#焦点) · [有意排除的内容](#有意排除的内容)

**先看会话。** 比较两个值之前，先查 `entry`、`consent_version` 和任务。缺行、读取失败、属性不存在和测得 `false` 各有含义。一项观测可能有多种解释。

## 各入口能看到什么

| 观测 | 443 代理入口 | 直连 TLS |
|---|---|---|
| 页面脚本、任务、标记 | 有，取决于浏览器支持 | 探针相同，端口不同则来源不同 |
| HTTP、IP 前缀 | 转发的请求头和代理报告的 HTTP 版本。顺序可能改变 | 直接收到的请求头和协议 |
| TLS | nginx 转述的 `tls.edge.*` | ClientHello、JA3、JA4、协商结果和计时 |
| HTTP/2 帧和优先级 | 无 | 使用 HTTP/2 时可见 |
| TCP SYN | 无 | 可选的 Linux 辅助程序 |
| QUIC Initial | 无 | UDP 可用且只匹配一个会话时可见 |


[部署示例](../arena/deploy/nginx-range.conf)中，nginx 在 443 端口终止 TLS。[代理监听器](../arena/src/server/proxied.mjs)从观测的请求头中去掉 `X-Range-*`、`Host` 和 `Connection`。[直连监听器](../arena/src/server/config.mjs)通常用 8443 和 8444 分别服务页面与框架。TCP 对端仍可能是中间代理。以会话实际入口为准，即使邀请指定了其他入口。

## 怎样读导出

用 `session_id` 关联记录。[目录](../arena/catalog/catalog.mjs)列出 239 个指纹名称或模式，其中包括 `headers.*`。具名事件分为 24 种核心事件和 17 种补充事件。另有表格保留浏览器特有的读数。下文说明可能的用途，分析器只检查其中一部分。

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `sessions.jsonl` | 服务器在同意和更新时写入 | 区分轮次、组、设备、入口和授权 | [app.mjs](../arena/src/server/app.mjs)<br>[export.mjs](../arena/src/server/export.mjs) |
| `fingerprints.jsonl` | 服务器的 `http`、`tls` 和浏览器的 `js` | 按上下文、执行环境、阶段、连接或请求比较具名读数 | [app.mjs](../arena/src/server/app.mjs)<br>[ingest.mjs](../arena/src/server/ingest.mjs) |
| `events.jsonl`<br>`extra/events_ext.jsonl` | 任务列表和任务页 | 把操作与任务步骤和结果对应起来 | [recorder.js](../arena/public/recorder.js)<br>[export.mjs](../arena/src/server/export.mjs) |
| `extra/tasks.jsonl`<br>`extra/progress.json` | 服务端判题和导出汇总 | 区分答对、做完和样本量 | [app.mjs](../arena/src/server/app.mjs)<br>[progress.mjs](../arena/src/server/progress.mjs) |
| `extra/requests.jsonl` | 服务器收到的会话请求 | 还原请求顺序和连接复用 | [ingest.mjs](../arena/src/server/ingest.mjs) |
| `extra/surface.jsonl`<br>`extra/parts/` | 各执行环境的浏览器接口快照 | 凭哈希查找大块读数 | [surface.js](../arena/public/fp/surface.js)<br>[parts.mjs](../arena/src/server/parts.mjs) |
| `extra/stream.jsonl` | 事件接口、性能、变化和采样 | 逐项检查字段与时间 | [raw.js](../arena/public/raw.js)<br>[columns.js](../arena/public/fp/columns.js) |

[说明版本 4](../arena/src/server/config.mjs)启用逐请求记录、接口快照、事件流、标记、网络原始字节和 `tcp.port_range`。旧会话恢复后仍遵循原来的限制。只用虚构任务资料。采集前先看[有意排除的内容](#有意排除的内容)。

<details>
<summary>会话字段、时钟和任务结果</summary>

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `run_id`<br>`participant_id`<br>`session_id`<br>`run_seed`<br>`reps` | 创建邀请和会话时 | 对应访问、参与者和按种子重复的任务 | [invites.mjs](../arena/src/server/invites.mjs)<br>[app.mjs](../arena/src/server/app.mjs) |
| `actor`<br>`network_note`<br>`device_class`<br>`device_class_source` | 类型、工具、版本、配置、可选机器编号和备注。设备由邀请指定或由 UA 和提示推断 | 把管理员标签和实际测量分开 | [invites.mjs](../arena/src/server/invites.mjs)<br>[app.mjs](../arena/src/server/app.mjs) |
| `started_at`<br>`client_epoch_ms`<br>`arena_version`<br>`consent_version`<br>`consent_generate` | 服务端开始时间、提交时的客户端时钟，缺失时用服务端时间。另有可选授权标志 | 对齐时间，核对允许的用途 | [app.mjs](../arena/src/server/app.mjs) |
| `shared_link`<br>`entry`<br>`entry_changed`<br>`cookies`<br>`mark`<br>`automation_traces` | 链接类型、实际线路、Cookie 支持，以及可用时的标记编号和痕迹列表 | 检查换线、回访和真人组资格 | [app.mjs](../arena/src/server/app.mjs)<br>[progress.mjs](../arena/src/server/progress.mjs) |
| `source`<br>`category`<br>`name`<br>`value`<br>`context`<br>`realm`<br>`phase`<br>`t_ms` | JS 时间原点加采样时间再减客户端起点。服务器读数用服务端经过时间 | 区分首次和后续读取，两端时钟可能有偏差 | [ingest.mjs](../arena/src/server/ingest.mjs)<br>[run.js](../arena/public/fp/run.js) |
| `task_id`<br>`kind`<br>`rep`<br>`seed`<br>`difficulty`<br>`started_ms`<br>`ended_ms`<br>`attempts`<br>`ok`<br>`checks` | 表单字段与隐藏项、搜索选择、答题、订单、滑块各轮、卡片分类或滑动、长按和缩放 | 对比相同任务，逐项核对判分 | [index.mjs](../arena/src/tasks/index.mjs)<br>[app.mjs](../arena/src/server/app.mjs) |
| `needed`<br>`kinds` | 按操作者类别和设备统计开始、完成、直连、排除、有效份数、机器数和缺口 | 用完成的访问核对每组 20 份的目标 | [progress.mjs](../arena/src/server/progress.mjs) |

</details>

## 网络与 TLS

[服务器](../arena/src/server/app.mjs) 在会话的内存集合中最多描述 24 条连接。首条记为 `main`，其余按首次观察到的请求方标记。IP 和 HTTP 的来源是 `http`，TLS、TCP 和 QUIC 是 `tls`。WebRTC 由页面读取。

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `ip.prefix`<br>`ip.scope` | 对端地址缩短为 IPv4 /24 或 IPv6 /48，另记地址范围类别 | 比较多次访问的网络路径 | [ip.mjs](../arena/src/server/ip.mjs)<br>[app.mjs](../arena/src/server/app.mjs) |
| `ip.asn`<br>`ip.as_name`<br>`ip.country` | 可选的本地网络表 | 了解网络运营方和大致国家 | [ip.mjs](../arena/src/server/ip.mjs) |
| `ip.timezone_fits_country` | 有国家信息时和页面时区对照 | 发现可能的路由或时区差异 | [app.mjs](../arena/src/server/app.mjs)<br>[ip.mjs](../arena/src/server/ip.mjs) |
| `tls.edge.negotiated`<br>`tls.edge.ciphers`<br>`tls.edge.curves` | 代理转交协议、密码套件、曲线、ALPN 和提议列表 | 对比代理收到和接受的选项 | [proxied.mjs](../arena/src/server/proxied.mjs) |
| `tls.edge.resumed`<br>`tls.edge.rtt_ms` | 代理的会话复用标志和往返时间 | 解释再次连接为何较快 | [proxied.mjs](../arena/src/server/proxied.mjs) |
| `webrtc.offer` | 本地音视频提议中的编解码器、扩展和格式参数摘要 | 比较媒体实现 | [main.js](../arena/public/fp/main.js) |
| `webrtc.candidates` | ICE 候选的类型、协议、地址前缀、遮盖的 mDNS、STUN 标志和错误 | 不拨打通话也能检查其他网络路径 | [main.js](../arena/public/fp/main.js)<br>[stun.mjs](../arena/src/server/stun.mjs) |

<details>
<summary>直连的 TLS 握手与连接时间</summary>

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `tls.ja3`<br>`tls.ja3_raw` | 客户端问候的摘要和输入串 | 比较有序提议 | [tls-parse.mjs](../arena/src/server/tls-parse.mjs) |
| `tls.ja4`<br>`tls.ja4_r`<br>`tls.ja4_ro` | JA4 及规范化和原顺序的输入 | 区分洗牌和能力变化 | [tls-parse.mjs](../arena/src/server/tls-parse.mjs) |
| `tls.record_version`<br>`tls.legacy_version`<br>`tls.supported_versions` | 记录层、兼容字段和提议版本 | 检查版本协商 | [tls-parse.mjs](../arena/src/server/tls-parse.mjs) |
| `tls.ciphers`<br>`tls.extensions`<br>`tls.extensions_sorted`<br>`tls.grease` | 有序列表、去掉 GREASE 后排序的扩展、保留值是否出现 | 比较多条连接的选项和顺序 | [tls-parse.mjs](../arena/src/server/tls-parse.mjs) |
| `tls.groups`<br>`tls.key_shares`<br>`tls.signature_algorithms` | 支持组、密钥份额的组和长度、签名列表 | 识别客户端默认设置 | [tls-parse.mjs](../arena/src/server/tls-parse.mjs) |
| `tls.alpn`<br>`tls.alps`<br>`tls.cert_compression`<br>`tls.psk_modes` | 应用协议、设置协议、证书压缩和预共享密钥模式 | 核对一起提议的协议特性 | [tls-parse.mjs](../arena/src/server/tls-parse.mjs) |
| `tls.sni`<br>`tls.ech_length`<br>`tls.session_id_length` | 是否有域名、加密问候扩展长度和会话 ID 长度 | 比较握手布局 | [tls-parse.mjs](../arena/src/server/tls-parse.mjs) |
| `tls.resumption`<br>`tls.negotiated` | 预共享密钥和票据标志、实际复用、协议、密码套件和 ALPN | 区分新握手与复用 | [tls-parse.mjs](../arena/src/server/tls-parse.mjs)<br>[net.mjs](../arena/src/server/net.mjs) |
| `tls.hello_length`<br>`tls.hello_records`<br>`tls.hello_reads`<br>`tls.timing` | 长度、记录数、套接字读取次数、接受连接到收到问候再到握手完成的毫秒数 | 解释分段与延迟 | [tls-parse.mjs](../arena/src/server/tls-parse.mjs) |
| `tls.hello_raw` | 完整客户端问候记录的 base64 编码 | 复查解析器未单列的细节 | [tls-parse.mjs](../arena/src/server/tls-parse.mjs) |

</details>

<details>
<summary>直连可选的 TCP 和 QUIC 观测</summary>

TCP 需要 Linux 的 SYN 辅助程序。直连站点可用 `Alt-Svc` 通告 UDP 端口。QUIC 需要客户端愿意尝试、证书受信任且端口可达。仅当同一地址在 60 秒内恰有一个会话收到通告，服务器才保留 Initial。监听器处理起始包和版本协商，不提供 HTTP/3 页面。

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `tcp.signature`<br>`tcp.ttl` | 按 p0f 样式整理的 SYN 特征、实测和估计初始 TTL、估计跳数 | 核对对端协议栈和路径长度 | [syn.mjs](../arena/src/server/syn.mjs)<br>[syn-accept.py](../arena/src/server/syn-accept.py) |
| `tcp.window`<br>`tcp.window_scale`<br>`tcp.mss`<br>`tcp.options` | 初始窗口、缩放、最大报文段和选项顺序 | 比较 TCP 默认值 | [syn.mjs](../arena/src/server/syn.mjs) |
| `tcp.flags`<br>`tcp.syn_length`<br>`tcp.port_range` | IP 版本、DF、ID 是否为零、ECN、DSCP、时间戳、SACK、包长和源端口区间 | 检查协议栈或中间设备配置差异 | [syn.mjs](../arena/src/server/syn.mjs) |
| `tcp.handshake_rtt_ms`<br>`tcp.syn_raw` | 内核往返时间和标明清零位置的 SYN 字节 | 检查延迟并重新解析选项 | [syn.mjs](../arena/src/server/syn.mjs)<br>[syn-accept.py](../arena/src/server/syn-accept.py) |
| `quic.initial`<br>`quic.frames` | 版本、连接 ID 和令牌长度、首包号及其长度、包数、数据报大小和帧 | 比较 UDP 连接的起始方式 | [quic.mjs](../arena/src/server/quic.mjs) |
| `quic.transport_parameters`<br>`quic.transport_parameter_order` | QUIC 问候中的值和发送顺序 | 比较传输默认值 | [quic.mjs](../arena/src/server/quic.mjs) |
| `quic.ja4`<br>`quic.ja4_r`<br>`quic.ja3` | 从问候算出的 JA4、其输入和 JA3 | 比较 TCP 与 QUIC 提议 | [quic.mjs](../arena/src/server/quic.mjs) |
| `quic.extensions_sorted`<br>`quic.ciphers`<br>`quic.groups`<br>`quic.alpn` | 去除 GREASE 后排序的扩展、套件、组和协议 | 检查客户端在 UDP 上的能力 | [quic.mjs](../arena/src/server/quic.mjs) |
| `quic.hello_length`<br>`quic.hello_raw` | 重组问候的大小和 base64 编码 | 复核握手解析 | [quic.mjs](../arena/src/server/quic.mjs) |

</details>

## HTTP

服务器会对有名称的请求头观测去重。数请求请用 `extra/requests.jsonl`。[请求探针](../arena/public/fp/run.js) 覆盖图片、字体、视频、模块、预取、XHR、信标、流和套接字等发起方式。

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `headers.order`<br>`headers.*` | 收到的名称顺序，保留的各头部逐项记录，包括用户代理、语言、客户端提示和 Sec-Fetch | 与脚本对照身份、偏好和请求环境 | [ingest.mjs](../arena/src/server/ingest.mjs) |
| `http.version` | 直连读到或代理报告的版本 | 检查协议选择 | [ingest.mjs](../arena/src/server/ingest.mjs)<br>[proxied.mjs](../arena/src/server/proxied.mjs) |
| `connection`<br>`n`<br>`stream`<br>`since_accept_ms`<br>`since_last_ms` | 连接 ID、请求序号、流 ID、距接受连接及上次请求的时间 | 查看并行加载和复用 | [ingest.mjs](../arena/src/server/ingest.mjs)<br>[app.mjs](../arena/src/server/app.mjs) |
| `version`<br>`request`<br>`context`<br>`realm`<br>`path`<br>`body_bytes` | 版本、方法、目标、模式、探针类别、发起环境、允许的路径或 `other`、声明的内容长度 | 区分提交任务与加载子资源 | [ingest.mjs](../arena/src/server/ingest.mjs) |
| `order`<br>`names`<br>`t_ms`<br>`entry` | 头部顺序摘要、首次出现的名称、经过时间和切换后的入口信息 | 还原重复顺序与入口变化 | [ingest.mjs](../arena/src/server/ingest.mjs)<br>[app.mjs](../arena/src/server/app.mjs) |

<details>
<summary>直连上的 HTTP/2</summary>

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `http2.fingerprint`<br>`http2.settings`<br>`http2.window_update` | 起始设置、窗口更新，以及结合优先级和伪头顺序的摘要 | 比较连接建立方式 | [h2-parse.mjs](../arena/src/server/h2-parse.mjs) |
| `http2.priority_frames`<br>`http2.headers_priority`<br>`http2.pseudo_header_order`<br>`http2.first_frames` | 首批帧、依赖、首个头部优先级和伪头顺序 | 比较调度和编码 | [h2-parse.mjs](../arena/src/server/h2-parse.mjs) |
| `http2.request_priority` | 已观察的流的权重、独占性、依赖类别和优先级更新 | 了解浏览器优先加载哪些资源 | [h2-parse.mjs](../arena/src/server/h2-parse.mjs) |
| `http2.raw` | 截至首个头部的起始帧字节，敏感 HPACK 值清零并注明位置 | 核对头部压缩方式 | [h2-parse.mjs](../arena/src/server/h2-parse.mjs)<br>[hpack-mask.mjs](../arena/src/server/hpack-mask.mjs) |

</details>

## 框架与工作线程

`context` 是环境种类，`realm` 是具体执行环境。可以像 [我的数据](tour.zh-CN.md#我的数据) 那样跨环境比较同一项。`phase` 区分启动和后续页面检查。探针可能返回 `null`，也可能返回错误名和短消息。部分浏览器属性区分 `(absent)` 和 `undefined`。

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `main`<br>`page` | 顶层文档及只在窗口执行的探针 | 给其他环境提供参照 | [run.js](../arena/public/fp/run.js)<br>[main.js](../arena/public/fp/main.js) |
| `iframe`<br>`new-frame` | 刚创建的空框架内快速读取 | 查看后续脚本修改前的值 | [run.js](../arena/public/fp/run.js)<br>[env.js](../arena/public/fp/env.js) |
| `same-origin`<br>`cross-origin` | 本源和另一个源加载的框架，另有服务器回显请求 | 检查来源和嵌入方式的影响 | [run.js](../arena/public/fp/run.js)<br>[frame.js](../arena/public/fp/frame.js) |
| `worker`<br>`dedicated-worker`<br>`shared-worker` | 专用、共享工作线程及其请求 | 比较没有文档对象时的读数 | [run.js](../arena/public/fp/run.js)<br>[worker.js](../arena/public/fp/worker.js) |
| `serviceworker`<br>`service-worker` | 通过消息询问已注册的服务工作线程，未拦截请求 | 核对另一种独立环境 | [run.js](../arena/public/fp/run.js)<br>[sw.js](../arena/public/sw.js) |
| `context.failed` | 读取失败或超时的简短原因 | 区分环境缺失和读数不同 | [run.js](../arena/public/fp/run.js) |

## 浏览器自述与客户端提示

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `navigator.userAgent`<br>`navigator.appVersion`<br>`navigator.platform` | 页面、框架和工作线程中的 Navigator | 对照 HTTP 声明的系统和版本 | [env.js](../arena/public/fp/env.js) |
| `navigator.vendor`<br>`navigator.product`<br>`navigator.productSub` | 厂商和兼容性字符串 | 核对同组声明是否一致 | [env.js](../arena/public/fp/env.js) |
| `navigator.oscpu`<br>`navigator.cpuClass`<br>`navigator.buildID` | 旧式系统、处理器和构建字段，视支持情况而定 | 区分浏览器家族 | [env.js](../arena/public/fp/env.js) |
| `navigator.userAgentData`<br>`navigator.userAgentData.highEntropy` | 品牌、移动标志、平台及版本、架构、位数、形态、型号、完整浏览器版本和 WoW64 | 对比提示、用户代理和请求头 | [env.js](../arena/public/fp/env.js) |
| `navigator.hardwareConcurrency`<br>`navigator.deviceMemory`<br>`navigator.maxTouchPoints` | 逻辑处理器数、自报内存和触点上限 | 核对设备声明与实测能力 | [env.js](../arena/public/fp/env.js) |
| `navigator.language`<br>`navigator.languages` | 首选语言和有序偏好 | 对照地区设置和语言请求头 | [env.js](../arena/public/fp/env.js) |
| `navigator.webdriver`<br>`navigator.onLine`<br>`navigator.cookieEnabled` | 自动化、联网和 Cookie 标志 | 解释驱动、网络和存储表现 | [env.js](../arena/public/fp/env.js) |
| `navigator.doNotTrack`<br>`navigator.globalPrivacyControl`<br>`navigator.pdfViewerEnabled` | 隐私和 PDF 查看器标志 | 核对设置和插件声明 | [env.js](../arena/public/fp/env.js) |
| `navigator.connection`<br>`navigator.battery` | 连接类型、有效类型、往返时间、下行速率及上限、省流量，另有充电、满电和时间可用标志 | 解释加载速度和供电条件 | [env.js](../arena/public/fp/env.js)<br>[main.js](../arena/public/fp/main.js) |

<details>
<summary>地区、权限、插件与媒体</summary>

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `timezone.name`<br>`timezone.offset_minutes`<br>`timezone.offsets_by_year`<br>`timezone.date_text` | 时区、当前偏移、1950 至 2026 年间六个年份的一月和七月偏移、固定日期字符串 | 检查时区规则和本地格式 | [env.js](../arena/public/fp/env.js) |
| `intl.locales`<br>`intl.calendar`<br>`intl.formatted` | 各接口解析的地区、日历、数字系统、小时制及日期和数字样例 | 对照不同接口的地区表现 | [env.js](../arena/public/fp/env.js) |
| `permissions.states`<br>`permissions.notification` | 16 项权限查询及错误，另读通知权限 | 不弹出授权框也能比较回答 | [env.js](../arena/public/fp/env.js) |
| `navigator.api_presence`<br>`navigator.keyboard_layout` | 选定设备和平台接口，键盘布局映射排序后的摘要 | 比较系统和输入能力 | [main.js](../arena/public/fp/main.js) |
| `navigator.plugins`<br>`navigator.mimeTypes` | 插件名称、文件名、类型、对象类别、刷新和一致性检查 | 核对内置处理器及对象类型 | [main.js](../arena/public/fp/main.js) |
| `media.devices`<br>`media.speech_voices` | 按类别数设备、是否有标签、组数，另有语音总数、本地数量、名称与语言摘要、默认语言 | 了解硬件和语音支持 | [main.js](../arena/public/fp/main.js) |
| `media.can_play`<br>`media.source_types`<br>`media.recorder` | 播放回答、支持的媒体源和录制格式 | 选择兼容格式 | [main.js](../arena/public/fp/main.js) |
| `media.decoding`<br>`media.drm` | H.264、HEVC 和 AV1 的支持、流畅度、能效及密钥系统访问检查 | 核对声明的播放能力 | [main.js](../arena/public/fp/main.js) |

</details>

## 屏幕与引擎

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `screen.width`<br>`screen.height`<br>`screen.availWidth`<br>`screen.availHeight` | 屏幕全部和可用尺寸 | 对照桌面可用区域与视口 | [env.js](../arena/public/fp/env.js) |
| `screen.colorDepth`<br>`screen.pixelDepth`<br>`window.devicePixelRatio` | 自报色深、像素深度和像素比 | 核对渲染比例 | [env.js](../arena/public/fp/env.js) |
| `screen.orientation`<br>`screen.avail_offset`<br>`screen.frame`<br>`screen.isExtended` | 方向与角度、偏移、边距和扩展显示标志 | 解释旋转或多屏幕情况 | [main.js](../arena/public/fp/main.js) |
| `window.size`<br>`window.visualViewport`<br>`window.scrollbar_width` | 窗口内外及客户区尺寸、位置、可视视口大小和缩放、滚动条宽度 | 比较缩放和窗口几何 | [main.js](../arena/public/fp/main.js) |
| `media.queries`<br>`media.queries_more` | CSS 查询色彩、动态范围、指针、悬停、辅助偏好、显示、刷新、方向、比例、网格、脚本、溢出和设备姿态 | 选择布局和交互方式 | [main.js](../arena/public/fp/main.js) |
| `media.screen_agrees`<br>`media.stylesheet_agrees`<br>`touch.support` | 对照媒体查询、尺寸与实际样式，另读触点上限、事件和处理器支持 | 核对布局与脚本是否一致 | [main.js](../arena/public/fp/main.js) |

<details>
<summary>JavaScript、CSS、平台和页面检查</summary>

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `js.math`<br>`js.math_hash`<br>`js.nan_sign` | 固定运算、更多运算的摘要和 NaN 的一个字节 | 比较数值行为 | [env.js](../arena/public/fp/env.js) |
| `js.eval_length`<br>`js.features`<br>`js.global_count` | eval 源码长度、功能摘要和全局属性数量 | 比较引擎代际 | [env.js](../arena/public/fp/env.js) |
| `js.error_messages`<br>`js.error_stack`<br>`js.stack_depth` | 固定非法操作、栈行数和取整的递归深度 | 比较异常表现 | [env.js](../arena/public/fp/env.js)<br>[main.js](../arena/public/fp/main.js) |
| `js.clock_step_ms`<br>`js.cross_origin_isolated` | 最小实测正时间步长与跨源隔离标志 | 解释时钟精度 | [env.js](../arena/public/fp/env.js) |
| `window.vendor_flavors`<br>`window.api_presence`<br>`window.key_hash`<br>`html.element_keys` | 厂商标记、选定接口、窗口和元素的键摘要 | 比较浏览器暴露的功能 | [main.js](../arena/public/fp/main.js) |
| `css.system_colors`<br>`css.features`<br>`css.property_count`<br>`css.property_hash` | 计算后的系统颜色、支持的规则、属性数及摘要 | 检查系统主题和样式引擎 | [main.js](../arena/public/fp/main.js) |
| `platform.apple`<br>`page.hidden_by_filters` | 支付能力、私密点击支持、广告或同意提示及社交类名的测试元素是否隐藏 | 解释平台和内容过滤影响 | [main.js](../arena/public/fp/main.js) |

</details>

## 图形

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `webgl.available`<br>`webgl2.available` | 分别创建两版画布上下文 | 确认可用渲染路径 | [main.js](../arena/public/fp/main.js) |
| `webgl.unmasked_vendor`<br>`webgl.unmasked_renderer`<br>`webgl2.unmasked_vendor`<br>`webgl2.unmasked_renderer` | 可用时读调试扩展 | 比较显卡与渲染器声明 | [main.js](../arena/public/fp/main.js) |
| `webgl.parameters`<br>`webgl2.parameters`<br>`webgl.extensions`<br>`webgl2.extensions` | 实现字符串、限制和扩展列表 | 检查支持的功能组合 | [main.js](../arena/public/fp/main.js) |
| `webgl.context_attributes`<br>`webgl2.context_attributes`<br>`webgl.shader_precision`<br>`webgl2.shader_precision` | 上下文默认值、顶点和片元着色精度 | 比较着色器行为 | [main.js](../arena/public/fp/main.js) |
| `webgl.anisotropy`<br>`webgl2.anisotropy`<br>`webgl.render_hash`<br>`webgl2.render_hash` | 各向异性过滤上限、绘制三角形的摘要 | 对照输出与声明的能力 | [main.js](../arena/public/fp/main.js) |
| `webgl.offscreen`<br>`webgpu.adapter` | 离屏渲染器、限制和扩展摘要，WebGPU 适配器信息、回退标志、功能摘要、纹理和缓冲区上限 | 跨环境比较图形路径 | [env.js](../arena/public/fp/env.js) |
| `canvas.image`<br>`canvas.pixels`<br>`canvas.offscreen_hash` | 固定图形、编码长度、图像与像素摘要、重复稳定性和离屏摘要 | 比较编码和栅格化 | [main.js](../arena/public/fp/main.js)<br>[env.js](../arena/public/fp/env.js) |
| `canvas.flat_fill_errors`<br>`canvas.data_url_agrees` | 纯色填充错误像素数、读回再写入后的编码是否一致 | 发现读取过程中的变化 | [main.js](../arena/public/fp/main.js) |
| `canvas.text_metrics`<br>`canvas.winding`<br>`canvas.formats` | 文字边界、奇偶填充、WebP、JPEG 和 AVIF 编码测试 | 核对文字、路径和图像支持 | [main.js](../arena/public/fp/main.js) |

## 音频

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `audio.fingerprint` | 三次离线振荡器和压缩器渲染，采样和、压缩量、声道复制差异及稳定性 | 比较重复渲染 | [main.js](../arena/public/fp/main.js) |
| `audio.silence_errors`<br>`audio.node_defaults` | 零增益时的非零采样和节点默认值摘要 | 检查静音与实现默认值 | [main.js](../arena/public/fp/main.js) |
| `audio.context` | 采样率、基础和输出延迟、声道上限和状态 | 解释播放条件 | [main.js](../arena/public/fp/main.js) |

## 字体与布局

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `fonts.by_canvas`<br>`fonts.by_layout`<br>`fonts.check_api` | 固定列表分别在画布和 DOM 中对照三种后备字体，另记字体检查数量和矛盾项 | 核对声明和实测的可用性 | [main.js](../arena/public/fp/main.js) |
| `fonts.preferences`<br>`fonts.system`<br>`fonts.offscreen_widths` | 通用字体族宽度、计算后的系统字体和离屏文字测量 | 比较后备字体和平台默认值 | [main.js](../arena/public/fp/main.js)<br>[env.js](../arena/public/fp/env.js) |
| `layout.emoji_rects`<br>`layout.rects`<br>`svg.text_rects` | 表情、定位元素和 SVG 文字的边界 | 比较字形和小数布局 | [main.js](../arena/public/fp/main.js) |

## 自动化痕迹

短检查会在任务页重复。[进度统计](../arena/src/server/progress.mjs) 会标出出现以下情况的真人访问，包括 webdriver 为真、主页面触发调用栈格式化、出现已知自动化名称或无头用户代理。打开开发者工具也可能触发检查器读数。报告另有 [判定规则](architecture.zh-CN.md#怎样判断差异)。

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `automation.webdriver`<br>`automation.inspector` | webdriver 值、所在位置和可枚举性，打印错误时的栈格式化、名称和栈读取次数 | 检查驱动或调试客户端痕迹 | [automation.js](../arena/public/fp/automation.js)<br>[env.js](../arena/public/fp/env.js) |
| `automation.globals`<br>`automation.document_marks` | 已知和额外的全局名称、文档键、HTML 属性和带标记的元素数 | 发现新增脚本绑定或标注 | [automation.js](../arena/public/fp/automation.js) |
| `automation.focus`<br>`automation.page_uncovered` | 焦点、可见性、用户激活、活动元素和遮挡测试 | 检查操作时页面是否可见 | [automation.js](../arena/public/fp/automation.js) |
| `automation.window_shape`<br>`automation.frame_rhythm` | 窗口与屏幕的关系、边距、帧数、间隔中位数和最大值 | 解释异常尺寸或绘制间隔 | [automation.js](../arena/public/fp/automation.js) |

<details>
<summary>额外的启动检查和函数对比</summary>

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `automation.policy_holds`<br>`automation.timer_clamp_ms` | 策略是否阻止内联样式、连续零延时定时器的平均耗时 | 检查策略执行和调度 | [automation.js](../arena/public/fp/automation.js) |
| `automation.chrome_object`<br>`automation.headless_hints` | Chrome 对象键、形态及顺序，用户代理标记、缺少插件或语言等标志 | 对照功能和浏览器模式 | [automation.js](../arena/public/fp/automation.js) |
| `automation.notification_conflict`<br>`automation.empty_hints` | 两种通知权限回答和空的高熵字段列表 | 检查设置是否一致 | [automation.js](../arena/public/fp/automation.js) |
| `automation.stack_format`<br>`automation.engine_oddities` | 栈上限和钩子、绑定函数实现、进程与引擎检查 | 解释报错和不同运行环境 | [automation.js](../arena/public/fp/automation.js) |
| `lies.navigator_getters` | 不同环境的浏览器对象类别、自有属性、函数名称、原型和源码 | 核对访问器是否因环境而异 | [env.js](../arena/public/fp/env.js) |
| `lies.findings`<br>`lies.checked` | 被测函数数量及原生文本、名称、键、原型、构造、代理、错误和栈的异常项 | 定位行为发生变化的函数 | [lies.js](../arena/public/fp/lies.js) |
| `lies.own_properties`<br>`lies.navigator_prototype` | 浏览器、屏幕和文档对象的自有键，与新框架对比原型 | 寻找位置异常的属性 | [lies.js](../arena/public/fp/lies.js) |
| `lies.other_realm_reads`<br>`lies.frame_window`<br>`lies.wrong_receiver_messages` | 通过新框架读取、核对窗口身份并比较错误接收者触发的消息 | 检查两种视角是否相符 | [lies.js](../arena/public/fp/lies.js) |

</details>

<details>
<summary>访问过程中的变化</summary>

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `injected` | 扩展事件记录额外的顶层节点、标签、ID、位置和层叠顺序，或异常属性名 | 解释覆盖层或文档变化 | [recorder.js](../arena/public/recorder.js) |
| `change/member` | 流中记录成员、取值器、设值器或值的变化、原因、类别、是否恢复、键数、参数数、读取的数值、布尔值或长度及输入框焦点 | 发现输入时的短暂变化 | [watch.js](../arena/public/fp/watch.js) |
| `change/viewport` | 当前和原始读取器给出的尺寸、偏移、页面位置、缩放，另有窗口内尺寸、客户区高度、触发原因和可信标志 | 解释缩放或键盘遮挡 | [watch.js](../arena/public/fp/watch.js) |
| `change/cost` | 初始耗时、检查次数、忙碌及最长时间、观察成员数 | 估算观察本身的开销 | [watch.js](../arena/public/fp/watch.js) |

</details>

## 存储标记

第 4 版同意下，页面先查找本站标记，再写入新标记。沿用最新有效标记的 ID。换会话时访问计数递增。隐私模式、不同端口或清理都可能影响结果。详见 [保留时间](architecture.zh-CN.md#存放位置与保留时间)。

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `storage.estimate`<br>`storage.persisted` | 报告的配额和持久化状态 | 按环境核对存储策略 | [env.js](../arena/public/fp/env.js) |
| `storage.localStorage`<br>`storage.sessionStorage`<br>`storage.cookie_write` | 临时写入、读回和删除 | 检查存储能否实际使用 | [main.js](../arena/public/fp/main.js) |
| `storage.indexedDB`<br>`storage.opfs` | 打开并删除测试库、请求源私有文件目录 | 检查 Cookie 之外的存储访问 | [main.js](../arena/public/fp/main.js) |
| `marks.found`<br>`marks.left` | ID 与访问次数，各位置是否匹配、年龄秒数、之前的访问序号、是否本次会话、存在、缺失或错误，随后记录写入结果 | 查看残留位置和写入结果 | [marks.js](../arena/public/fp/marks.js) |
| `cookie`<br>`localStorage`<br>`sessionStorage`<br>`indexedDB` | Cookie、源存储、标签页和数据库中的本站标记，含 ID、访问次数、会话和时间 | 对比不同存储的寿命 | [marks.js](../arena/public/fp/marks.js) |
| `cacheStorage`<br>`privateFiles`<br>`serviceWorker`<br>`httpCache` | 缓存存储条目、私有文件、服务工作线程仅查注册状态、由 Cookie 生成的 HTTP 缓存响应 | 检查局部清理或存储丢失 | [marks.js](../arena/public/fp/marks.js)<br>[app.mjs](../arena/src/server/app.mjs) |

## 接口快照

`extra/surface.jsonl` 的 `parts` 映射按摘要指向压缩的 JSON 块。[快照代码](../arena/public/fp/surface.js) 遍历浏览器暴露的内容，有深度、对象数和列表长度限制。下表给出查找键。新空框架只快速读取，省略耗时较长的引擎、权限、存储、检查器和 WebGPU 具名检查。采集失败可能没有对应快照。

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `shape/A-F`<br>`shape/G-N`<br>`shape/O-Z`<br>`shape/window` | 按路径分组的全局对象、键序、原型、描述符标志、函数参数数、常量和最多 400 字符的异常函数源码片段 | 无法请求具体值时也能比较接口 | [surface.js](../arena/public/fp/surface.js) |
| `values/window`<br>`values/document`<br>`values/moment` | 实时取值器、静态和时变值，带类型、长度或异常标记 | 区分固定属性和变化状态 | [surface.js](../arena/public/fp/surface.js) |
| `made/objects`<br>`made/elements` | 用测试参数构造的对象、错误、HTML、SVG 和 MathML 元素默认属性 | 比较默认值，包括页面没使用的元素 | [surface.js](../arena/public/fp/surface.js) |
| `drift`<br>`events`<br>`by-new-frame` | 前后不同的两次回答、主页面监听表，以及借新框架读取主页面函数的独立阶段 | 发现变化并检查覆盖情况 | [surface.js](../arena/public/fp/surface.js)<br>[run.js](../arena/public/fp/run.js) |

<details>
<summary>各类调用块中可能有哪些回答</summary>

完整方法表在 [surface.js](../arena/public/fp/surface.js) 的 `CALLS` 中。下表逐类归纳。简短的具名观测在这里可能有更详细的对应记录。例如键盘布局摘要和布局映射是两份记录。

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `calls/answers` | 文档焦点、存储访问、动画、根节点、命令和事件支持、功能策略、导航与历史、待处理输入、墨迹和窗口控件 | 比较页面能力与限制 | [surface.js](../arena/public/fp/surface.js) |
| `calls/answers` | 提示、权限、键盘映射、锁、电池、关联应用、托管配置、手柄、Java、分享、蓝牙、HID 和 USB 数量、XR 及联系人属性 | 检查可用平台功能 | [surface.js](../arena/public/fp/surface.js) |
| `calls/answers` | 设备类别、标签和 ID 长度、约束、语音列表、语音和语言模型可用性、媒体编解码、DRM、RTP、WebCodecs、媒体源和录制 | 比较软硬件媒体路径 | [surface.js](../arena/public/fp/surface.js) |
| `calls/answers` | 验证器、数字凭证和支付能力、剪贴板格式、算法支持、UUID 长度、可信类型、HTML、样式、Chrome 函数、国际化、原子操作和 WebAssembly | 比较支持的操作 | [surface.js](../arena/public/fp/surface.js) |
| `calls/moment` | 含资源的性能条目、旧版 Chrome 计时、服务工作线程注册、配额、用量、存储桶、数据库、缓存和 Cookie 的数量 | 解释读取时的状态 | [surface.js](../arena/public/fp/surface.js) |
| `calls/gpu`<br>`calls/measured` | WebGL 限制、WebGPU 格式和适配器，固定数学、日期、地区样例、字体与正文宽度、本地字体测试和样式名 | 比较实测限制、格式和布局 | [surface.js](../arena/public/fp/surface.js) |

</details>

## 计时

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `performance.memory`<br>`performance.navigation_timing` | 脚本堆上限、导航类型、交付方式、协议、连接、TLS、请求和文档处理耗时 | 区分网络延迟和页面准备时间 | [main.js](../arena/public/fp/main.js) |
| `performance/*`<br>`script/longanimationframe` | 性能观察器支持的绘制、偏移、阈值 16 毫秒的事件计时和长帧等，脚本行关联原条目并区分本站、扩展、其他或无来源 | 定位操作前后的延迟 | [raw.js](../arena/public/raw.js) |

性能观察器跳过 `mark`、`measure` 和 `resource`。快照仍可能包含性能条目。流中的类型名会去掉条目类型里的连字符。

<details>
<summary>任务列表页上的计时采样</summary>

第一轮在每部分开始前检查三秒预算。单项可能超出预算。再回到列表时可以补充采样。注意轮次、迭代序号和工作名称。运行慢或中断时，可能只有部分记录。

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `sample/frame`<br>`sample/timer` | 动画帧时间戳和回调时刻、0 到 50 毫秒的请求等待及实际延迟 | 测量帧迟到和定时器下限 | [timing.js](../arena/public/fp/timing.js)<br>[run.js](../arena/public/fp/run.js) |
| `sample/loop`<br>`sample/idle` | 消息通道耗时、空闲回调延迟和剩余时间 | 估计事件循环压力 | [timing.js](../arena/public/fp/timing.js) |
| `sample/clock`<br>`sample/clocks` | 性能时钟的步长及与日期时钟的差距 | 比较分辨率与时钟一致性 | [timing.js](../arena/public/fp/timing.js) |
| `sample/script` | 整数、浮点、三角函数、排序、文本、JSON、对象、布局和三种规模的内存遍历（32 KiB、512 KiB、4 MiB） | 比较固定操作的开销 | [timing.js](../arena/public/fp/timing.js) |
| `sample/wasm`<br>`sample/graphics` | 创建 WebAssembly、整数、浮点和内存操作，图形程序、边长 32 和 256 像素的绘制、可选的 GPU 计时、纹理上传和读回 | 比较计算和渲染耗时 | [timing.js](../arena/public/fp/timing.js) |
| `sample/worker`<br>`sample/sound` | 工作线程启动、时钟步长和消息，离线音频渲染、上下文创建、基础和输出延迟及时钟时间戳 | 比较各子系统的调度 | [timing.js](../arena/public/fp/timing.js) |
| `sample/cost` | 各部分总时长、忙碌时间、步数、最长一步和失败标志 | 核对探针开销及结果缺失 | [timing.js](../arena/public/fp/timing.js) |

</details>

## 事件记录

以下具名事件默认写入 `events.jsonl`，标为 **扩展** 的写入 `extra/events_ext.jsonl`。第 4 版同意下还有并行的事件流。时间戳按客户端时钟计算，单位为会话开始后的毫秒数。

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `page`<br>`pagehide` | **扩展** · 加载时的导航和协议、可见性、焦点、丢弃标志、激活时间和时间原点，离开时另有标记 | 还原页面边界 | [recorder.js](../arena/public/recorder.js) |
| `page_load`<br>`page`<br>`task_id`<br>`seq`<br>`page_seq` | 加载 ID、路径和任务，导出时两类事件按时间合并排序，同一时刻另行排序，保留页内序号 | 区分重新加载并按顺序配对事件 | [export.mjs](../arena/src/server/export.mjs)<br>[recorder.js](../arena/public/recorder.js) |
| `type`<br>`trusted`<br>`target`<br>`lag_ms`<br>`since_reveal_ms` | 事件名、浏览器给 DOM 事件的可信标志、元素 ID 或路径、监听延迟及容器出现后时长 | 检查分发和反应时间。页面自记标记会自行设为真 | [recorder.js](../arena/public/recorder.js) |
| `caller` | 不可信事件和部分焦点、输入事件的调用栈类别，包括 Playwright、Puppeteer、Pyppeteer、Selenium、扩展、页面、匿名或无 | 判断事件的可能来源 | [recorder.js](../arena/public/recorder.js) |
| `reveal`<br>`step`<br>`section`<br>`result` | **扩展** · 显示目标、步骤、索引、尝试、数量、滑块释放值、放下状态、段落 ID、可见比例、是否相交和答题结果 | 把动作与提示和评分关联起来 | [tasks/](../arena/public/tasks/)<br>[recorder.js](../arena/public/recorder.js) |

<details>
<summary>extra/stream.jsonl 中随浏览器变化的事件表</summary>

[raw.js](../arena/public/raw.js) 通过窗口、节点事件处理器和 `performance.eventCounts` 发现事件名。具体集合取决于浏览器。查某次访问时，`events` 快照列出监听范围，流中记录实际触发的事件。已监听的事件可能没有记录行。

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `type`<br>`on`<br>`interface`<br>`batch`<br>`n`<br>`cols` | 每次加载的类型、监听目标、浏览器接口、批次、行数和编码列 | 按接口解码事件表 | [raw.js](../arena/public/raw.js)<br>[columns.js](../arena/public/fp/columns.js) |
| `#`<br>`t`<br>`lag`<br>`trusted`<br>`latches`<br>`own_message` | 序号、时间、延迟、可信标志、大写锁、数字锁、滚动锁、AltGraph 位及本站消息标志 | 对齐记录并解释修饰键状态 | [raw.js](../arena/public/raw.js) |
| `*.length`<br>`*@`<br>`*.given` | 取值器字段保留数字、布尔值、允许的词、节点路径、长度、存在标志和一层嵌套。部分派生字段来自具名记录器 | 保留不同浏览器版本的接口细节 | [raw.js](../arena/public/raw.js)<br>[ingest.mjs](../arena/src/server/ingest.mjs) |
| `DOMContentLoaded`<br>`focusin`<br>`focusout`<br>`compositionstart`<br>`compositionupdate`<br>`compositionend`<br>`textInput` | 另行监听无法从属性发现的事件。在文档上捕获鼠标和指针的进出 | 补足无法枚举的事件和边界变化 | [raw.js](../arena/public/raw.js)<br>[exclusions.js](../arena/public/fp/exclusions.js) |
| `screen`<br>`visualViewport`<br>`navigator.connection`<br>`getBattery()`<br>`matchMedia` | 沿取值器发现的其他事件目标，以及电池、深色主题和像素比监听器 | 观察设备条件变化 | [raw.js](../arena/public/raw.js) |
| `*/coalesced`<br>`*/predicted`<br>`*/touch`<br>`of` | 按父事件序号关联的合并采样、预测点和变化触点 | 区分预测与实测输入 | [raw.js](../arena/public/raw.js) |

</details>

## 指针

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `mousemove`<br>`mousedown`<br>`mouseup` | 视口和屏幕坐标、位移、按键及位掩码、细节、修饰键、指针类型和触摸来源 | 还原路径与按住时间 | [recorder.js](../arena/public/recorder.js) |
| `click`<br>`dblclick`<br>`contextmenu` | 单击、双击和上下文菜单的鼠标字段同上 | 把操作与按下及目标配对 | [recorder.js](../arena/public/recorder.js) |
| `pointerdown`<br>`pointerup`<br>`pointercancel` | 鼠标字段加类型、压力、宽高、倾斜角和主指针标志。取消为 **扩展** | 比较各输入设备的接触形状 | [recorder.js](../arena/public/recorder.js) |
| `pointermove`<br>`pointerrawupdate`<br>`coalesced`<br>`points` | 指针移动提供合并数量，具名鼠标或触摸移动每次最多保存 64 组匹配的横纵坐标与相对时间。原始更新只在 `/start` 监听 | 还原两次分发之间的短动作 | [recorder.js](../arena/public/recorder.js)<br>[raw.js](../arena/public/raw.js) |
| `dragstart` | **扩展** · 开始拖动时的视口坐标 | 定位拖动起点 | [recorder.js](../arena/public/recorder.js) |

## 按键

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `keydown`<br>`keyup` | 配对按键编号、类别、重复、输入法、位置、修饰键位、是否有代码和键名 | 测量按住时间、重叠和间隔 | [recorder.js](../arena/public/recorder.js) |
| `beforeinput`<br>`input` | 输入类型、组字状态、插入长度及可得的输入后字段长度 | 了解文字进入字段的方式 | [recorder.js](../arena/public/recorder.js) |
| `compositionstart`<br>`compositionend`<br>`paste` | 组字边界、最终插入长度和粘贴纯文本的长度 | 解释按键与字数不一一对应的输入 | [recorder.js](../arena/public/recorder.js) |
| `change`<br>`copy`<br>`cut`<br>`selectionchange` | **扩展** · 变化时的控件类别和内容长度、复制及剪切动作。有选择变化时每五秒记变化次数和当前选区长度 | 识别编辑和选择操作 | [recorder.js](../arena/public/recorder.js) |

八类分别为 `letter`、`digit`、`space`、`backspace`（含 Delete）、`enter`、`modifier`、`nav`、`other`。修饰键位为 Shift 1、Control 2、Alt 4、Meta 8。

## 触摸

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `touchstart`<br>`touchmove`<br>`touchend`<br>`touchcancel` | 逐个变化触点的 ID、类型、当前数量、视口和屏幕坐标、压力、半径、旋转角、能否取消及合并移动点。取消为 **扩展** | 区分点按、滑动和多指手势 | [recorder.js](../arena/public/recorder.js) |
| `motion`<br>`devicemotion` | **扩展** · 有样本时每秒统计数量、含重力加速度和旋转速率大小的均值与标准差。设备事件也可进入流 | 对照手机运动与触摸 | [recorder.js](../arena/public/recorder.js)<br>[raw.js](../arena/public/raw.js) |

## 滚动

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `wheel` | 视口位置、水平和垂直增量、单位、旧式垂直增量和修饰键 | 比较滚轮步幅和节奏 | [recorder.js](../arena/public/recorder.js) |
| `scroll`<br>`scrollend` | 页面或元素的双轴滚动位置。结束为 **扩展** | 对照操作和实际位移 | [recorder.js](../arena/public/recorder.js)<br>[raw.js](../arena/public/raw.js) |

## 焦点

| 观测项 | 从哪里读 | 网站为什么看 | 代码 |
|---|---|---|---|
| `focus`<br>`blur`<br>`visibilitychange`<br>`resize` | 文档焦点、失焦时的关联目标、可见状态及调整后的窗口内宽高 | 解释暂停、窗口切换和布局变化 | [recorder.js](../arena/public/recorder.js) |
| `frames` | **扩展** · 每五秒统计帧间隔数、中位数、第 95 百分位和最大值，并记可见性、焦点和用户激活 | 发现后台限速或页面停顿 | [recorder.js](../arena/public/recorder.js) |

没有其他记录活动超过两分钟时，记录器暂停 `frames` 和 `motion` 汇总。

## 有意排除的内容

[exclusions.js](../arena/public/fp/exclusions.js) 集中列出站点不记录什么、为什么不记录。页面读取时照它执行，服务器写入时也照它执行。[完整性测试](../arena/test/e2e/completeness.test.mjs)拿这份清单和已安装的浏览器对比，既没有记录、也没有写进清单的接口会让测试失败。

| 原因 | 不记录的内容 |
|---|---|
| 输入或复制的内容 | 输入的文字、选中的内容、剪贴板，以及可能含有它们的页面文本。只保留长度和按键类别。 |
| 地址或密钥 | 完整地址、Cookie 内容、会话密钥和能找到某个人的链接。只保留 Cookie 的个数。 |
| 需要先问人 | 位置、摄像头、麦克风、通知、付款、蓝牙、USB 等设备。站点从不弹出询问。 |
| 会改变页面 | `unload` 和 `beforeunload` 监听器，因为光是监听就会改变页面的行为。 |
| 没有信息量 | 规范写死的值，以及只描述本页面自己生成内容的对象。 |
| 不在研究范围 | 属于兴趣广告的调用。 |
