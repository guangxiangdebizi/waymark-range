[English](design.md)

# 靶场网站（采集端）设计

本文介绍浏览器和行为特征目录、网络入口、数据存储、参与说明、任务与实验对照。另见[操作指南](README.zh-CN.md)和[数据契约](CONTRACT.zh-CN.md)。

## 1. 概要

站点回答一个问题：一个普通网站能从访问者那里拿到什么。受邀者或我们自己的 agent 点开邀请链接，看完说明并同意后，站点才开始记录，然后引导他做一组小任务。数据导出成契约里的三个 JSONL，供分析端读取。

在闭环里的位置：靶场采集 → 检测器区分真人和各种 agent → 看哪些特征起了作用 → 改 Waymark → 换新题目重新采集。它借的是 GAN 的思路，不是一个能端到端训练的 GAN：浏览器不可微，检测器的梯度传不回 Waymark，传回来的是“哪个特征暴露了我们”的排序。

## 2. 特征目录

表由 `catalog/catalog.mjs` 生成。端到端测试双向核对：采到的每个名称都在表里，表里的每一项都真的采到。

指纹类中，标准环境能读到的项会在 7 个环境里各读一遍：主页面、刚建好的空 iframe、同源 iframe、跨域 iframe、专用 worker、共享 worker、service worker。契约的 `context` 只有四个值，具体是哪个环境写在新增的 `realm` 字段里。

<!-- catalog:start -->
### 指纹类（写入 `fingerprints.jsonl`，共 239 个名称）

