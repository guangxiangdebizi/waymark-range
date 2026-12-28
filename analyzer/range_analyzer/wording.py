"""Plain Chinese for findings: what it is, and what to do about it.

This file only words things. What counts as a difference is decided in contrast.py, so a reading without an entry here
is still reported, with a general sentence.
"""

from __future__ import annotations

import re
from typing import NamedTuple


class Topic(NamedTuple):
    id: str
    title: str
    meaning: str
    advice: str


KEEP_NATIVE = "找到 Waymark 改动这一项的地方。能不改就不改，让浏览器给出它原来的值。"
ALL_REALMS = "检查这一项是不是只在主页面改了。后台线程和内嵌页面里也要一致，做不到就都不改。"
SAME_ENV = "先确认两组的窗口、权限和启动参数是不是一样。一样还不同，再查 Waymark 的外壳设置。"

# First match wins. The patterns are matched against the name in arena/catalog, plus the path inside the reading.
READINGS: list[tuple[re.Pattern, Topic]] = [(re.compile(p), Topic(*t)) for p, t in [
    (r"^(navigator\.webdriver|automation\.webdriver)", ("webdriver", "浏览器直接承认自己被程序控制",
     "网页有一个标准的开关可以问“你是不是被自动化控制”，两组的回答不一样。", "检查启动参数，去掉打开自动化标记的那一项。")),
    (r"^automation\.inspector", ("inspector", "能看出有调试工具连着浏览器",
     "网页往控制台输出一个特制的对象，就能知道有没有调试程序在读它。", "操作网页时不要打开调试协议里的 Runtime 事件，只在需要时短暂打开。")),
    (r"^automation\.(globals|document_marks)", ("leftovers", "页面里留下了工具自己的记号",
     "网页里多出了普通浏览器没有的名字或标记。", "把这些脚本放进隔离环境，或者改完就清掉。")),
    (r"^(lies\.(findings|own_properties|other_realm_reads|frame_window))", ("replaced", "浏览器自带的功能被动过手脚",
     "网页检查浏览器自带的函数时，发现它们被替换过，或者能读到被盖住的真实值。", "不要用脚本覆盖这些函数，改在浏览器内核里做，或者干脆不改。")),
    (r"^automation\.focus", ("focus", "窗口没有焦点却在操作", "网页能知道自己是不是当前窗口，两组的状态不同。", SAME_ENV)),
    (r"^automation\.page_uncovered", ("covered", "窗口被挡住或在后台却在操作", "网页能知道自己有没有被别的窗口盖住。", SAME_ENV)),
    (r"^automation\.window_shape", ("window_shape", "窗口的边框和位置不像普通浏览器", "窗口内外尺寸的差、贴边情况和普通 Chrome 不同。",
     "核对窗口边框、标题栏和工具栏的高度，让外壳报出真实的窗口尺寸。")),
    (r"^automation\.", ("shell", "浏览器外壳和普通 Chrome 有出入", "一些只有自动化或非官方外壳才会有的细节不同。", KEEP_NATIVE)),
    (r"^(headers\.user-agent|navigator\.(userAgent|appVersion))$", ("ua", "自报的浏览器身份不同",
     "每个浏览器都会报一串文字说明自己是谁，两组报的不一样。", KEEP_NATIVE)),
    (r"^(headers\.sec-ch-ua|navigator\.userAgentData)", ("hints", "补充的浏览器品牌信息不同",
     "除了主要的身份文字，浏览器还会单独报品牌、版本和系统，两组报的不一样。", "让品牌信息和身份文字来自同一处设置，请求头和页面里读到的也要一致。")),
    (r"^(headers\.accept-language|navigator\.languages?|intl\.)", ("language", "语言设置不同",
     "请求里写的语言、页面里读到的语言或日期数字的写法不一样。", "语言只在启动时设一次，不要分别改请求头和页面。")),
    (r"^headers\.(sec-fetch|origin|referer|x-|purpose|sec-purpose)", ("request_origin", "请求说明自己从哪里来的方式不同",
     "浏览器会在请求里写明是谁、为了什么发起的，两组写的不一样。", "让这个请求由网页自己发出，不要由外部程序代发。")),
    (r"^headers\.", ("header_value", "请求头的内容不同", "浏览器每次向网站要东西都会附上几行说明，其中有一行内容不一样。", KEEP_NATIVE)),
    (r"^http\.version", ("http_version", "和网站通信用的协议版本不同", "普通 Chrome 会用较新的协议，两组用的不一样。", "确认请求走的是浏览器自己的网络部分，不是外部程序。")),
    (r"^http2\.", ("http2", "和网站建立连接的开场方式不同（HTTP/2 指纹）",
     "每种浏览器连上网站后，头几句话的内容和顺序是固定的，两组不一样。", "确认所有请求都走 Chromium 自己的网络部分，没有被代理或外部程序转发。")),
    (r"^tls\.", ("tls", "加密连接的握手方式不同（TLS 指纹）",
     "建立加密连接时，浏览器会报出自己支持的加密办法，组合和顺序能认出是哪种软件。", "确认没有代理在中间重新加密，并核对两组的 Chromium 版本。")),
    (r"^(navigator\.platform|navigator\.oscpu|navigator\.cpuClass|platform\.)", ("os", "自报的操作系统不同", "两组说自己运行在不同的系统上。", ALL_REALMS)),
    (r"^timezone\.", ("timezone", "时区不同", "网页读到的时区或时间换算不一样。", "时区只在启动时设一次，确认后台线程里也一样。")),
    (r"^canvas\.", ("canvas", "画图的结果不同（画布指纹）", "同一幅图在两组里画出来的像素不一样，或者每次都变。", "不要给画布加随机变化。同一台电脑上应该和普通 Chrome 画得一样。")),
    (r"^audio\.", ("audio", "声音处理的结果不同", "同一段声音算出来的数值不一样。", "不要改动声音接口的返回值。")),
    (r"^(fonts\.|layout\.emoji)", ("fonts", "能用的字体不同", "两组能看到的字体或文字宽度不一样。", "确认没有拦截字体查询，也没有自带额外的字体。")),
    (r"^(webgl|webgpu)", ("gpu", "显卡信息不同", "网页读到的显卡名称、能力或画图结果不一样。", ALL_REALMS)),
    (r"^(screen\.|window\.|media\.(queries|screen_agrees)|touch\.support)", ("screen", "屏幕或窗口的信息不同", "网页读到的屏幕、窗口或触摸支持不一样。", SAME_ENV)),
    (r"^media\.", ("media", "音视频能力不同", "能播放的格式、设备数量或版权保护功能不一样。", "核对编解码器和版权保护组件，普通 Chrome 有而外壳没有的要补上，或者如实报没有。")),
    (r"^permissions\.", ("permissions", "网页权限的状态不同", "通知、摄像头这类权限，两组的默认回答不一样。", "权限的默认状态要和普通 Chrome 一样，用户没有选过就是“询问”。")),
    (r"^marks\.", ("marks", "网站留的记号留不住，或者留得和别人不一样", "网站可以在浏览器里留一个记号，下次来时看还在不在，两组不一样。",
     "核对这组是不是每次都用全新的用户目录，或者关掉了某种存储。")),
    (r"^storage\.", ("storage", "网页存储的情况不同", "网页能不能存东西、能存多少，两组不一样。", SAME_ENV)),
    (r"^webrtc\.", ("webrtc", "视频通话功能报出的网络信息不同", "网页可以借视频通话功能看到网络出口。", "确认视频通话的流量和网页走同一个出口。")),
    (r"^navigator\.(hardwareConcurrency|deviceMemory)", ("hardware", "电脑配置不同", "网页读到的处理器核数或内存不一样。", ALL_REALMS)),
    (r"^(navigator\.(plugins|mimeTypes|pdfViewer))", ("plugins", "自带插件的清单不同", "普通 Chrome 自带 PDF 阅读等插件，两组的清单不一样。", "补上 PDF 阅读功能，或让清单由内核给出，不要伪造。")),
    (r"^navigator\.", ("navigator", "浏览器自我介绍的细节不同", "网页可以逐项询问浏览器的情况，其中有一项不一样。", KEEP_NATIVE)),
    (r"^(js\.|css\.|layout\.|performance\.|lies\.|html\.|svg\.)", ("engine", "浏览器内核的细节不同", "同样一段网页代码，两组的反应不一样。", "先换成同一个 Chromium 版本再比。仍然不同，再查是否改过内核或页面脚本。")),
    (r"^context\.failed", ("realm_failed", "某种后台环境没有正常工作", "网页打开的后台线程或内嵌页面没有回应。", "手动打开一次靶场，看这个环境为什么没有启动。")),
    (r"^tcp\.", ("tcp", "网络连接最底层的特征不同", "建立连接时，操作系统发出的第一个数据包能看出系统和线路，两组不一样。",
     "两组要在同一台电脑、同一条网络上跑。一样还不同，再查是不是挂了代理。")),
    (r"^quic\.", ("quic", "新一代连接协议（QUIC）的开场方式不同", "浏览器尝试用更新的协议连接时，发出的第一个数据包两组不一样。",
     "核对两组的 Chromium 版本和启动参数。")),
    (r"^page\.hidden_by_filters", ("filters", "广告拦截一类的东西不同", "网页发现有些内容被藏起来了，两组不一样。", "核对两组装的扩展和拦截设置。")),
    (r"^ip\.", ("network", "网络出口不同", "网站看到的网络来源不一样。", "两组要用同一个网络出口。")),
    (r"^event\.types", ("event_kinds", "操作时缺少或多出某类动作",
     "真的用鼠标键盘时，浏览器会依次产生一串动作记录，两组的种类不一样。", "补上正常操作会产生的动作，例如用滚轮事件滚动，而不是直接跳到位置。")),
    (r"^event\.", ("event_detail", "鼠标键盘动作的细节不同", "动作本身有，但附带的细节（按钮、力度、按键信息等）不一样。", "通过浏览器的输入通道发送完整的动作，不要自己拼。")),
]]

