// The feature catalogue: one entry per thing that is collected. tools/render-catalog.mjs turns it into the table in
// design.md, and the end-to-end tests check it both ways: nothing is recorded that is not listed here, and everything
// listed here without `when` really arrives.
//   n names   c contract category   how it is read   tells: what it can give away   from: where the idea comes from
//   when: only recorded under this condition
const S = { FPA: 'FP-Agent 论文与源码', FPJS: 'FingerprintJS 源码', CREEP: 'CreepJS 源码', BOTD: 'BotD 源码', BRO: 'brotector 源码', P0F: 'p0f v3 签名格式', RFC: 'QUIC 的 RFC 9000/9001', BL: 'BrowserLeaks 测试页目录', TM: 'TrackMe（tls.peet.ws）源码', JA4: 'FoxIO JA4 规范', AS: 'AgentShield 论文与源码', BCM: 'BeCAPTCHA-Mouse 论文', WM: 'Waymark 源码', OWN: '自拟' };
const f = (n, c, how, tells, from, when) => ({ n: [n].flat(), c, how, tells, from, ...(when ? { when } : {}) });

export const FINGERPRINTS = [
  // ---- server side, passive ----
  f('headers.order', 'headers', '按到达顺序记录每个请求的头名（h2 含伪头），按请求类型分别记', '头顺序由网络栈决定，HTTP 库或改写请求的代理会不同', [S.TM, S.CREEP]),
  f('headers.*', 'headers', '逐个记录头的值；Cookie 只记个数，Referer 去掉路径里的 token，IP 截断', 'UA、Accept-Language、Client Hints、Sec-Fetch 与 JS 读到的不一致；自动化工具漏改子资源或 worker 请求', [S.TM, S.WM]),
  f('http.version', 'headers', '服务端协商结果', '自称新版 Chrome 却只用 HTTP/1.1', [S.TM]),
  f('http2.request_priority', 'other', '读每个请求的 HEADERS 优先级和 PRIORITY_UPDATE', 'Chrome 给文档、脚本、图片、worker 的权重各不相同；HTTP 库对所有请求给同一个值', [S.TM, S.OWN], '直连入口且为 HTTP/2'),
  f(['http2.fingerprint', 'http2.settings', 'http2.window_update', 'http2.priority_frames', 'http2.headers_priority', 'http2.pseudo_header_order', 'http2.first_frames'], 'other', '自己终止 TLS 后直接解析客户端首批 HTTP/2 帧', '每种 HTTP/2 实现的 SETTINGS、窗口、优先级、伪头顺序都固定；与 UA 声称的浏览器对不上就暴露', [S.TM, S.BL]),
  f(['tls.hello_raw', 'http2.raw'], 'tls', '收到的原始字节（base64）：整个 ClientHello；HTTP/2 从第一帧到第一个请求。请求头里路径、Cookie 等的内容涂成零，`blanked` 写着位置；http2.raw 归 other 类', '以后想到新算法时不用重采；HPACK 的写法（哪些头查表、哪些压缩、哪些要求记住）也是网络库的特征', [S.OWN]),
  f(['tls.ja3', 'tls.ja3_raw', 'tls.ja4', 'tls.ja4_r', 'tls.ja4_ro'], 'tls', '解析原始 ClientHello 计算', 'TLS 库的身份。Chrome 会打乱扩展顺序，所以 JA3 每次不同，JA4 稳定', [S.JA4, S.TM, S.AS]),
  f(['tls.ciphers', 'tls.extensions', 'tls.extensions_sorted', 'tls.groups', 'tls.key_shares', 'tls.signature_algorithms', 'tls.supported_versions', 'tls.alpn', 'tls.alps', 'tls.cert_compression', 'tls.psk_modes', 'tls.grease', 'tls.ech_length', 'tls.sni', 'tls.session_id_length', 'tls.record_version', 'tls.legacy_version'], 'tls', 'ClientHello 逐字段，保留原顺序，GREASE 标出', '比哈希更细：版本差异、后量子密钥、GREASE 缺失、ECH 有无', [S.TM, S.BL]),
  f(['tls.edge.negotiated', 'tls.edge.ciphers', 'tls.edge.curves', 'tls.edge.resumed', 'tls.edge.rtt_ms'], 'tls', '只在站点放在 nginx 后面时有：nginx 报告的握手结果', '套件和曲线的清单能看出 TLS 库，但没有扩展顺序，算不出 JA3/JA4', [S.OWN], '站点放在 nginx 后面'),
  f(['tls.hello_length', 'tls.hello_records', 'tls.hello_reads', 'tls.resumption', 'tls.negotiated', 'tls.timing'], 'tls', '连接层计量', '分片方式、会话复用，以及 TCP 到 TLS 的往返时间；代理会拉大时间差', [S.TM, S.OWN]),
  f(['tcp.signature', 'tcp.ttl', 'tcp.window', 'tcp.window_scale', 'tcp.mss', 'tcp.options', 'tcp.flags', 'tcp.syn_length'], 'other', '内核替监听端口保存的 SYN 包（TCP_SAVE_SYN），不抓包、不要特权；source 记为 tls', '由操作系统而不是浏览器决定：自称 Windows 却是 Linux 的 SYN；经过代理时看到的是代理那台机器', [S.P0F, S.TM], '直连入口、Linux、有 python3'),
  f(['tcp.syn_raw', 'tcp.port_range'], 'other', 'SYN 包的原始字节；地址、端口、校验和、序号和时间戳数值涂成零。端口只记属于哪个系统范围', '同上；系统从哪个范围取端口', [S.P0F, S.OWN], '直连入口、Linux、有 python3'),
  f('tcp.handshake_rtt_ms', 'other', 'accept 时内核测得的往返时间（TCP_INFO）', '与 tls.timing 里的 TLS 往返比：代理在近处接了 TCP、在远处做 TLS 时，两者差很多', [S.TM, S.OWN], '直连入口、Linux、有 python3'),
  f(['quic.ja4', 'quic.ja4_r', 'quic.ja3', 'quic.initial', 'quic.frames', 'quic.transport_parameters', 'quic.transport_parameter_order', 'quic.extensions_sorted', 'quic.ciphers', 'quic.groups', 'quic.alpn', 'quic.hello_length', 'quic.hello_raw'], 'tls', '用 Alt-Svc 请浏览器试 QUIC，解密首批 Initial 包后回“版本不支持”，浏览器随即退回 HTTP/2', 'HTTP/3 栈的身份：传输参数和 ClientHello；代理多半不转 UDP，于是一个包也没有', [S.RFC, S.JA4], '直连入口、受信任的证书、UDP 可达'),
  f(['ip.prefix', 'ip.scope', 'ip.asn', 'ip.as_name', 'ip.country'], 'other', '取连接地址，先查离线 ASN 表再截成 /24 或 /48', '机房 ASN、代理出口；同一前缀下多个“设备”', [S.BL, S.AS]),
  f('ip.timezone_fits_country', 'timezone', '页面时区与 IP 国家的时区列表比对', '挂了代理但时区没跟着变', [S.BL, S.WM], '配置了 ASN 表'),

  // ---- readable in every realm ----
  f(['navigator.userAgent', 'navigator.appVersion', 'navigator.platform', 'navigator.vendor', 'navigator.product', 'navigator.productSub', 'navigator.oscpu', 'navigator.cpuClass', 'navigator.buildID'], 'navigator', '7 个环境里各读一遍', '自称的系统和浏览器；各环境不一致说明只改了主页面', [S.FPJS, S.CREEP]),
  f(['navigator.hardwareConcurrency', 'navigator.deviceMemory', 'navigator.maxTouchPoints'], 'navigator', '同上', '机器档次；云主机常见 2 核；手机 UA 却没有触点', [S.FPJS, S.CREEP]),
  f(['navigator.language', 'navigator.languages'], 'navigator', '同上', '与 Accept-Language、时区、IP 国家不一致', [S.FPJS, S.BOTD]),
  f(['navigator.webdriver', 'navigator.onLine', 'navigator.cookieEnabled', 'navigator.doNotTrack', 'navigator.globalPrivacyControl', 'navigator.pdfViewerEnabled'], 'navigator', '同上；区分“不存在”和 undefined', 'webdriver 为真即自动化；属性不该存在却存在，或反过来', [S.BOTD, S.CREEP]),
  f(['navigator.userAgentData', 'navigator.userAgentData.highEntropy'], 'navigator', '低熵值加 getHighEntropyValues', '品牌、版本、架构与 UA 和请求头对不上；覆盖 UA 时忘了填高熵值', [S.CREEP, S.BRO]),
  f('navigator.connection', 'navigator', 'Network Information API', '无头和部分云环境 rtt 恒为 0', [S.BOTD]),
  f(['timezone.name', 'timezone.offset_minutes', 'timezone.offsets_by_year', 'timezone.date_text'], 'timezone', 'Intl 与 Date 两条路径，含历史年份偏移', '只改 Intl 没改 Date；历史偏移暴露真实时区数据', [S.CREEP, S.FPJS]),
  f(['intl.locales', 'intl.calendar', 'intl.formatted'], 'timezone', '6 种 Intl 对象的实际地区、历法和小时制，和格式化文本', '语言改了但 ICU 地区没改', [S.CREEP, S.FPJS]),
  f(['screen.width', 'screen.height', 'screen.availWidth', 'screen.availHeight', 'screen.colorDepth', 'screen.pixelDepth', 'window.devicePixelRatio'], 'screen', '页面和各 iframe 里读', '跨域 iframe 没跟着改；屏幕小于窗口', [S.FPJS, S.CREEP, S.WM]),
  f('webgl.offscreen', 'webgl', 'OffscreenCanvas，页面、iframe、worker 都能读', '显卡名只在主页面被改，worker 里仍是真的', [S.CREEP, S.WM]),
  f(['canvas.offscreen_hash', 'fonts.offscreen_widths'], 'canvas', '同一段绘制在各环境比对（fonts 项归 fonts 类）', '画布噪声只加在主页面', [S.CREEP, S.OWN]),
  f('webgpu.adapter', 'webgpu', 'requestAdapter 的 info、特性、上限', '与 WebGL 报的显卡不是同一家族；无头环境没有适配器', [S.CREEP, S.WM]),
  f(['js.math', 'js.math_hash', 'js.nan_sign', 'js.eval_length', 'js.features', 'js.error_messages', 'js.error_stack', 'js.clock_step_ms', 'js.cross_origin_isolated', 'js.global_count'], 'other', '引擎行为，不读任何自述', '真实引擎和版本；UA 说是 Safari 但报错文字是 V8 的', [S.FPJS, S.BOTD, S.CREEP]),
  f(['permissions.states', 'permissions.notification'], 'permissions', '逐个查询 16 种权限', '无头浏览器的通知权限自相矛盾；全新配置文件全部为 prompt', [S.BOTD, S.CREEP]),
  f(['storage.estimate', 'storage.persisted'], 'storage', 'StorageManager', '配额反映磁盘大小和隐身模式', [S.CREEP]),
  f('lies.navigator_getters', 'automation', '7 个环境里逐个核对 navigator 的 getter：文本、名字、是否挂在实例上', '只改了页面的 Navigator，没改 worker 的 WorkerNavigator，或反过来', [S.CREEP, S.OWN]),
  f('automation.inspector', 'automation', '向 console.debug 交出带陷阱的错误对象，数被读了几次；各环境都测，每页重测', 'CDP 客户端开了 Runtime.enable（开着 DevTools 也会）', [S.BRO, S.WM, S.OWN]),

  // ---- window only ----
  f(['window.size', 'window.visualViewport', 'window.scrollbar_width', 'screen.orientation', 'screen.avail_offset', 'screen.isExtended'], 'screen', '窗口内外尺寸、位置、滚动条', '无头窗口没有边框、位置为 0；模拟手机却有桌面滚动条', [S.FPJS, S.BOTD, S.CREEP]),
  f(['media.queries', 'media.screen_agrees', 'touch.support'], 'screen', '14 组媒体查询，并与 screen 属性对照', 'CSS 引擎说的和 JS 说的不一样；鼠标型设备自称手机', [S.FPJS, S.CREEP, S.BL]),
  f(['media.stylesheet_agrees', 'media.queries_more', 'screen.frame'], 'screen', '同一批媒体查询再让样式表问一遍；单色、色深、方向、宽高比；四边被系统占掉的宽度', '只替换了 matchMedia，样式引擎仍说真话；没有任务栏的虚拟屏幕', [S.CREEP, S.FPJS]),
  f(['webgl.available', 'webgl.unmasked_vendor', 'webgl.unmasked_renderer', 'webgl.parameters', 'webgl.extensions', 'webgl.context_attributes', 'webgl.shader_precision', 'webgl.anisotropy', 'webgl.render_hash', 'webgl2.available', 'webgl2.unmasked_vendor', 'webgl2.unmasked_renderer', 'webgl2.parameters', 'webgl2.extensions', 'webgl2.context_attributes', 'webgl2.shader_precision', 'webgl2.anisotropy', 'webgl2.render_hash'], 'webgl', '两种上下文各 58 和 87 个 getParameter，加扩展、精度、一次着色并读回像素', '软件渲染（llvmpipe、SwiftShader）；只改了显卡名，参数和像素仍是原来的', [S.FPJS, S.CREEP]),
  f(['canvas.image', 'canvas.pixels', 'canvas.text_metrics', 'canvas.winding', 'canvas.formats'], 'canvas', '文字、emoji、渐变、混合绘制，读两次', '设备渲染特征；两次不同说明加了随机噪声', [S.FPJS, S.CREEP]),
  f(['canvas.flat_fill_errors', 'canvas.data_url_agrees'], 'canvas', '纯色填充后逐像素核对；两条读取路径互相核对', '不知道真机结果也能发现画布被加噪', [S.CREEP, S.WM]),
  f(['audio.fingerprint', 'audio.context'], 'audio', '离线渲染三次，比较 getChannelData 与 copyFromChannel', '音频栈特征；只改了其中一个读取函数', [S.FPJS, S.CREEP]),
  f(['audio.silence_errors', 'audio.node_defaults'], 'audio', '渲染一段静音后数非零采样；各音频节点参数的默认值与上下限', '给每次读取加噪的，静音也不再是零；音频实现的版本', [S.CREEP]),
  f(['fonts.by_canvas', 'fonts.by_layout', 'fonts.check_api', 'fonts.preferences', 'fonts.system', 'layout.emoji_rects'], 'fonts', '90 种字体，measureText 与排版宽度两条路径，再对照 document.fonts.check', '字体集与自称系统不符；只拦了其中一条路径', [S.FPJS, S.CREEP]),
  f(['layout.rects', 'css.system_colors', 'css.features', 'css.property_count', 'performance.memory', 'performance.navigation_timing', 'window.vendor_flavors', 'window.api_presence'], 'other', '排版矩形三种取法互证，系统颜色，CSS 与 API 有无，导航计时', '矩形加噪后自相矛盾；API 有无反映真实平台', [S.CREEP, S.FPJS, S.BL]),
  f(['window.key_hash', 'html.element_keys', 'css.property_hash', 'js.stack_depth', 'svg.text_rects'], 'other', '全局名、元素属性、CSS 属性的集合各成一个哈希；递归深度；SVG 文字的五种量法', 'UA 改了版本，但引擎暴露的名字还是原来那一版；SVG 量出来的和 DOM 对不上', [S.CREEP]),
  f(['platform.apple', 'page.hidden_by_filters'], 'other', 'Apple Pay 与隐私点击衡量是否存在；用自拟的 9 个常见广告类名看有没有被隐藏', '自称 Safari 却没有 Apple Pay；装了哪类拦截器', [S.FPJS]),
  f(['navigator.api_presence', 'navigator.plugins', 'navigator.mimeTypes', 'navigator.keyboard_layout', 'navigator.battery'], 'navigator', '枚举与原型核对；键盘布局只存哈希', '无头没有插件；伪造的插件数组类型不对；云机电池恒为满电', [S.BOTD, S.CREEP, S.FPJS]),
  f(['media.devices', 'media.can_play', 'media.source_types', 'media.recorder', 'media.decoding', 'media.speech_voices', 'media.drm'], 'media', '设备只数个数，不取流；编解码、语音、DRM', '没有声卡和摄像头的服务器；Chromium 与正式 Chrome 的编解码和 Widevine 差别', [S.CREEP, S.BL]),
  f(['webrtc.offer', 'webrtc.candidates'], 'webrtc', '生成 offer 但不通话；用本站自带的 STUN 取候选，地址当场截断', 'UDP 出口与 HTTP 出口不同，即代理泄漏', [S.CREEP, S.BL]),
  f('automation.policy_holds', 'automation', '写一个本站安全策略不允许的行内样式，看它有没有生效（0.4）', '自动化工具为了注入脚本关掉了页面的安全策略', [S.OWN]),
  f(['marks.found', 'marks.left'], 'storage', '在 8 处留一个只有本站能看到的记号，下次来时先看还在不在（0.4）', '每次都像第一次来；有的地方留得住、有的留不住，和自称的浏览器不符', [S.OWN]),
  f(['storage.localStorage', 'storage.sessionStorage', 'storage.indexedDB', 'storage.cookie_write', 'storage.opfs'], 'storage', '实际写一次再删掉', '隐身模式、被禁用的存储', [S.FPJS]),
  f(['lies.findings', 'lies.checked'], 'automation', '135 个左右的原生函数逐个检查：toString 文本、属性键、能否 new、错误接收者、报错栈、原型成环', '函数被替换或被 Proxy 包住。Waymark 用 Proxy 改显卡名，toString 会少掉函数名', [S.CREEP, S.WM]),
  f(['lies.own_properties', 'lies.navigator_prototype', 'lies.other_realm_reads', 'lies.frame_window', 'lies.wrong_receiver_messages'], 'automation', '用新建 iframe 里的原生 getter 读本页对象', '读出被覆盖值下面的真值（注入脚本若也覆盖了新 iframe 就读不出）；getter 被装在实例上', [S.CREEP, S.OWN]),
  f(['automation.webdriver', 'automation.globals', 'automation.document_marks'], 'automation', '已知工具留下的全局名和属性；再和干净窗口比差集', 'Selenium、Playwright、Puppeteer、Phantom，或任何往页面里注入的脚本', [S.BOTD, S.CREEP, S.BRO, S.WM]),
  f(['automation.focus', 'automation.page_uncovered', 'automation.frame_rhythm', 'automation.window_shape', 'automation.timer_clamp_ms'], 'automation', '焦点、可见性、是否被遮住（IntersectionObserver v2）、帧间隔、窗口形状', '页面在后台或被遮挡却仍在被操作；无头窗口形状', [S.BOTD, S.CREEP, S.WM]),
  f(['automation.engine_oddities', 'automation.empty_hints'], 'automation', 'bind 的源码长度、process 对象、window.external、PhantomJS 报错栈；高熵值里哪些是空的', '老式自动化内核；用 CDP 改 UA 时没有把 userAgentMetadata 填全', [S.BOTD, S.BRO]),
  f(['automation.chrome_object', 'automation.headless_hints', 'automation.notification_conflict', 'automation.stack_format'], 'automation', '一次性检查', '无头 Chrome 的已知差异；Electron 外壳', [S.BOTD, S.CREEP]),
  f('context.failed', 'other', '某个环境没有响应时记下原因', '环境被拦截或不支持', [S.OWN], '某个环境失败')
];