| 名称 | 类别 | 怎么采 | 能暴露什么 | 出处 |
|---|---|---|---|---|
| `headers.order` | headers | 按到达顺序记录每个请求的头名（h2 含伪头），按请求类型分别记 | 头顺序由网络栈决定，HTTP 库或改写请求的代理会不同 | TrackMe（tls.peet.ws）源码；CreepJS 源码 |
| `headers.*` | headers | 逐个记录头的值；Cookie 只记个数，Referer 去掉路径里的 token，IP 截断 | UA、Accept-Language、Client Hints、Sec-Fetch 与 JS 读到的不一致；自动化工具漏改子资源或 worker 请求 | TrackMe（tls.peet.ws）源码；Waymark 源码 |
| `http.version` | headers | 服务端协商结果 | 自称新版 Chrome 却只用 HTTP/1.1 | TrackMe（tls.peet.ws）源码 |
| `http2.request_priority` | other | 读每个请求的 HEADERS 优先级和 PRIORITY_UPDATE（仅当直连入口且为 HTTP/2） | Chrome 给文档、脚本、图片、worker 的权重各不相同；HTTP 库对所有请求给同一个值 | TrackMe（tls.peet.ws）源码；自拟 |
| `http2.fingerprint` `http2.settings` `http2.window_update` `http2.priority_frames` `http2.headers_priority` `http2.pseudo_header_order` `http2.first_frames` | other | 自己终止 TLS 后直接解析客户端首批 HTTP/2 帧 | 每种 HTTP/2 实现的 SETTINGS、窗口、优先级、伪头顺序都固定；与 UA 声称的浏览器对不上就暴露 | TrackMe（tls.peet.ws）源码；BrowserLeaks 测试页目录 |
| `tls.hello_raw` `http2.raw` | tls | 收到的原始字节（base64）：整个 ClientHello；HTTP/2 从第一帧到第一个请求。请求头里路径、Cookie 等的内容涂成零，`blanked` 写着位置；http2.raw 归 other 类 | 以后想到新算法时不用重采；HPACK 的写法（哪些头查表、哪些压缩、哪些要求记住）也是网络库的特征 | 自拟 |
| `tls.ja3` `tls.ja3_raw` `tls.ja4` `tls.ja4_r` `tls.ja4_ro` | tls | 解析原始 ClientHello 计算 | TLS 库的身份。Chrome 会打乱扩展顺序，所以 JA3 每次不同，JA4 稳定 | FoxIO JA4 规范；TrackMe（tls.peet.ws）源码；AgentShield 论文与源码 |
| `tls.ciphers` `tls.extensions` `tls.extensions_sorted` `tls.groups` `tls.key_shares` `tls.signature_algorithms` `tls.supported_versions` `tls.alpn` `tls.alps` `tls.cert_compression` `tls.psk_modes` `tls.grease` `tls.ech_length` `tls.sni` `tls.session_id_length` `tls.record_version` `tls.legacy_version` | tls | ClientHello 逐字段，保留原顺序，GREASE 标出 | 比哈希更细：版本差异、后量子密钥、GREASE 缺失、ECH 有无 | TrackMe（tls.peet.ws）源码；BrowserLeaks 测试页目录 |
| `tls.edge.negotiated` `tls.edge.ciphers` `tls.edge.curves` `tls.edge.resumed` `tls.edge.rtt_ms` | tls | 只在站点放在 nginx 后面时有：nginx 报告的握手结果（仅当站点放在 nginx 后面） | 套件和曲线的清单能看出 TLS 库，但没有扩展顺序，算不出 JA3/JA4 | 自拟 |
| `tls.hello_length` `tls.hello_records` `tls.hello_reads` `tls.resumption` `tls.negotiated` `tls.timing` | tls | 连接层计量 | 分片方式、会话复用，以及 TCP 到 TLS 的往返时间；代理会拉大时间差 | TrackMe（tls.peet.ws）源码；自拟 |
| `tcp.signature` `tcp.ttl` `tcp.window` `tcp.window_scale` `tcp.mss` `tcp.options` `tcp.flags` `tcp.syn_length` | other | 内核替监听端口保存的 SYN 包（TCP_SAVE_SYN），不抓包、不要特权；source 记为 tls（仅当直连入口、Linux、有 python3） | 由操作系统而不是浏览器决定：自称 Windows 却是 Linux 的 SYN；经过代理时看到的是代理那台机器 | p0f v3 签名格式；TrackMe（tls.peet.ws）源码 |
| `tcp.syn_raw` `tcp.port_range` | other | SYN 包的原始字节；地址、端口、校验和、序号和时间戳数值涂成零。端口只记属于哪个系统范围（仅当直连入口、Linux、有 python3） | 同上；系统从哪个范围取端口 | p0f v3 签名格式；自拟 |
| `tcp.handshake_rtt_ms` | other | accept 时内核测得的往返时间（TCP_INFO）（仅当直连入口、Linux、有 python3） | 与 tls.timing 里的 TLS 往返比：代理在近处接了 TCP、在远处做 TLS 时，两者差很多 | TrackMe（tls.peet.ws）源码；自拟 |
| `quic.ja4` `quic.ja4_r` `quic.ja3` `quic.initial` `quic.frames` `quic.transport_parameters` `quic.transport_parameter_order` `quic.extensions_sorted` `quic.ciphers` `quic.groups` `quic.alpn` `quic.hello_length` `quic.hello_raw` | tls | 用 Alt-Svc 请浏览器试 QUIC，解密首批 Initial 包后回“版本不支持”，浏览器随即退回 HTTP/2（仅当直连入口、受信任的证书、UDP 可达） | HTTP/3 栈的身份：传输参数和 ClientHello；代理多半不转 UDP，于是一个包也没有 | QUIC 的 RFC 9000/9001；FoxIO JA4 规范 |
| `ip.prefix` `ip.scope` `ip.asn` `ip.as_name` `ip.country` | other | 取连接地址，先查离线 ASN 表再截成 /24 或 /48 | 机房 ASN、代理出口；同一前缀下多个“设备” | BrowserLeaks 测试页目录；AgentShield 论文与源码 |
| `ip.timezone_fits_country` | timezone | 页面时区与 IP 国家的时区列表比对（仅当配置了 ASN 表） | 挂了代理但时区没跟着变 | BrowserLeaks 测试页目录；Waymark 源码 |
| `navigator.userAgent` `navigator.appVersion` `navigator.platform` `navigator.vendor` `navigator.product` `navigator.productSub` `navigator.oscpu` `navigator.cpuClass` `navigator.buildID` | navigator | 7 个环境里各读一遍 | 自称的系统和浏览器；各环境不一致说明只改了主页面 | FingerprintJS 源码；CreepJS 源码 |
| `navigator.hardwareConcurrency` `navigator.deviceMemory` `navigator.maxTouchPoints` | navigator | 同上 | 机器档次；云主机常见 2 核；手机 UA 却没有触点 | FingerprintJS 源码；CreepJS 源码 |
| `navigator.language` `navigator.languages` | navigator | 同上 | 与 Accept-Language、时区、IP 国家不一致 | FingerprintJS 源码；BotD 源码 |
| `navigator.webdriver` `navigator.onLine` `navigator.cookieEnabled` `navigator.doNotTrack` `navigator.globalPrivacyControl` `navigator.pdfViewerEnabled` | navigator | 同上；区分“不存在”和 undefined | webdriver 为真即自动化；属性不该存在却存在，或反过来 | BotD 源码；CreepJS 源码 |
| `navigator.userAgentData` `navigator.userAgentData.highEntropy` | navigator | 低熵值加 getHighEntropyValues | 品牌、版本、架构与 UA 和请求头对不上；覆盖 UA 时忘了填高熵值 | CreepJS 源码；brotector 源码 |
| `navigator.connection` | navigator | Network Information API | 无头和部分云环境 rtt 恒为 0 | BotD 源码 |
| `timezone.name` `timezone.offset_minutes` `timezone.offsets_by_year` `timezone.date_text` | timezone | Intl 与 Date 两条路径，含历史年份偏移 | 只改 Intl 没改 Date；历史偏移暴露真实时区数据 | CreepJS 源码；FingerprintJS 源码 |
| `intl.locales` `intl.calendar` `intl.formatted` | timezone | 6 种 Intl 对象的实际地区、历法和小时制，和格式化文本 | 语言改了但 ICU 地区没改 | CreepJS 源码；FingerprintJS 源码 |
| `screen.width` `screen.height` `screen.availWidth` `screen.availHeight` `screen.colorDepth` `screen.pixelDepth` `window.devicePixelRatio` | screen | 页面和各 iframe 里读 | 跨域 iframe 没跟着改；屏幕小于窗口 | FingerprintJS 源码；CreepJS 源码；Waymark 源码 |
| `webgl.offscreen` | webgl | OffscreenCanvas，页面、iframe、worker 都能读 | 显卡名只在主页面被改，worker 里仍是真的 | CreepJS 源码；Waymark 源码 |
| `canvas.offscreen_hash` `fonts.offscreen_widths` | canvas | 同一段绘制在各环境比对（fonts 项归 fonts 类） | 画布噪声只加在主页面 | CreepJS 源码；自拟 |
| `webgpu.adapter` | webgpu | requestAdapter 的 info、特性、上限 | 与 WebGL 报的显卡不是同一家族；无头环境没有适配器 | CreepJS 源码；Waymark 源码 |
| `js.math` `js.math_hash` `js.nan_sign` `js.eval_length` `js.features` `js.error_messages` `js.error_stack` `js.clock_step_ms` `js.cross_origin_isolated` `js.global_count` | other | 引擎行为，不读任何自述 | 真实引擎和版本；UA 说是 Safari 但报错文字是 V8 的 | FingerprintJS 源码；BotD 源码；CreepJS 源码 |
| `permissions.states` `permissions.notification` | permissions | 逐个查询 16 种权限 | 无头浏览器的通知权限自相矛盾；全新配置文件全部为 prompt | BotD 源码；CreepJS 源码 |
| `storage.estimate` `storage.persisted` | storage | StorageManager | 配额反映磁盘大小和隐身模式 | CreepJS 源码 |
| `lies.navigator_getters` | automation | 7 个环境里逐个核对 navigator 的 getter：文本、名字、是否挂在实例上 | 只改了页面的 Navigator，没改 worker 的 WorkerNavigator，或反过来 | CreepJS 源码；自拟 |
| `automation.inspector` | automation | 向 console.debug 交出带陷阱的错误对象，数被读了几次；各环境都测，每页重测 | CDP 客户端开了 Runtime.enable（开着 DevTools 也会） | brotector 源码；Waymark 源码；自拟 |
| `window.size` `window.visualViewport` `window.scrollbar_width` `screen.orientation` `screen.avail_offset` `screen.isExtended` | screen | 窗口内外尺寸、位置、滚动条 | 无头窗口没有边框、位置为 0；模拟手机却有桌面滚动条 | FingerprintJS 源码；BotD 源码；CreepJS 源码 |
| `media.queries` `media.screen_agrees` `touch.support` | screen | 14 组媒体查询，并与 screen 属性对照 | CSS 引擎说的和 JS 说的不一样；鼠标型设备自称手机 | FingerprintJS 源码；CreepJS 源码；BrowserLeaks 测试页目录 |
| `media.stylesheet_agrees` `media.queries_more` `screen.frame` | screen | 同一批媒体查询再让样式表问一遍；单色、色深、方向、宽高比；四边被系统占掉的宽度 | 只替换了 matchMedia，样式引擎仍说真话；没有任务栏的虚拟屏幕 | CreepJS 源码；FingerprintJS 源码 |
| `webgl.available` `webgl.unmasked_vendor` `webgl.unmasked_renderer` `webgl.parameters` `webgl.extensions` `webgl.context_attributes` `webgl.shader_precision` `webgl.anisotropy` `webgl.render_hash` `webgl2.available` `webgl2.unmasked_vendor` `webgl2.unmasked_renderer` `webgl2.parameters` `webgl2.extensions` `webgl2.context_attributes` `webgl2.shader_precision` `webgl2.anisotropy` `webgl2.render_hash` | webgl | 两种上下文各 58 和 87 个 getParameter，加扩展、精度、一次着色并读回像素 | 软件渲染（llvmpipe、SwiftShader）；只改了显卡名，参数和像素仍是原来的 | FingerprintJS 源码；CreepJS 源码 |
| `canvas.image` `canvas.pixels` `canvas.text_metrics` `canvas.winding` `canvas.formats` | canvas | 文字、emoji、渐变、混合绘制，读两次 | 设备渲染特征；两次不同说明加了随机噪声 | FingerprintJS 源码；CreepJS 源码 |
| `canvas.flat_fill_errors` `canvas.data_url_agrees` | canvas | 纯色填充后逐像素核对；两条读取路径互相核对 | 不知道真机结果也能发现画布被加噪 | CreepJS 源码；Waymark 源码 |
| `audio.fingerprint` `audio.context` | audio | 离线渲染三次，比较 getChannelData 与 copyFromChannel | 音频栈特征；只改了其中一个读取函数 | FingerprintJS 源码；CreepJS 源码 |
| `audio.silence_errors` `audio.node_defaults` | audio | 渲染一段静音后数非零采样；各音频节点参数的默认值与上下限 | 给每次读取加噪的，静音也不再是零；音频实现的版本 | CreepJS 源码 |
| `fonts.by_canvas` `fonts.by_layout` `fonts.check_api` `fonts.preferences` `fonts.system` `layout.emoji_rects` | fonts | 90 种字体，measureText 与排版宽度两条路径，再对照 document.fonts.check | 字体集与自称系统不符；只拦了其中一条路径 | FingerprintJS 源码；CreepJS 源码 |
| `layout.rects` `css.system_colors` `css.features` `css.property_count` `performance.memory` `performance.navigation_timing` `window.vendor_flavors` `window.api_presence` | other | 排版矩形三种取法互证，系统颜色，CSS 与 API 有无，导航计时 | 矩形加噪后自相矛盾；API 有无反映真实平台 | CreepJS 源码；FingerprintJS 源码；BrowserLeaks 测试页目录 |
| `window.key_hash` `html.element_keys` `css.property_hash` `js.stack_depth` `svg.text_rects` | other | 全局名、元素属性、CSS 属性的集合各成一个哈希；递归深度；SVG 文字的五种量法 | UA 改了版本，但引擎暴露的名字还是原来那一版；SVG 量出来的和 DOM 对不上 | CreepJS 源码 |
| `platform.apple` `page.hidden_by_filters` | other | Apple Pay 与隐私点击衡量是否存在；用自拟的 9 个常见广告类名看有没有被隐藏 | 自称 Safari 却没有 Apple Pay；装了哪类拦截器 | FingerprintJS 源码 |
| `navigator.api_presence` `navigator.plugins` `navigator.mimeTypes` `navigator.keyboard_layout` `navigator.battery` | navigator | 枚举与原型核对；键盘布局只存哈希 | 无头没有插件；伪造的插件数组类型不对；云机电池恒为满电 | BotD 源码；CreepJS 源码；FingerprintJS 源码 |
| `media.devices` `media.can_play` `media.source_types` `media.recorder` `media.decoding` `media.speech_voices` `media.drm` | media | 设备只数个数，不取流；编解码、语音、DRM | 没有声卡和摄像头的服务器；Chromium 与正式 Chrome 的编解码和 Widevine 差别 | CreepJS 源码；BrowserLeaks 测试页目录 |
| `webrtc.offer` `webrtc.candidates` | webrtc | 生成 offer 但不通话；用本站自带的 STUN 取候选，地址当场截断 | UDP 出口与 HTTP 出口不同，即代理泄漏 | CreepJS 源码；BrowserLeaks 测试页目录 |
| `automation.policy_holds` | automation | 写一个本站安全策略不允许的行内样式，看它有没有生效（0.4） | 自动化工具为了注入脚本关掉了页面的安全策略 | 自拟 |
| `marks.found` `marks.left` | storage | 在 8 处留一个只有本站能看到的记号，下次来时先看还在不在（0.4） | 每次都像第一次来；有的地方留得住、有的留不住，和自称的浏览器不符 | 自拟 |
| `storage.localStorage` `storage.sessionStorage` `storage.indexedDB` `storage.cookie_write` `storage.opfs` | storage | 实际写一次再删掉 | 隐身模式、被禁用的存储 | FingerprintJS 源码 |
| `lies.findings` `lies.checked` | automation | 135 个左右的原生函数逐个检查：toString 文本、属性键、能否 new、错误接收者、报错栈、原型成环 | 函数被替换或被 Proxy 包住。Waymark 用 Proxy 改显卡名，toString 会少掉函数名 | CreepJS 源码；Waymark 源码 |
| `lies.own_properties` `lies.navigator_prototype` `lies.other_realm_reads` `lies.frame_window` `lies.wrong_receiver_messages` | automation | 用新建 iframe 里的原生 getter 读本页对象 | 读出被覆盖值下面的真值（注入脚本若也覆盖了新 iframe 就读不出）；getter 被装在实例上 | CreepJS 源码；自拟 |
| `automation.webdriver` `automation.globals` `automation.document_marks` | automation | 已知工具留下的全局名和属性；再和干净窗口比差集 | Selenium、Playwright、Puppeteer、Phantom，或任何往页面里注入的脚本 | BotD 源码；CreepJS 源码；brotector 源码；Waymark 源码 |
| `automation.focus` `automation.page_uncovered` `automation.frame_rhythm` `automation.window_shape` `automation.timer_clamp_ms` | automation | 焦点、可见性、是否被遮住（IntersectionObserver v2）、帧间隔、窗口形状 | 页面在后台或被遮挡却仍在被操作；无头窗口形状 | BotD 源码；CreepJS 源码；Waymark 源码 |
| `automation.engine_oddities` `automation.empty_hints` | automation | bind 的源码长度、process 对象、window.external、PhantomJS 报错栈；高熵值里哪些是空的 | 老式自动化内核；用 CDP 改 UA 时没有把 userAgentMetadata 填全 | BotD 源码；brotector 源码 |
| `automation.chrome_object` `automation.headless_hints` `automation.notification_conflict` `automation.stack_format` | automation | 一次性检查 | 无头 Chrome 的已知差异；Electron 外壳 | BotD 源码；CreepJS 源码 |
| `context.failed` | other | 某个环境没有响应时记下原因（仅当某个环境失败） | 环境被拦截或不支持 | 自拟 |