BEHAVIOUR: list[tuple[re.Pattern, Topic]] = [(re.compile(p), Topic(*t)) for p, t in [
    (r"^pointer_drag", ("drag", "拖动的快慢和普通操作不同", "按住鼠标拖东西所花的时间或移动的密度差得很多。", "调整拖动一步的距离和间隔，让总时长落到对照的范围里。有真人数据后以真人为准。")),
    (r"^pointer_(click|preclick)", ("click", "点击的节奏不同", "鼠标按下、松开或点之前的停顿，两组差得很多。", "核对按下到松开的间隔，和点击前的停顿。")),
    (r"^pointer_teleport", ("teleport", "鼠标不经过移动就出现在目标上", "普通操作时鼠标会一路移过去，这里是直接跳到位。", "点击前先发出一段连续的移动。")),
    (r"^pointer_", ("path", "鼠标移动的方式不同", "移动的路线、速度或记录的密度和对照不一样。", "先核对移动事件的间隔和数量，再看路线形状。")),
    (r"^key_text_without", ("typed_without_keys", "文字出现了却没有按键", "字直接填进了输入框，没有经过按键。", "用按键方式输入，或者走正常的粘贴。")),
    (r"^key_", ("typing", "打字的节奏不同", "按键的快慢、按住的时间或两键之间的间隔差得很多。", "核对按键间隔和按住时长的设置。")),
    (r"^touch_", ("touch", "手指触摸的方式不同", "点按或滑动的时间、轨迹不一样。", "核对触摸点的数量和间隔。")),
    (r"^scroll_", ("scroll", "滚动页面的方式不同", "滚动的步子、节奏或来源不一样。", "用滚轮事件滚动，不要直接设置位置。")),
    (r"^timing_", ("pace", "做事的节奏不同", "两个动作之间停多久、看到东西后多久才动手，差得很多。", "看是工具本身的等待还是外部调用的耗时，分开处理。")),
    (r"^trust_", ("untrusted", "有些动作是脚本假造的", "浏览器会标记一个动作是不是真的来自鼠标键盘。", "走浏览器的输入通道，不要在页面里用脚本派发动作。")),
]]

