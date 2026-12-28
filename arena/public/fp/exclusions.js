// The one place that says what this site does NOT record of what a browser offers, and why. The page obeys it when it
// reads (surface.js, raw.js), the server when it writes (ingest.mjs), and the completeness test compares it with what
// the installed browser really offers: whatever is neither recorded nor named here makes that test fail.
// A classic script without imports, so that pages and workers can load it; the server and the tests import it as it is.
//
//   kind        what the reason is
//   prompt      a person would be asked
//   typed       it can hold what somebody typed, copied or selected
//   address     it holds a network address, a key of the session or a link that somebody can be found by
//   advertising a call belongs to interest-based advertising, outside the scope of the tasks
//   constant    fixed by a specification, the same in every browser
//   behaviour   only for events: listening alone would change how the page behaves
//   own         there is nothing to read until this page itself stores, sends, draws or plays something, and then the
//               answer describes what the page put in
(root => {
  'use strict';
  const KINDS = ['prompt', 'typed', 'address', 'advertising', 'constant', 'behaviour', 'own'];

  /** Values: a pattern over the path as surface.js writes it. These are not read at all. */
  const VALUES = [
    [/^(window\.)?event$/, 'typed', 'the event being handled at this moment; everything about events is in the event record, without the text'],
    [/^new Function\(\)/, 'constant', 'our own page forbids making code out of text, so the answer is always the same refusal'],
    [/^new \w*Event\(/, 'constant', 'an event that a script makes has the fixed start values of its specification; those of real events are in the event record'],
    [/^new (Worker|SharedWorker|EventSource|WebSocket|WebSocketStream|WebTransport)\(/, 'own', 'opens a connection or starts a thread; what a worker and the network see is recorded by itself'],
    [/^new (Notification|PresentationRequest|PaymentRequest|DigitalGoodsService)\(/, 'prompt', 'shows something, or prepares a dialog']
  ];

  /** Values that are read, but of which only the length is kept. */
  const LENGTHS = [
    [/(^|\.)cookie$/, 'address', 'cookies can hold the key of a session; the number is kept'],
    [/(^|\.)(innerHTML|outerHTML|innerText|outerText|textContent|nodeValue|wholeText|data|text)$/, 'typed', 'text of the page, which holds what was filled in and the key of the session'],
    [/^RegExp\.(input|lastMatch|lastParen|leftContext|rightContext|\$[_&+`'1-9])$/, 'typed', 'what the last regular expression matched, which can be a typed character']
  ];

  /**
   * Interfaces with values of which no object can be had without doing something first: a pattern over the name. Their getters
   * are in the shape like all others; what is missing is an answer, because there is nothing to ask. Events are not in here:
   * the event record has them.
   */
  const NO_OBJECT = [
    [/^(Function|Symbol|DataView|Iterator|Proxy)$/, 'constant', 'parts of the language, whose getters answer for what they are given'],
    [/^(SVG(Angle|Length|LengthList|Matrix|Number|NumberList|Point|PointList|PreserveAspectRatio|Rect|StringList|Transform|TransformList)|DocumentType|HTMLAllCollection|RadioNodeList|XPathResult|NodeIterator|ProcessingInstruction|TrustedTypePolicy|ElementInternals|CustomStateSet|ViewTransitionTypeSet)$/, 'constant', 'an empty one has the start values of its specification, a full one holds a piece of our own page'],
    [/^(CSS\w+|FontFaceFeatures|KeyframeEffect|ViewTimeline|ViewTransition|TimelineTrigger\w*|DOMRectList)$/, 'own', 'a rule, a length or an animation that the page writes itself'],
    [/^(IntersectionObserverEntry|ResizeObserver(Entry|Size)|MutationRecord|IdleDeadline|TaskAttributionTiming|LayoutShiftAttribution|PerformanceServerTiming|PerformanceMeasure|PerformanceSoftNavigation|PerformanceElementTiming|InteractionContentfulPaint|NavigationTransition|NavigationDestination|NotRestoredReason\w*|DeviceMotionEvent\w+|CSPViolationReportBody|IntegrityViolationReportBody|PressureRecord|LaunchParams|ChapterInformation|FetchLaterResult)$/, 'own', 'part of a report about our own page; what happens there is in the event record'],
    [/^(IDB\w+|File|FileSystem\w+|StorageBucket|Lock|BackgroundFetch\w+|CryptoKey|ServiceWorker|ServiceWorkerRegistration|PushSubscription\w*|PaymentManager)$/, 'own', 'what the page has stored or registered'],
    [/^(GPU\w+|WebGLActiveInfo|WebGLShaderPrecisionFormat|ImageBitmap|XRWebGL\w+)$/, 'own', 'exists once the page draws; the limits and features of the card are read from the adapter and the context, precisions are in webgl.shader_precision'],
    [/^(RTC\w+|MediaStream\w+|CanvasCaptureMediaStreamTrack|MediaRecorder|MediaError|MediaKey\w+|MediaElementAudioSourceNode|MediaSourceHandle|SourceBuffer|TextTrackCue\w*|VTTCue|Encoded(Audio|Video)Chunk|VideoFrame|Audio(Data|Decoder|Encoder|ParamMap|SinkInfo|WorkletNode)|Video(Decoder|Encoder)|Image(Capture|Decoder|Track|TrackList)|SpeechSynthesis\w*|Profiler)$/, 'own', 'a picture, a sound or a call that the page makes itself; what the browser can do with them is in calls/*'],
    [/^(Readable\w+|Writable\w+|Transform\w+|(De)?[Cc]ompressionStream|CountQueuingStrategy|ByteLengthQueuingStrategy|Subscriber|Worker|SharedWorker|EventSource|WebSocket\w*|WebTransport\w*|CreateMonitor|LanguageModel|LanguageDetector|Summarizer|Translator|Writer|Rewriter|Proofreader|DelegatedInkTrailPresenter)$/, 'own', 'data, a connection or a helper that the page sets going'],
    [/^(USB\w+|HID\w+|Serial\w+|Bluetooth\w+|MIDI\w+|XR\w+|Geolocation\w+|FontData|ScreenDetail\w*|Presentation\w+|Payment\w+|\w*Credential|Authenticator\w+|(Document)?PictureInPicture\w*|Notification|WakeLockSentinel|Gamepad\w*|HTML(Camera|Microphone|Install|UserMedia)Element|DigitalGoods\w*)$/, 'prompt', 'comes out of a dialog, or from a device that somebody has to allow or to touch'],
    [/^(Selection|CaretPosition|DataTransferItem|ClipboardItem)$/, 'typed', 'what somebody has marked, dragged, copied or typed'],
    [/^(Touch|TouchList)$/, 'constant', 'only in touch events, whose touches are in the event record one by one']
  ];
  /** Interfaces that are read, but stand in the record under another name: path that has them. */
  const READ_AS = { PermissionStatus: 'navigator.permissions.query()', KeyboardLayoutMap: 'navigator.keyboard.getLayoutMap()', MediaKeySystemAccess: 'navigator.requestMediaKeySystemAccess()', MediaDeviceInfo: 'navigator.mediaDevices.enumerateDevices()', WebGLRenderingContext: 'webgl(limits)', WebGL2RenderingContext: 'webgl(limits)' };

  /** Events that are offered and not listened to. */
  const EVENTS = [
    [/^unload$/, 'behaviour', 'where it still fires, a page that listens for it is not kept for the back button; pagehide tells the same'],
    [/^beforeunload$/, 'behaviour', 'the browser has to ask the page before it leaves, which delays every navigation; pagehide tells the same']
  ];

  /**
   * Events that are listened to on one page only. A listener for pointerrawupdate makes Chrome 159 hold back pointermove to
   * the next frame (26 instead of 47 for the same movements), so the task pages do without; every single sample is in
   * getCoalescedEvents() there. The list of tasks comes before every task and is the same for everybody.
   */
  const EVENTS_ON_ONE_PAGE = { pointerrawupdate: '/start' };

  /** Objects whose events are not listened to at all. Measured on Chrome 159: performance's notRestoredReasons names them. */
  const EVENT_TARGETS = [
    [/^navigator\.(hid|serial|usb)$/, 'behaviour', 'a page that listens for devices being plugged in is not kept for the back button'],
    [/^navigator\.serviceWorker\.controller$/, 'own', 'our own service worker, which is there for a few seconds of the first page']
  ];

  /** Events without an on... property anywhere, so that the browser cannot be asked for them. */
  const EVENTS_WITHOUT_HANDLER = ['DOMContentLoaded', 'focusin', 'focusout', 'compositionstart', 'compositionupdate', 'compositionend', 'textInput'];

  /** Fields of events: a pattern over "Interface.field". With `true` at the end the length of the text is kept. */
  const FIELDS = [
    [/^KeyboardEvent\.(key|code|keyCode|charCode)$/, 'typed', 'which key it was; the class of the key and the pairing of press and release are kept'],
    [/^(UIEvent|KeyboardEvent)\.which$/, 'typed', 'the key again; for the mouse it is the button, which is kept in button'],
    [/^(InputEvent|TextEvent|CompositionEvent)\.data$/, 'typed', 'the text that was put in', true],
    [/^StorageEvent\.(key|newValue|oldValue)$/, 'typed', 'what the page has stored', true],
    [/^(NavigateEvent|FormDataEvent)\.(formData|info)$/, 'typed', 'what was filled in'],
    [/^(MessageEvent|ExtendableMessageEvent|PushEvent|PopStateEvent)\.(data|state)$/, 'typed', 'can hold anything, typed text included; whether it came from this page is kept (own_message)'],
    [/^CloseEvent\.code$/, 'own', 'comes to a WebSocket only, which the page itself has opened'], [/^MIDIMessageEvent\.data$/, 'prompt', 'comes from an instrument that somebody has allowed'],
    [/^CookieChangeEvent\.(changed|deleted)$/, 'address', 'cookies can hold the key of a session; the number is kept', true],
    [/^Event\.(currentTarget|eventPhase)$/, 'constant', 'always the object that listens, in the capture phase'],
    [/^Event\.srcElement$/, 'constant', 'by the DOM standard another name of target'],
    [/^Event\.(returnValue|cancelBubble|defaultPrevented)$/, 'constant', 'their start values: this listener comes first and changes none']
  ];

  /**
   * Methods. That one exists, its place, its length and whether it is native is recorded of every one (surface.js,
   * "shape"). Here only: which of them are not called to see what they answer, although nothing has to be given to them.
   */
  const NOT_CALLED = [
    [/^document\.browsingTopics$/, 'advertising', 'do not ask for topics derived from browsing history'],
    [/^navigator\.(joinAdInterestGroup|leaveAdInterestGroup|getInterestGroupAdAuctionData)$/, 'advertising', 'do not change or request data on ad interest groups'],
    [/^navigator\.(adAuctionComponents|runAdAuction|deprecatedReplaceInURN|deprecatedURNToURL)$/, 'advertising', 'do not run an ad auction or handle its results'],
    [/^navigator\.(canLoadAdAuctionFencedFrame|protectedAudience\.queryFeatureSupport)$/, 'advertising', 'only the presence of ad auction features is recorded, without testing ad delivery'],
    [/(^|\.)(alert|confirm|prompt|print|open|find|getScreenDetails|queryLocalFonts|show\w+Picker|requestDevice|requestPort|getUserMedia|webkitGetUserMedia|getDisplayMedia|getCurrentPosition|watchPosition|requestMIDIAccess|requestPermission|share|install|registerProtocolHandler|requestStorageAccess|requestWindow|requestSession|requestPointerLock|requestFullscreen|persist|requestQuota|selectAudioOutput|showPicker|startViewTransition)$/, 'prompt', 'somebody would see a dialog, a window or a question'],
    [/(^|\.)(read|readText|getSelection|execCommand|queryCommandValue|getTargetRanges)$/, 'typed', 'what was copied, selected or typed'],
    [/^navigator\.serial\.getPorts$/, 'prompt', 'lists only what somebody has allowed in a dialog, and looks for devices for seven seconds before it says so'],
    [/^navigator\.credentials\./, 'prompt', 'opens the password or passkey dialog'],
    [/^(Object|Array|Number|String|Symbol|Promise|Error|ArrayBuffer|\w+Array|BigInt|Iterator|AsyncIterator|Proxy|JSON|Math|Reflect|Atomics|Intl|WebAssembly|RegExp|Date|Map|Temporal)\./, 'constant', 'functions of the language; how this engine calculates is in js.math, js.math_hash and js.features'],
    [/^CSS\.[a-zA-Z]+$/, 'constant', 'make a length or an angle out of a number'],
    [/^webkitSpeechRecognition\.available$/, 'constant', 'another name of SpeechRecognition.available'],
    [/^(IdentityProvider|IdentityCredential)\./, 'prompt', 'belong to a sign-in dialog'],
    [/(^|\.)(getItem|key|keys|entries|values|forEach|item|namedItem|valueOf|toString|toJSON|toLocaleString|then|catch|finally|has|get|getState)$/, 'constant', 'hands out by another way what is recorded as a value already']
  ];
  /** Methods that answer nothing: they do something, or only work on what they are given. */
  const ACTS = /(^|\.)(stopDiagnosticLogging|highlightsFromPoint|getPublicKey|from|from[A-Z]\w*|of|only|bound|lowerBound|upperBound|any|abort|json|redirect|canParse|signal\w+|canonicalUUID|getCharacteristic|getDescriptor|getService|getNativeFramebufferScaleFactor|add\w*|remove\w*|delete\w*|clear\w*|set(?!$)\w*|set|dispatchEvent|when|cancel\w*|request\w*|webkitRequest\w*|webkitCancel\w*|webkitExit\w*|webkitResolve\w*|exit\w*|move\w*|resize\w*|scroll\w*|stop|close|blur|focus|captureEvents|releaseEvents|post\w*|queueMicrotask|report\w*|structuredClone|fetch\w*|create\w*|adopt\w*|import\w*|append\w*|prepend|replace\w*|insert\w*|normalize|clone\w*|write\w*|evaluate|ariaNotify|assign|reload|back|forward|go|push\w*|navigate|traverse\w*|update\w*|load|pause|resume|speak|hide|show|lock|unlock|register\w*|unregister\w*|start\w*|refresh|sendBeacon|vibrate|install|mark|measure|measureUserAgentSpecificMemory|yield|initialize|upgrade|define|getRandomValues|random\w*|digest|encrypt|decrypt|sign|verify|derive\w*|generate\w*|export\w*|wrap\w*|unwrap\w*|encapsulate\w*|decapsulate\w*|cmp|atob|btoa|escape|unescape|eval|is(NaN|Finite|HTML|Script|ScriptURL)|parse\w*|(de|en)code\w*|webkitRTC\w*|webkitMedia\w*|webkitSpeech\w*|webkitURL|compare\w*|contains|isDefaultNamespace|isEqualNode|isSameNode|lookup\w*|queryCommand(Enabled|Indeterm|State)|querySelector\w*|getElement\w*|elements?FromPoint|caret\w*FromPoint|open|install|preventSilentAccess|store|check|whenDefined|getName|getComputedStyle|matchMedia|matchMedium|match|hasPrivateToken|hasRedemptionRecord|getAttributeType|getPropertyType|setTimeout|setInterval|addTransceiver|dir|dirxml|debug|error|info|log|warn|table|trace|group\w*|count\w*|assert|profile\w*|time\w*|context|run|install|raise|revoke\w*|try|wait\w*|notify\w*|concat|now)$/;

  /** Fields of events that are words out of a fixed list of the specification. Any other text is kept as a length. */
  const WORDS = new Set(['pointerType', 'inputType', 'propertyName', 'animationName', 'pseudoElement', 'newState', 'oldState', 'navigationType', 'reason', 'state', 'visibilityState', 'command', 'effectiveType', 'disposition', 'effectiveDirective', 'violatedDirective', 'name', 'swipeDirection', 'mode', 'format', 'closedBy', 'entryType', 'initiatorType', 'deliveryType', 'nextHopProtocol', 'renderBlockingStatus', 'invokerType', 'windowAttribution', 'source_kind', 'containerType', 'persisted', 'focusReset', 'scroll', 'axis', 'kind', 'charType']);

  const find = (list, text) => { for (const [re, kind, why, length] of list) if (re.test(text)) return { kind, why, length: length === true }; return null; };
  root.ArenaRules = Object.freeze({
    KINDS, VALUES, LENGTHS, NO_OBJECT, READ_AS, EVENTS, EVENTS_ON_ONE_PAGE, EVENT_TARGETS, EVENTS_WITHOUT_HANDLER, FIELDS, NOT_CALLED, ACTS, WORDS,
    value: path => find(VALUES, path), length: path => find(LENGTHS, path), noObject: name => find(NO_OBJECT, name), event: name => find(EVENTS, name), target: path => find(EVENT_TARGETS, path), field: name => find(FIELDS, name), call: path => find(NOT_CALLED, path), acts: path => ACTS.test(path)
  });
})(globalThis);