### 行为类

| 事件 | 写入 | 记录什么 | 能暴露什么 | 出处 |
|---|---|---|---|---|
| `mousemove` | events | 坐标、screenX/Y、movementX/Y、coalesced 个数、points（每个合并采样点的坐标和时间）、lag_ms | 轨迹曲率、速度曲线、方向；瞬移；合成移动通常 coalesced 恒为 1；screenX 等于 clientX 说明坐标来自 CDP | FP-Agent 论文与源码；BeCAPTCHA-Mouse 论文；AgentShield 论文与源码；brotector 源码 |
| `mousedown` `mouseup` `click` `dblclick` `contextmenu` | events | 坐标、按键、detail、修饰键 | 按下时长、按下前是否停顿、落点是否总在正中心 | FP-Agent 论文与源码；AgentShield 论文与源码 |
| `focus` `input` `click` `mousemove` `keydown` | events | caller：事件由脚本触发时，调用者是哪一类（playwright、puppeteer、selenium、extension、page、anonymous） | 脚本里 el.click()、el.focus() 的调用栈带着工具的名字；不替换任何页面函数就能看到 | brotector 源码；自拟 |
| `pointerdown` `pointerup` | events | 指针类型、压力、接触面积、倾角 | 触摸接触面积恒为 1、压力恒定 | 自拟 |
| `touchstart` `touchmove` `touchend` | events | 每个触点的坐标、半径、压力、角度、触点数、合并采样 | 滑动速度与惯性、手指面积变化、双指手势 | BeCAPTCHA-Mouse 论文；自拟 |
| `keydown` `keyup` | events | 按键类别、press_id（配对按下与抬起，不透露是哪个键）、是否重复、是否输入法 | 按住时长、键间隔、重叠按键；只有 input 没有 keydown 说明文字是注入的 | FP-Agent 论文与源码；AgentShield 论文与源码 |
| `beforeinput` `input` | events | inputType、插入长度、当前总长度 | 一次插入一整段；insertText 与 insertFromPaste | FP-Agent 论文与源码；AgentShield 论文与源码 |
| `compositionstart` `compositionend` | events | 插入长度 | 真人打中文有组字过程，注入中文没有 | 自拟；Waymark 源码 |
| `paste` | events | 粘贴长度 | 整段粘贴 | FP-Agent 论文与源码 |
| `wheel` | events | deltaX/Y、deltaMode、wheelDeltaY | 滚轮每格大小、触控板惯性；一次滚一大段 | FP-Agent 论文与源码；Waymark 源码 |
| `scroll` | events | 滚动位置 | 滚动距离、时长、是否配有滚轮或触摸；脚本滚动没有来源事件 | FP-Agent 论文与源码 |
| `focus` `blur` `visibilitychange` `resize` | events | 焦点去向、可见状态、窗口内尺寸 | 切换字段的方式；窗口没有焦点却在输入 | AgentShield 论文与源码；自拟 |
| `page` | extra/events_ext | 导航类型、协议、是否有焦点、预渲染时间 | 跳转方式：点击还是直接打开 | 自拟 |
| `reveal` | extra/events_ext | 元素出现的时间；之后该元素上的事件带 since_reveal_ms | 反应时间：AgentShield 最有效的一类特征 | AgentShield 论文与源码 |
| `step` | extra/events_ext | 任务内的步骤、序号、尝试次数 | 任务路径、返工、犹豫 | FP-Agent 论文与源码；自拟 |
| `section` | extra/events_ext | 文章每段进入和离开视口 | 阅读停留、回看 | 自拟 |
| `change` `scrollend` `selectionchange` `copy` `cut` `dragstart` | extra/events_ext | 类型和长度 | 字段确认方式、滚动何时停、选中文字 | FP-Agent 论文与源码 |
| `touchcancel` `pointercancel` | extra/events_ext | 同触摸 | 浏览器接管手势，合成触摸往往没有 | 自拟 |
| `frames` | extra/events_ext | 每 5 秒的帧数和帧间隔 | 后台、遮挡、掉帧 | Waymark 源码；自拟 |
| `motion` | extra/events_ext | 每秒的晃动幅度均值和标准差 | 拿在手里的手机一直在动，模拟器不动或没有传感器 | BeCAPTCHA-Mouse 论文；自拟 |
| `injected` | extra/events_ext | 出现在页面里但不是本站放的元素或属性名 | agent 的光标、高亮框、元素编号 | brotector 源码；Waymark 源码 |
| `result` `pagehide` | extra/events_ext | 提交结果、离开时间 | 任务完成时长 | 自拟 |
<!-- catalog:end -->

