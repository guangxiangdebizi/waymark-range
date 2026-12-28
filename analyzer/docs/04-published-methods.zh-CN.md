[英文版](04-published-methods.md)

# 对照已发表的方法：每一项能不能从记录里算出来

靶场 0.4 的方法对照。任务包括表单、搜索、阅读和购物。

**做法：** 同一次访问里，让对方的代码在页面上直接读一遍，再只用我们导出的记录重算一遍，逐个数字比较。工具是 `arena/tools/published.mjs` 和 `python -m range_analyzer published`（用法见 [README](../README.zh-CN.md)）。对方的代码来自本机的 FP-Agent 仓库副本，里面带着 FingerprintJS 4.6.2 和它用的那一版 CreepJS。

## 结论

| 来源 | 有多少 | 结果 |
|---|---|---|
| FP-Agent 浏览器特征 | 418 | **418 个全部相同**（用它自己的特征代码，两份输入各算一遍） |
| FP-Agent 行为特征 | 50 | **50 个全部相同**，9 个页面各比一遍 |
| FingerprintJS 4.6.2 | 41 个来源 | 35 个数值相同，5 个是我们自己的同类读数，1 个只有一部分 |
| CreepJS | 25 个小节 | 见下表 |
| BotD | — | **没有核对**：目录里标着来自 BotD 的信号都在记录里，但没有逐条对过原文 |

行为特征里的时长（按住、间隔、滚动时长）允许差 3 毫秒以内：对方在自己的监听函数里看表，要等我们的监听函数先跑完。不到 1 毫秒的滚动按“没有时长”算，否则一格 0.1 毫秒的时钟就能决定有没有值。其余特征要求完全相等。

**这次对照补上了 10 处缺口。** 之前的完整性关卡查不出它们，因为它们不是“读一个值”，而是“拿某个参数去量”：
- 52 种字体名单里我们缺 47 种；图标字体量宽度量不出来，要另外问能不能加载。
- 通用字体的 7 个宽度、`Math` 的 24 个数、`createEvent` 认识哪些事件。
- 时区在 1113 年的偏移、`Intl` 的几句话、全部样式属性名、WebGL 的全部常量（原来只问上限）。
- 原始事件流里的 `scroll` 没有位置，因为事件本身不带；现在连页面里小滚动框的位置也记。

## FP-Agent：418 个浏览器特征

全部由 FingerprintJS 的 29 个来源拼成，下面这些来源的数值都相同，所以 418 个都能算。

| 特征 | 个数 | 从哪里算 |
|---|---|---|
| 字体 | 53 | 表面 `document.fonts(widths)` |
| 语言 | 121 | `navigator.language` |
| 时区 | 144 | `timezone.name` |
| 平台、`osCpu`、厂商、厂商标志 | 13 + 9 + 4 + 5 | `navigator.*`、`window.vendor_flavors` |
| 插件 | 10 | `navigator.plugins` |
| 色域、对比度、强制颜色、HDR、反色、单色、减少动态 | 4 + 6 | `media.queries`、`media.queries_more` |
| 屏幕大小、四边、色深 | 2 + 4 + 1 | `screen.*` |
| 触摸 | 3 | `touch.support`、表面 `document.createEvent(kinds)` |
| 数学 | 24 | 表面 `Math(values)` |
| 通用字体宽度 | 7 | 表面 `document.body(widths)` |
| 音频、核数、内存 | 3 | `audio.fingerprint`、`navigator.*` |
| cookie、三种存储、`openDatabase` | 5 | `storage.*`、表面 |

## FP-Agent：50 个行为特征

| 特征 | 个数 | 从哪里算 |
|---|---|---|
| 鼠标移动：次数、有无、方向、转角、曲率 | 14 | 事件流 `mousemove`、`mousedown`、`mouseup` |
| 五个鼠标键：有无、按下与抬起之比 | 10 | 事件流 `mousedown`、`mouseup` |
| 滚动：有无、距离、时长 | 10 | 事件流 `scroll`、`scrollend` 的 `scrollLeft`、`scrollTop` |
| 按键：有无、间隔、按住时长、落单、改错 | 13 | 事件流 `keydown`、`keyup` 的 `press_id` 和 `key_class`。**不需要知道是哪个键** |
| 粘贴、`input`、`change` | 3 | 事件流 |

## FingerprintJS 4.6.2：41 个来源

- **数值相同（35）：** fonts、fontPreferences、audio、screenFrame、osCpu、languages、colorDepth、deviceMemory、screenResolution、hardwareConcurrency、timezone、sessionStorage、localStorage、indexedDB、openDatabase、cpuClass、platform、plugins（比名称）、touchSupport、vendor、vendorFlavors、cookiesEnabled、colorGamut、invertedColors、forcedColors、monochrome、contrast、reducedMotion、reducedTransparency、hdr、math、pdfViewerEnabled、architecture、dateTimeLocale、webGlBasics。
- **自己的同类读数（5）：** canvas（画的是另一幅图）、webGlExtensions（同样的读数，名称不同）、applePay、privateClickMeasurement、audioBaseLatency（我们存读数，它存自己的代号）。
- **只有一部分（1）：** domBlockers。它查约 200 个选择器、45 份过滤清单，我们只看 9 个类名。它自己也只在手机和 Safari 上查。

## CreepJS

| 小节 | 结果 | 说明 |
|---|---|---|
| navigator：appVersion、doNotTrack、globalPrivacyControl、maxTouchPoints、vendor、oscpu、mimeTypes、plugins、properties、bluetoothAvailability | 相同 | |
| navigator：userAgent、system、device、userAgentData、language、permissions、webgpu | 原料齐全 | 它从这些值拼成词，没有逐句重做 |
| windowFeatures、htmlElementVersion | 相同 | 名称和顺序都一样 |
| css.computedStyle | 相同 | 全部样式属性名 |
| screen、voices、intl | 相同 | |
| canvasWebgl：parameters、extensions | 相同 | gpu 那一句话由显卡名拼成，原料齐全 |
| maths | 相同 | 只比了单参数的函数；`pow`、`hypot`、`atan2` 的数存了，没有比 |
| timezone：location、locationEpoch、offset | 相同 | |
| offlineAudioContext：sampleSum、compressorGainReduction | 相同 | 单个采样点和频谱之和没有存，是自己的读数 |
| fonts.fontFaceLoadFonts | 相同 | 只比 Windows 那一组字体 |
| headless.headless | 相同 | likeHeadless、stealth、platformEstimate 原料齐全，没有重做 |
| features、cssMedia | 原料齐全 | 它自己的样式表被本站的安全策略拦了，只比到 matchMedia |
| canvas2d、clientRects、svg、media、css.system、consoleErrors、capturedErrors、lies、trash | 自己的同类读数 | 画的图、量的形状、问的格式、触发的错误各不相同 |
| resistance | 只有一部分 | 它靠名单猜是哪种隐私浏览器，我们没有这份名单 |
| workerScope | **没有核对** | 它的 worker 在本站没有启动；同样的值我们在三种 worker 里都有 |

## 没有验证的

- 限一种无头 Chrome 环境。手机、Safari、Firefox、有窗口的模式没有比。
- 对方最新的版本没有看，只看了 FP-Agent 仓库里带的那两份。