const e = (t, file, data, tells, from) => ({ t: [t].flat(), file, data, tells, from });
export const EVENTS = [
  e('mousemove', 'events', '坐标、screenX/Y、movementX/Y、coalesced 个数、points（每个合并采样点的坐标和时间）、lag_ms', '轨迹曲率、速度曲线、方向；瞬移；合成移动通常 coalesced 恒为 1；screenX 等于 clientX 说明坐标来自 CDP', [S.FPA, S.BCM, S.AS, S.BRO]),
  e(['mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu'], 'events', '坐标、按键、detail、修饰键', '按下时长、按下前是否停顿、落点是否总在正中心', [S.FPA, S.AS]),
  e(['focus', 'input', 'click', 'mousemove', 'keydown'], 'events', 'caller：事件由脚本触发时，调用者是哪一类（playwright、puppeteer、selenium、extension、page、anonymous）', '脚本里 el.click()、el.focus() 的调用栈带着工具的名字；不替换任何页面函数就能看到', [S.BRO, S.OWN]),
  e(['pointerdown', 'pointerup'], 'events', '指针类型、压力、接触面积、倾角', '触摸接触面积恒为 1、压力恒定', [S.OWN]),
  e(['touchstart', 'touchmove', 'touchend'], 'events', '每个触点的坐标、半径、压力、角度、触点数、合并采样', '滑动速度与惯性、手指面积变化、双指手势', [S.BCM, S.OWN]),
  e(['keydown', 'keyup'], 'events', '按键类别、press_id（配对按下与抬起，不透露是哪个键）、是否重复、是否输入法', '按住时长、键间隔、重叠按键；只有 input 没有 keydown 说明文字是注入的', [S.FPA, S.AS]),
  e(['beforeinput', 'input'], 'events', 'inputType、插入长度、当前总长度', '一次插入一整段；insertText 与 insertFromPaste', [S.FPA, S.AS]),
  e(['compositionstart', 'compositionend'], 'events', '插入长度', '真人打中文有组字过程，注入中文没有', [S.OWN, S.WM]),
  e('paste', 'events', '粘贴长度', '整段粘贴', [S.FPA]),
  e('wheel', 'events', 'deltaX/Y、deltaMode、wheelDeltaY', '滚轮每格大小、触控板惯性；一次滚一大段', [S.FPA, S.WM]),
  e('scroll', 'events', '滚动位置', '滚动距离、时长、是否配有滚轮或触摸；脚本滚动没有来源事件', [S.FPA]),
  e(['focus', 'blur', 'visibilitychange', 'resize'], 'events', '焦点去向、可见状态、窗口内尺寸', '切换字段的方式；窗口没有焦点却在输入', [S.AS, S.OWN]),
  e('page', 'events_ext', '导航类型、协议、是否有焦点、预渲染时间', '跳转方式：点击还是直接打开', [S.OWN]),
  e('reveal', 'events_ext', '元素出现的时间；之后该元素上的事件带 since_reveal_ms', '反应时间：AgentShield 最有效的一类特征', [S.AS]),
  e('step', 'events_ext', '任务内的步骤、序号、尝试次数', '任务路径、返工、犹豫', [S.FPA, S.OWN]),
  e('section', 'events_ext', '文章每段进入和离开视口', '阅读停留、回看', [S.OWN]),
  e(['change', 'scrollend', 'selectionchange', 'copy', 'cut', 'dragstart'], 'events_ext', '类型和长度', '字段确认方式、滚动何时停、选中文字', [S.FPA]),
  e(['touchcancel', 'pointercancel'], 'events_ext', '同触摸', '浏览器接管手势，合成触摸往往没有', [S.OWN]),
  e('frames', 'events_ext', '每 5 秒的帧数和帧间隔', '后台、遮挡、掉帧', [S.WM, S.OWN]),
  e('motion', 'events_ext', '每秒的晃动幅度均值和标准差', '拿在手里的手机一直在动，模拟器不动或没有传感器', [S.BCM, S.OWN]),
  e('injected', 'events_ext', '出现在页面里但不是本站放的元素或属性名', 'agent 的光标、高亮框、元素编号', [S.BRO, S.WM]),
  e(['result', 'pagehide'], 'events_ext', '提交结果、离开时间', '任务完成时长', [S.OWN])
];
export const SOURCES = S;

/** Whether a recorded name is in the catalogue. */
export function covers(name) { return FINGERPRINTS.some(x => x.n.some(n => (n.endsWith('*') ? name.startsWith(n.slice(0, -1)) : n === name))); }