## 3. 架构

```
                    443 ─▶ nginx─ 明文 + X-Range-* ─▶ ProxiedListener（127.0.0.1）─┐
浏览器 ─┬─ 普通入口 ┘                                                                      │
        ├─ 直连入口 8443/8444 ─▶ syn-accept.py（取 SYN）─▶ net.Server（读 ClientHello）     ├─▶ 路由 ─ 会话属于本入口？
        │                         ─▶ tls.Server ─┬ h2：Tap 旁读帧 ─▶ http2                  │    ─ 白名单清洗 ─ 追加写文件
        │                                        └ http/1.1、WebSocket 握手                 │      data/sessions/<id>/*.jsonl
        └─ UDP 8443 ─▶ QuicProbe（解 Initial，回“版本不支持”）──────────────────────────────┘
```

- **单进程、零运行时依赖。** Node 自带模块，外加一个很短的 Python 小程序用来取 SYN；没有 python3 时自动退回 Node 自己监听，只是没有 `tcp.*`。
- **一个会话一个目录。** 删除就是删目录，不会残留在数据库日志里。删除时先改名再删，后到的数据因为目录不存在而写不进去。
- **身份由服务端决定。** 邀请链接生成时登记 `actor`，页面没有任何途径修改。Cookie 只含随机编号和密钥，磁盘上存密钥的哈希。
- **服务端只收白名单字段。** 页面就算被改，也写不进按键内容、文本或冒充 `http`、`tls` 来源的数据。