# Which topics a rule already speaks about, so that the same thing is not counted twice.
RULE_TOPICS = {
    "fp_webdriver_true": {"webdriver"}, "fp_headless_token": {"ua", "hints"},
    "fp_ua_http_js_mismatch": {"ua"}, "fp_ua_brand_version_mismatch": {"ua", "hints"}, "fp_os_mismatch": {"os", "ua", "hints"},
    "fp_ctx_user_agent_mismatch": {"ua"}, "fp_ctx_platform_mismatch": {"os"}, "fp_ctx_languages_mismatch": {"language"},
    "fp_ctx_timezone_mismatch": {"timezone"}, "fp_ctx_hardware_concurrency_mismatch": {"hardware"},
    "fp_ctx_device_memory_mismatch": {"hardware"}, "fp_ctx_webgl_renderer_mismatch": {"gpu"},
    "fp_language_mismatch": {"language"}, "fp_language_header_early": {"header_order:accept-language"},
    "fp_software_renderer": {"gpu"}, "fp_window_geometry_impossible": {"window_shape"},
    "fp_notification_permission_conflict": {"permissions", "shell"}, "fp_touch_support_conflict": {"screen"},
    "fp_automation_globals": {"leftovers"}, "fp_devtools_side_effect": {"inspector"}, "fp_replaced_natives": {"replaced"},
    "fp_tls_engine_mismatch": {"tls"}, "trust_untrusted_share": {"untrusted"},
    "pointer_teleport_click_share": {"teleport"}, "pointer_click_hold_ms_median": {"click"}, "pointer_dt_cv": {"path"},
    "pointer_straightness_median": {"path"}, "key_dwell_ms_median": {"typing"}, "key_interval_ms_median": {"typing"},
    "key_interval_cv": {"typing"}, "key_text_without_key_share": {"typed_without_keys"}, "scroll_uncaused_share": {"scroll"},
}
# A rule in plain words. Without an entry the rule's own text is used.
RULE_PLAIN = {
    "fp_language_header_early": Topic("rule", "请求里“语言”那一行的位置不对", "普通 Chrome 总是把语言写在压缩方式后面，这里写在了前面，说明请求被改写过。",
                                      "不要逐个请求改写语言，改成在浏览器启动时设置。"),
    "fp_replaced_natives": Topic("rule", "浏览器自带的功能被脚本换过", "网页检查浏览器自带的函数，能看出它们不是原来的。", "把这些改动挪进浏览器内核，或者去掉。"),
    "fp_webdriver_true": Topic("rule", "浏览器直接承认自己被程序控制", "网页问“你是不是被自动化控制”，回答是“是”。", "检查启动参数，去掉打开自动化标记的那一项。"),
    "fp_devtools_side_effect": Topic("rule", "能看出有调试工具连着浏览器", "网页往控制台输出一个特制的对象，就能知道有没有调试程序在读它。",
                                     "操作网页时不要打开调试协议里的 Runtime 事件，只在需要时短暂打开。"),
    "fp_automation_globals": Topic("rule", "页面里留下了工具自己的记号", "网页里多出了普通浏览器没有的名字。", "把这些脚本放进隔离环境，或者用完就清掉。"),
    "fp_headless_token": Topic("rule", "自报的身份里写着“无头浏览器”", "身份文字里有 Headless 字样。", "用有窗口的模式运行，或核对身份文字的设置。"),
    "fp_software_renderer": Topic("rule", "没有用真正的显卡画图", "网页看到的显卡是软件模拟的，常见于服务器。", "让浏览器用上真实显卡，核对启动参数。"),
    "fp_os_mismatch": Topic("rule", "自报的操作系统前后矛盾", "身份文字、补充信息和页面里读到的系统不是同一个。", "让这几处来自同一个设置。"),
}
CONTEXT_REALM = ("ctx_", "同一项在不同环境里读出来不一样", "主页面说的是一套，后台线程或内嵌页面说的是另一套。", ALL_REALMS)

