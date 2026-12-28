# A visit in pictures

Follow a participant through the Chinese pages, read a browser comparison and see how a separate work test checks an answer.

[简体中文](tour.zh-CN.md) · [Guides](README.md)

- [Invitation](#invitation) · [Consent](#consent)
- [Desktop tasks](#desktop-tasks) · [Phone gestures](#phone-gestures)
- [My data](#my-data) · [Withdrawal](#withdrawal)
- [Read a report](#read-a-report) · [Try a fictional site](#try-a-fictional-site)

## Invitation

<img src="images/entry.png" width="680" alt="Beijiao test site with a notice that only invited visitors can enter">

**这里只对受邀的人开放** means “Only invited people can enter.” This is the home page of **北礁测试站** (Beijiao test site). A fresh visitor needs the invitation they received privately. Opening this page alone creates no study session.

## Consent

<img src="images/consent.png" width="720" alt="Consent page showing six tasks, an estimated 12 minutes, a 90-day retention period and two unchecked boxes">

**开始前，请先看看会记录什么** asks you to review the data before starting. This [consent page](../arena/src/server/pages.mjs) shows six tasks, about 12 minutes and 90 days of storage. Check the numbers on your invitation. The site studies browser automation, including training detectors. It says the data stays on the server.

The rows cover the browser and device, actions, phone motion when available, network, timed operations and marks left by this site. Use only invented task data. The site grades submitted answers and keeps information such as typing times, key classes and lengths. See [what the records leave out](signals.md#exclusions).

- **First box** gives permission for this visit. You can leave without agreeing.
- **可选** means “optional.” The second box separately allows training a model to imitate mouse, touch, scrolling and typing rhythms. You can leave it empty and still take part.
- **同意并开始** means “Agree and start.” It opens the task list.

<details>
<summary>Read the task list and save your withdrawal link</summary>

<img src="images/lobby.png" width="700" alt="Six tasks in order with card sorting marked as next and links for My data and withdrawal">

**任务列表** is the task list. **下一个** marks the next task. In this example, sort five cards into three bins, fill in a form, read and answer questions, drag a slider, shop and find a product by model and color. The [task generator](../arena/src/tasks/index.mjs) can vary the order and values.

If you came through a shared invitation, save the personal withdrawal address shown on your own list. Wait for the first checks to finish. **开始第一个任务** starts the first task. After a submission, **继续下一个任务** continues and **回到任务列表** returns here.

</details>

## Desktop tasks

### Copy from the card

<img src="images/task-form.png" width="760" alt="Registration form with the username filled, passphrase blank and a fictional data card on the right">

In **填写登记表**, copy the values from **资料卡** (data card). Here **用户名** (username) is in place. Enter **口令** (passphrase) from the card. Leave the field or press Enter and give the [form](../arena/public/tasks/form.js) time to reveal the next field. Follow the prompts for city, plan, nickname and note. Confirm and choose **提交登记表** (submit registration).

### Move the slider

<img src="images/task-slider.png" width="700" alt="First of three slider rounds with a green handle on the left and a dashed target near the right">

**对准虚线框** means “Line it up with the dashed box.” Drag the green handle to the target and release. A miss resets the handle. This is round one of three. The [slider](../arena/public/tasks/slider.js) records the round, attempts and release position. A completed task can still have failed checks.

<details>
<summary>Read a shopping brief</summary>

<img src="images/task-shop.png" width="740" alt="Expanded order instructions above a grid of products in a simulated shop">

**购买要求** gives the order. Here it calls for three small, dark green wooden trays. Scroll down to find **木托盘** (wooden tray) in **选购商品** (choose products). Check **深绿** (dark green), **小号** (small), quantity and the fictional destination before submitting the [order](../arena/public/tasks/shop.js).

</details>

## Phone gestures

<img src="images/phone.png" width="330" alt="Phone asking for the otter card while the penguin is visible, with a This one button">

**左右滑动，找到“水獭”** means “Swipe left or right to find the otter.” The card on screen is **企鹅** (penguin).

1. Swipe to **水獭** and tap **就是这张** (this one).
2. Hold the requested tile until the page changes. The [gesture task](../arena/public/tasks/gesture.js) checks for a long press of 600 ms.
3. Spread two fingers to enlarge the circle to the dashed outline. Tap **大小合适** (size is right).

Phones and tablets get gestures in the automatic task set. A chosen subset can differ.

## My data

<img src="images/mydata.png" width="770" alt="My data with 249 named signals and two highlighted language differences between the page and workers">

Open **我的数据** (My data) from the task list. The [summary](../arena/src/server/summary.mjs) here counts 249 distinct names across 1,193 readings. A pattern like `headers.*` can produce many names. There are zero core action events here. The separate raw data count shows seven environments, 65 blocks and 22 events.

Under **浏览器自述** (what the browser reports), compare the two yellow rows.

| Reading | Page, frames and service worker | Dedicated and shared workers |
|---|---|---|
| `navigator.language` | `zh-CN` | `en-US` |
| `navigator.languages` | `[zh-CN]` | `[en-US, en]` |

The highlight means the answers differ. It gives no cause. **下载全部数据** (download all data) saves `my-data.json` for this session. Use it to inspect values shortened on screen. Keep the file private.

## Withdrawal

<img src="images/withdraw.png" width="660" alt="Withdrawal form with an irreversible deletion checkbox and a red Delete my data button">

**撤回** opens this confirmation. To withdraw, check **我确定要删除，删除后无法恢复** (I understand deletion is permanent), then choose **删除我的数据** (delete my data). Closing the tab leaves the session in place.

This covers every session for your participant code and the personal invitation. Other people can still use a shared link. The server cleans registered exports it can reach and asks the browser to clear site marks. Downloads, moved copies and derived files need [separate cleanup](architecture.md#storage-and-retention).

## Read a report

The operator opens `report.md` after a [loop round](architecture.md#one-round). For an existing export, [compare one round](../analyzer/README.md#compare-one-round) to get `leaks.md` and `leaks.json`. The screenshot shows a real round of 27 December 2026: Waymark 0.40.0 in four configurations against ordinary Chrome on the same computer, seven visits each. We publish it as it came out.

<img src="images/report.png" width="800" alt="Example report comparing four arms with ordinary Chrome, with cards for extra names, header order and function changes">

1. **先说结论** is the summary. Each arm is one driver configuration. `waymark` and `waymark-away` each have 10 findings, including two behavioral ones, and seven unresolved items. `window` and `window-away` each have 42 findings, including two behavioral ones, and nine unresolved items.
2. **Read across one card.** The first three concern extra names on the page, `Accept-Language` appearing before `Accept-Encoding` and replaced native functions. For both `window` arms each occurred **7 次里 7 次** (7 of 7). **普通 Chrome** (the scripted Chrome control) shows **7 次里 0 次** (0 of 7). The next engine detail appears in all four arms.
3. **Check the denominator.** Look for failed visits in `plays.json` and group counts in `samples.json`. Five usable visits per side is the usual comparison minimum. The loop's target is 20 groups per arm. Seven readings on one machine cannot establish how common a difference is elsewhere.
4. **Check direction.** A trace may belong to the control. Compare browser versions, entries and devices. See [how a difference becomes a finding](architecture.md#from-difference-to-finding).

## Try a fictional site

<img src="images/work-site.png" width="780" alt="Fictional creator page listing 237 works with linked titles, play counts and dates">

The work range checks whether an agent finished a job correctly. Here **作品** means “works.” The third row shows **320.3万** plays, about 3.203 million. The exact count is in the `title` attribute of `.plays`. Copying the rounded text can lose precision.

After [setting up the Playwright control](../work/README.md#run), run this from the repository root with a fresh output directory.

```bash
node work/run.mjs --arms playwright --only metadata/feed-pages --out out/work-demo
```

The [feed judge](../work/scenarios/metadata/feed.mjs) checks every original ID once, with the right title, exact plays and day. Skip promotions. A late arrival is ignored. Read `out/work-demo/report.md`, then inspect the checks for that seed in `results.jsonl`.

<details>
<summary>What if the job changes the site?</summary>

<img src="images/work-studio.png" width="620" alt="Fictional studio sign-in page with empty account and password fields">

**账号** is account, **密码** is password and **登录** is sign in. The [draft scenario](../work/scenarios/ops/studio.mjs) uses generated credentials on a local site. The driver uploads a file and reads back a saved draft. The judge also checks that the work stayed unpublished.

</details>

**Next** · [Follow the data through the architecture →](architecture.md)