### 两个入口怎么共用一份数据

- 一个会话只属于一个入口，在同意后的第一页定下（`entry`）。另一个入口收到它的上传一律回 410，只允许查看数据、看进度和撤回。所以同一个会话里不会混着两种网络指纹。
- 邀请里的 `--entry`：agent 默认 `direct`，真人默认 `auto`。真人从 443 的链接进来（在哪都能打开），同意后页面花最多 4 秒试直连，通就跳过去，不通就留在 443。直连链接打不开时用输出里的 `fallback_url`，是同一个 token。
- 试连用的 `/ping` 不带 cookie，也不记录。
- 中途直连断了，会回到选线路的页面；换过入口的会话标 `entry_changed`，对应的行标 `entry`。
- 直连入口起不来（没有证书、端口被占）时只记一行日志，nginx 后面的入口照常。

### TLS 与 HTTP/2 指纹

先用 `net.Server` 接 TCP，读完整个 ClientHello（可能跨多个 TLS 记录，后量子密钥使它超过 1700 字节），解析后把字节放回，再交给 `tls.Server`。协商出 h2 时，在解密后的明文流上旁路读取 SETTINGS、WINDOW_UPDATE、PRIORITY 和第一个 HEADERS，再交给 Node 的 http2。请求头顺序取自 `rawHeaders`。

因此直连入口**必须自己终止 TLS**，前面不能放 CDN 或七层反代，否则采到的是代理的指纹。HTTP/2 在首批帧之后还继续看每个请求的优先级（HEADERS 和 PRIORITY_UPDATE），请求体只跳过，不缓存。

解读时注意：Chrome 每次握手会打乱扩展顺序，所以 JA3 每次不同，分析用 JA4。会话复用会多出一个扩展使 JA4 改变，比较前按 `tls.resumption` 过滤。

### TCP 指纹：不要特权

Linux 允许监听方要求内核保存每个连接的 SYN 包（`TCP_SAVE_SYN`，4.3 起），接受连接的进程可以读出来。Node 没有这个接口，所以由 `src/server/syn-accept.py` 监听、读出、再把套接字交给 Node。不抓包，不需要 `CAP_NET_RAW`，在 `CapabilityBoundingSet=` 为空的 systemd 单元里也能用。

存原始字段和 p0f v3 格式的签名。JA4T 属于 FoxIO License 1.1，没有实现；需要时可以由这些字段算出。时间戳只记有没有，不记数值，因为数值会透露对方机器开了多久。

读的时候注意：SYN 是操作系统的，不是浏览器的；经过代理时是代理那台机器的；中间路由会改 TTL 和 MSS。

### HTTP/3：能采什么，不能采什么

浏览器只有在被告知后才会试 QUIC，所以直连入口对还没有 QUIC 数据的会话发 `Alt-Svc`。浏览器发来的第一批 Initial 包用公开的盐就能解开，里面有 ClientHello 和传输参数。收齐后回一个“版本不支持”，浏览器立刻退回 HTTP/2，任务不受影响。

- **采得到**：`quic.ja4`、ClientHello 各字段、传输参数及其顺序、版本、连接编号长度、包数和大小、帧的排列。
- **采不到**：HTTP/3 的 SETTINGS、QPACK、请求优先级。它们在握手完成之后才发送，需要完整的 QUIC 服务端。Node 22 没有稳定的实现，要做需要另加一个 Go 或 Rust 进程（不用特权，但要多占一个 UDP 端口和内存）。没有做，数据里也没有这类名称。
- **条件**：UDP 8443 放行；证书受浏览器信任（自签的不行）；配对靠来源地址，同一地址一分钟内有两个会话在等时丢弃，不猜。
- 没有 `quic.*` 不代表异常：代理多半不转 UDP，公司网络也常拦 UDP。

### 稳健性