# (prefix, unit) of numbers that people should not have to convert.
_SECONDS = re.compile(r"_ms(_|$)")

PLACES = {"main": "网页本身", "iframe": "内嵌页面", "worker": "后台线程（worker）", "serviceworker": "常驻后台线程（service worker）"}
REQUESTS = {"document/navigate": "打开网页", "empty/cors": "网页脚本取数据", "empty/same-origin": "网页脚本取数据",
            "script/no-cors": "加载脚本", "style/no-cors": "加载样式", "image/no-cors": "加载图片", "iframe/navigate": "打开内嵌页面",
            "worker/same-origin": "启动后台线程", "sharedworker/same-origin": "启动共享后台线程",
            "serviceworker/same-origin": "启动常驻后台线程"}
REALMS = {"page": "", "new-frame": "刚建的空白页", "same-origin": "本站内嵌页", "cross-origin": "外站内嵌页",
          "dedicated-worker": "专用", "shared-worker": "共享", "service-worker": ""}
EVENT_NAMES = {"wheel": "滚轮", "mousemove": "鼠标移动", "mousedown": "鼠标按下", "mouseup": "鼠标松开", "click": "点击", "keydown": "按下按键",
               "keyup": "松开按键", "paste": "粘贴", "pointerdown": "指针按下", "pointerup": "指针松开", "scroll": "页面滚动",
               "focus": "获得焦点", "blur": "失去焦点", "touchstart": "手指按下", "touchmove": "手指移动", "touchend": "手指抬起",
               "compositionstart": "输入法开始", "compositionend": "输入法结束", "resize": "窗口改变大小",
               "visibilitychange": "窗口显示或隐藏", "beforeinput": "准备输入", "input": "输入", "dblclick": "双击",
               "contextmenu": "右键菜单"}