| 情况 | 处理 |
|---|---|
| 连上不说话、ClientHello 只发一半 | 10 秒断开 |
| TLS 握手不完成 / HTTP/1 头一点一点发 / 建了 h2 却不发请求 | 15 / 20 / 20 秒断开 |
| 请求体很慢 / 太大 | 25 秒回 408 / 超过 1 MB 回 413 |
| 同一地址（IPv6 按 /64） | 最多 60 个连接；每秒 40 个请求、突发 400，超出回 429 |
| 全站 | 每端口 500 个连接；内存里的请求体合计 48 MB，超出回 503 |
| 单个会话 / 全部数据 / 磁盘剩余 | 64 MB / 4 GB / 1 GB，不够时不收新会话，已开始的还能做完 |
| 对方断网消失 | TCP keepalive 加 h2 空闲 2 分钟 |
| 取 SYN 的小程序挂了 | 已有连接不断，Node 接着监听 |
| 证书续期到一半 | 证书和私钥对不上就继续用旧的 |

Node 自带的 `headersTimeout`、`requestTimeout` 对手工交进去的连接不起作用（实测），所以上面的期限都是自己计的。

### 干净基线

- 真人的浏览器如果带着 `webdriver`、调试协议或自动化全局变量，那一次不计入基线，完成页会告诉本人原因。
- `--shared` 一条链接发给所有人，每个浏览器得到自己的参与编号，再来时还是同一个。共用链接本身不能撤回任何人的数据；每人在页面上有一个只对自己有效的撤回地址。
- 每组不到 20 份时，`/progress`、完成页、`arena progress`、导出的 `extra/progress.json` 和 `loop.py` 的报告都会写明还差多少。真人按人数算，agent 按做完的次数算，并列出机器数：20 次都在一台电脑上，不能代表别的电脑。

### 0.4：先存原始读数，特征以后算

检测器只能从记下来的东西里学。0.3 是手工挑的清单，154 个事件名里记了 27 个。0.4 反过来：让浏览器自己说有什么，全部记下，不采的才要写理由。原来的名称照旧，新的放在旁边。

| 文件 | 做什么 |
|---|---|
| `public/fp/surface.js` | 从全局对象出发走遍一切：键的顺序、描述符、函数是否原生、每个取值函数的回答、脚本能造的对象、能直接回答的函数。7 个环境用同一份代码 |
| `public/raw.js`、`public/fp/columns.js` | 全部事件的全部字段，按列压缩 |
| `public/fp/exclusions.js` | **唯一**写着“什么不采、为什么”的文件。页面照它读，服务端照它收，测试照它核对 |
| `test/e2e/completeness.test.mjs` | 关卡：另写一段代码问本机 Chrome 有什么，没采到又没写理由就失败 |
| `src/server/parts.mjs` | 大块内容按哈希存一份 |
| `src/server/hpack-mask.mjs` | HTTP/2 请求头的原始写法，敏感内容涂零 |

几个决定：

- **共享靠硬链接。** 每个会话目录里都有它用到的全部内容块，`data/pool` 里只是同一个文件的另一个名字。所以“删除就是删目录”仍然成立：最后一个会话删掉时，池里的名字也清掉。不支持硬链接的文件系统上每个会话各存一份。
- **原有数值的采集条件不变。** 新内容在原来那批读完之后才开始，用等 WebRTC 和语音列表的那几秒。页面最多再等 5 秒；没传完的，下次回到任务列表时重读。
- **每次都变的单独放。** 时间、窗口位置、内存用量放在 `*/moment` 和 `drift`，其余内容的哈希才稳定。
- **监听不能改变页面。** 测试把装和不装 `raw.js` 的同一页面对比：移动次数、合并、滚动、点击、能否进“后退”缓存。`pointerrawupdate` 和 HID、串口、USB 的事件因此受限，理由写在 `exclusions.js`。
- **没发出去的批次不丢。** 每批先放进 `sessionStorage`，服务端收下才删；离开得太快时由下一页补发，同一批只写一次。
- **旧说明下的会话不扩大采集。** 会话的 `consent_version` 低于 4 时，页面不装新脚本，服务端也拒收。

### 0.4：页面打开以后才换掉的东西

浏览器表面只在任务列表页读一遍。工具可以晚一点再动手，而且只动一会儿：输入框有焦点时换掉几个取值函数，失去焦点再换回来。`public/fp/watch.js` 让每一页在打开时记住每个接口、每个成员背后是哪个函数，之后再比。

- **什么时候比：** 打开后、获得或失去焦点后、按下抬起后各一次；可视区域变化、或者来了脚本造的事件时**当场**比，因为改动可能马上就撤掉。
- **记什么（`change/member`）：** 哪个成员、取值函数还是设值函数、原来和现在各是什么：`native`（原生）、`nameless`（原生但丢了名字，`Proxy` 和 `bind` 就是这样）、`script`（脚本写的）、`none`、`data`。取值函数还记**现在说的值和原来那个函数说的值**，两者不同就是在说谎。换回来也记一行，`as_at_first` 为真。
- **可视区域（`change/viewport`）：** 每次变化时的宽高和位置，两种读法并排，加上事件是不是真的（`trusted`）。
- **例子：** Waymark 让手机键盘占位置的办法是在 `VisualViewport.prototype` 上换三个取值函数，再自己发一个 `resize`。用它的原代码试过：记录里是 `height: native → nameless`，说 470，原来的函数说 780，`resize` 的 `trusted` 为假。普通 Chrome 里可视区域变小总有一个真事件。
- **开销（`change/cost`）：** 记录首次保存成员的耗时、比较次数、总耗时和最长连续耗时。普通比较连续运行超过 3 毫秒就让出主线程。需要捕捉瞬时变化时一次比完。结果受设备和系统负载影响。
- **看不到的：** 一个普通值（不是函数）变成另一个值不跟踪；只有新增和消失才记。两次比较之间换上又换回、又没有发任何事件的，看不到。

### 0.4：时间和机器

`public/fp/timing.js` 在任务列表页上反复量几件小事，每个样本一行，放进原始事件流的 `sample/*`，平均和离散以后再算。

| 表 | 量什么 | 每轮多少个 |
|---|---|---|
| `sample/frame` | 每一帧开始的时间，和我们被叫到的时间 | 48 |
| `sample/loop`、`sample/idle` | 给自己发一条消息要多久；浏览器说还剩多少空闲 | 40、4 |
| `sample/timer` | 要求等 0、1、4、10、25、50 毫秒，实际等了多久 | 22 |
| `sample/clock`、`sample/clocks` | `performance.now()` 一格多大；它和 `Date.now()` 差多少 | 最多 40、6 |
| `sample/script` | 11 种小计算：整数、浮点、三角、排序、文字、JSON、对象、排版，以及在 32 KB、512 KB、4 MB 内存里跳着读 | 各 5 |
| `sample/wasm` | 编译一个 203 字节的模块，和它的三个循环（`tools/wasm-module.mjs` 生成） | 各 3 到 6 |
| `sample/graphics` | 32 和 256 像素见方的小图各画 8 次，上传贴图；显卡自己有计时器时也记下 | 各 4 到 8 |
| `sample/worker` | worker 从新建到开跑、到回话；来回一趟 | 3、各 12 |
| `sample/sound` | 离线渲染半秒声音；声卡延迟和它的时钟。**不出声** | 3、10 |
| `sample/cost` | 这些测量本身占了页面多久：每一项的总时长、占用时长、最长一步 | 每项 1 |

- 第一轮在浏览器信息读完之后、按钮可点之前做，最多 3 秒。agent 一见按钮就点，放在后面就量不到。以后每次回到任务列表再做一轮，不挡按钮，人走了就停。任务页上不量。
- 每一步只占几毫秒，做完就让开。大图只在小图够快时才画，否则用处理器画图的机器会卡住。
- 为了 WebAssembly，任务列表页的安全策略多了 `'wasm-unsafe-eval'`，只对同意第 4 版说明的会话。
- 没有量 WebGPU 的计时：要先建立设备，第一次可能要几百毫秒。

### 0.4：第二次来

`public/fp/marks.js` 给浏览器留一个记号：一个随机数和时间，只有本站能看到。下次来时，在本站写任何东西**之前**先看哪些地方还有它，记为 `marks.found`；全部读完之后再写一遍，记为 `marks.left`。

- 放在 8 处：cookie、localStorage、sessionStorage、IndexedDB、Cache Storage、私有文件（OPFS）、一个什么页面都不管的 service worker、普通缓存（`/c/mark`，本站唯一允许缓存的回答）。
- cookie 和普通缓存的期限等于数据保留天数。带着记号的请求里，`headers.cookie` 的个数不把它算进去，和 0.3 的数据仍可比。
- **删除时一起清掉。** 撤回后的那一页发 `Clear-Site-Data`，再由脚本逐处清一遍。数据如果是在服务器上删的（命令行或到期），这个浏览器下次打开本站首页或邀请链接时清。它要是再也不来，记号就留到浏览器自己清，服务器够不着。
- 有了记号，几个回答会变（本站的数据库个数、占用空间等），它们都归在 `*/moment` 里，不影响其余内容块的哈希。

### 0.4：改一样，看得出来吗

用 `tools/sensitivity.mjs` 在普通 Chrome 里一次只改一样，对照重复访问中稳定的读数。连接调试工具不一定会改变页面。版本、图形环境和窗口模式会影响结果，应在目标环境重新测量。

### 行为记录的几个决定

- `getCoalescedEvents()` 只存在于 `pointermove`，而契约只有 `mousemove`。记录器监听 `pointermove`，把合并采样交给紧随其后的 `mousemove`。`data.points` 另存每个采样点的坐标和时间，因为 BeCAPTCHA-Mouse 一类的轨迹特征需要比屏幕刷新率更高的采样。
- `data.press_id` 把一次按下和抬起配成对，这样重叠按键也能算准按住时长，又不透露按了哪个键。
- `t_ms` 从同意那一刻算起，用访问者自己的时钟和事件的 `timeStamp`；`http` 和 `tls` 两类用服务器时钟。跨来源比较时间时要考虑两台机器的时钟差。
- `data.since_reveal_ms` 是字段出现到这次操作的时间，即 AgentShield 的反应时间。

## 4. 与契约的对照

没有改名或删除字段。新增如下：

| 文件 | 新增字段 |
|---|---|
| sessions | `run_seed`、`reps`、`device_class_source`、`client_epoch_ms`、`arena_version`、`lang`、`consent_lang`、`lang_changed` |
| fingerprints | `realm`（具体环境）、`phase`（`start` 或之后每页的 `page`）、`request`（请求类型）、`connection`（连接编号） |
| events | `page_load`、`page_seq`（页面内序号，可查丢失），`data` 里的 `points`、`press_id`、`since_reveal_ms`、`lag_ms`、`screenX/Y`、触点半径等 |

契约没有列出的事件类型不进 `events.jsonl`，以免严格的读取程序报错，而是写进 `extra/events_ext.jsonl`。任务结果和难度参数写进 `extra/tasks.jsonl`。这两个文件不读也不影响使用。

边界的落实：

| 要求 | 做法 | 验证 |
|---|---|---|
| 无 token 不采集 | 未同意时不加载记录器；接口返回 401；数据目录前后逐字节相同 | `boundary.test.mjs` |
| 先说明再同意 | 同意后才创建记录会话 | `boundary.test.mjs` |
| 随时撤回并删除 | 每页有“撤回”；用个人链接也能撤回；同时清理本机导出副本和内容池 | `consent.test.mjs` |
| 不记录实际字符 | 只有类别、长度、配对编号；原始事件按列名再拒一次；测试在全部数据里搜索输入过的文字 | `collect.test.mjs`，`stream.test.mjs` |
| 不要真实信息 | 表单只用虚构资料卡；没有手机号和邮箱字段；提交内容在内存里评分，只存对错 | `collect.test.mjs` |
| IP 截断 | 只存 /24、/48 和 ASN；请求头和 WebRTC 里的地址也截断 | 单元测试、`collect.test.mjs` |
| `noindex`、无第三方 | 响应头、meta、robots.txt；CSP 只允许本站来源 | `boundary.test.mjs` |
| 数据留在本机、可设保留天数 | `ARENA_RETENTION_DAYS`，默认 90 | 单元测试 |