def place(context: str, where: str) -> str:
    """Where a reading was taken, in words."""
    base = PLACES.get(context, context)
    if not where:
        return base
    if where in REALMS:
        return f"{base}·{REALMS[where]}" if REALMS[where] else base
    method, _, kind = where.partition(" ")
    words = REQUESTS.get(kind)
    text = f"{words}的请求" if words else f"{where} 请求"
    if method == "POST":
        text = "提交数据的请求"
    return text if context == "main" else f"{base}里{text}"


def topic_of(name: str, path: str = "", kind: str = "value", subject: str = "") -> Topic:
    full = f"{name}.{path}" if path else name
    if name == "headers.order" and not path:
        header = subject.split("#")[0]
        if header.startswith(":"):  # a pseudo header: the HTTP/2 code of the client writes it, not the page
            return next(t for _, t in READINGS if t.id == "http2")
        if kind == "order":
            return Topic(f"header_order:{header.lower()}", f"请求里 `{header}` 那一行的位置和普通 Chrome 不同",
                         "浏览器发请求时，说明文字的先后顺序是固定的。顺序不对，网站就知道请求被改过或不是浏览器自己发的。",
                         "找到改写请求的地方，让这类请求由浏览器原样发出。不要在中途删掉这一行再补回去。")
        if kind == "member":
            return Topic(f"header_set:{header.lower()}", f"请求里 `{header}` 这一行有无不同", "一组带了这一行说明，另一组没有带。",
                         "确认这类请求由浏览器自己发出。多出来的去掉，缺的不要手工补，先查是谁删的。")
    if name == "event.types" and kind == "member":
        label = EVENT_NAMES.get(subject, subject)
        t = next(t for p, t in READINGS if t.id == "event_kinds")
        return Topic(f"event_kinds:{subject}", f"操作时有没有“{label}”这类动作不同", t.meaning, t.advice)
    for pattern, topic in READINGS:
        if pattern.search(full):
            if topic.id == "header_value":
                return Topic(f"header_value:{name}", f"请求头 `{name.removeprefix('headers.')}` 的内容不同", topic.meaning, topic.advice)
            return topic
    return Topic(f"other:{name}", f"`{name}` 这一项和普通 Chrome 不同", "网页能读到的一项信息，两组不一样。", KEEP_NATIVE)


def behaviour_topic(feature: str) -> Topic:
    for pattern, topic in BEHAVIOUR:
        if pattern.search(feature):
            return topic
    return Topic(f"other:{feature}", f"`{feature}` 和对照不同", "操作方式的一项数值，两组不一样。", "核对对应的操作设置。")


def rule_topic(rule_name: str, text: str) -> Topic:
    if rule_name in RULE_PLAIN:
        return RULE_PLAIN[rule_name]
    if rule_name.startswith("fp_ctx_"):
        return Topic("rule", text, CONTEXT_REALM[2], CONTEXT_REALM[3])
    if not rule_name.startswith("fp_"):
        t = behaviour_topic(rule_name)
        return Topic("rule", text, t.meaning, t.advice)
    return Topic("rule", text, "几处信息放在一起对不上，普通浏览器不会这样。", KEEP_NATIVE)


def amount(feature: str, value: float) -> str:
    """A number as a person would say it."""
    if _SECONDS.search(feature):
        return f"{value / 1000:.1f} 秒" if value >= 1000 else f"{value:.0f} 毫秒" if value >= 10 else f"{value:.1f} 毫秒"
    if feature.endswith("_share"):
        return f"{value * 100:.0f}%"
    return f"{value:.3g}"