ClientHello 在连接建立时就到了，早于同意。它只放在内存里，要等这个连接上出现已同意的会话才写盘，否则随连接一起消失。

## 5. 部署

见 [部署示例与检查步骤](README.zh-CN.md#部署)。证书、数据和环境配置都放在代码目录之外。升级旧版时也要清理备份和被移走的导出副本，详见 [变更记录](../CHANGELOG.md)。

## 6. 任务与难度

下表以中文版为例。英文版同一种子产生相同的顺序和选项位置，昵称为四个英文字母。两种语言的文章各有八段。比较时按会话的 `lang` 分开，另查 `lang_changed` 和同意时的 `consent_lang`。

| 任务 | 内容 | 每个种子都相同的量 |
|---|---|---|
| 登记表 | 7 项逐个出现，照资料卡填写；含一段中文、一个密码框、一个肉眼看不见的陷阱字段 | 53 个左右的英文字符、4 个汉字、两次选择、出现延迟总和 4.05 秒 |
| 搜索 | 输入编号，在 20 条结果里按型号和颜色找到一件 | 5 个字符，目标固定在第 12 条（第 2 页） |
| 阅读 | 8 段文章，读完答三题，答题时不能回看 | 篇幅相差不超过 1% |
| 商品流程 | 选商品、颜色、尺寸、数量 3、地址、下单 | 12 件商品，目标固定在第 9 格，至少 9 次点击 |
| 滑块 | 三次对准虚线框，不准就重来 | 总行程相同，容差 1.5% |
| 分类 | 5 张卡片拖进 3 个框 | 卡片和框的数量 |
| 手势（手机） | 滑动找图、长按、两指放大 | 滑 4 张、按 0.6 秒、放大 2 倍 |

种子由 `--run`（或 `--seed`）决定，同一批里真人和 agent 做完全相同的题。单元测试对 300 个种子检查上表的量不变。题目答案不发给页面。

## 7. 实验流程

1. **先小试。** 3 到 5 个真人加每种 agent 配置各 5 次，只看数据是否完整、有没有误采。
2. **必须有同机对照。** 每台跑 Waymark 的机器上，都要用普通 Chrome 由真人做一遍，也用 `plain-chrome-cdp` 做一遍。否则检测器学到的是“这台机器”，不是“这个操作者”。
3. **正式采集。** 每批一个 `--run`，真人和 agent 同题。真人尽量覆盖 Windows、macOS、Android、iPhone。作为参照，FP-Agent 用了 56 名学生，每个任务做 3 遍，而且作者说明样本只有学生是一个局限。
4. **按参与者切分训练集和测试集**，不要按会话切分。测试集再留出没见过的种子和没见过的 agent 版本。FP-Agent 自己报告，换到没见过的任务时，只用行为特征的 F1 最多下降 0.369。
5. **分层评估：** 只用网络层、只用指纹、只用行为、合用。每层看贡献最大的特征。
6. **一次只改 Waymark 的一处**，换新种子重采，再看那一项的分布是否与真人重合、整体能否区分。改完也要防止暴露新的特征。
7. **停止条件**由分析端定。建议看留出真人上的误报率固定为 1% 时的检出率，而不是准确率。

本站只在受邀者和我们自己的 agent 上使用。

## 8. 疑问与采用的默认

| 疑问 | 默认做法 |
|---|---|
| 撤回时删一次会话还是删这个人的全部数据 | 删这个参与编号的全部会话，个人邀请同时失效，共用邀请保留 |
| agent 是否也要点同意 | 要，流程和真人一样 |
| 已经导出给分析端的数据怎么撤回 | 本机仍在原路径的副本自动清理；挪走的要人工处理。建议分析端每次重新导出，不留长期副本 |
| 密码框会触发 Chrome 自带的密码泄漏检查和自动填充请求 | 保留，因为真实登录页就是这样；填的是虚构口令。这类请求由浏览器发给 Google，不是本站发的 |
| 是否记录完整画布图片 | 不记录，只存哈希和长度 |
| 同一浏览器里旧标签页的数据算谁的 | 都不算。上传时核对会话编号，对不上就拒收 |
| 只会英文的参与者怎么办 | 默认使用英文。若服务器设为中文，在邀请链接末尾加 `?lang=en`。中文链接用 `?lang=zh`，同一会话沿用所选语言 |

## 9. 查漏结果与没做的

对照四个项目 2026-12-24 的源码，0.3 补上的项：

| 来源 | 补上 |
|---|---|
| CreepJS | 全局名、元素属性、CSS 属性的哈希，SVG 文字度量，音频节点默认值与静音检查，递归深度，扩展的数学函数，样式表与 `matchMedia` 互证，更多媒体查询，`MediaSource` 类型，worker 里的 getter 核对 |
| FingerprintJS | 处理器架构（NaN 符号位）、单色深度、屏幕四边、Apple Pay、隐私点击衡量、内容拦截器 |
| BotD | 十多个全局名和 `document` 上的名字、`process`、`bind` 源码、`window.external`、PhantomJS 报错栈 |
| brotector | 从调用栈认出 Playwright、Puppeteer、Selenium；高熵值为空 |
| tls.peet.ws | SYN、HTTP/2 每个请求的优先级、QUIC、TCP 与 TLS 往返时间 |

有意不做：

- CreepJS 的“信任分”和机型预测，要靠它的线上样本库，而且是结论不是特征。
- TrackMe 的 peetprint（GPL-3.0）和 JA4T、JA4H（FoxIO 许可证）；原始字段都在。
- FingerprintJS 的拦截列表识别，它的选择器表很长且常变；这里只用 9 个类名看“有没有被隐藏”。
- `Date` 精度：`js.clock_step_ms` 已经能看出 Firefox 的时间模糊。
- DNS 泄漏，需要自己的权威 DNS。
- Waymark 的手机形态：当前驱动不提供触摸，`loop.py` 会直接拒绝这样的组。
