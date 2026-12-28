# A visit in pictures

Follow a participant through the test site, read a browser comparison and see how a separate work test checks an answer.

[简体中文](tour.zh-CN.md) · [Guides](README.md)

- [Invitation](#invitation) · [Consent](#consent)
- [Desktop tasks](#desktop-tasks) · [Phone gestures](#phone-gestures)
- [My data](#my-data) · [Withdrawal](#withdrawal)
- [Read a report](#read-a-report) · [Try a fictional site](#try-a-fictional-site)

The site speaks English by default. Set `RANGE_LANG=zh` for Chinese, or add `lang=zh` to a single invitation. See [visit language](../arena/README.md#visit-language).

## Invitation

<img src="images/en/entry.png" width="680" alt="North Reef Test Site with a notice that it is open by invitation only">

A visitor who opens the home page of **North Reef Test Site** without a link sees **By invitation only**. They need the invitation they received privately. Opening this page alone creates no study session.

## Consent

<img src="images/en/consent.png" width="720" alt="Consent page showing six tasks, an estimated 12 minutes, a 90-day retention period and two unchecked boxes">

The [consent page](../arena/src/server/pages.mjs) says what the site records before anything starts. This one shows six tasks, about 12 minutes and 90 days of storage. Check the numbers on your own invitation. The site studies browser automation, including training detectors. The data stays on the server.

The rows cover the browser and device, actions, phone motion when available, network, timed operations and marks left by this site. Use only invented task data. The site grades submitted answers and keeps information such as typing times, key classes and lengths. See [what the records leave out](signals.md#exclusions).

- **The first box** gives permission for this visit. You can leave without agreeing.
- **The optional box** separately allows training a model to imitate mouse, touch, scrolling and typing rhythms. You can leave it empty and still take part.
- **Agree and start** opens the task list.

<details>
<summary>Read the task list and save your withdrawal link</summary>

<img src="images/en/lobby.png" width="700" alt="Six tasks in order with card sorting marked as next and links for My data and Withdraw">

**Next** marks the task to do now. In this example, sort five cards into three categories, fill out a form, read an article and answer questions, move a slider, buy a product and find another by model and color. The [task generator](../arena/src/tasks/index.mjs) can vary the order and values.

If you came through a shared invitation, save the personal withdrawal address shown on your own list. Wait for the first checks to finish, then choose **Start first task**. After a submission, **Continue to next task** goes on and **Back to tasks** returns here.

</details>

## Desktop tasks

### Copy from the card

<img src="images/en/task-form.png" width="760" alt="Registration form with the username filled, the passphrase blank and a card of fictional details on the right">

Copy the values from the card on the right. Here **Username** is in place, so **Passphrase** comes next. Leave the field or press Enter and give the [form](../arena/public/tasks/form.js) time to reveal the next one. Continue with city, plan, nickname and note, then choose **Submit form**.

### Move the slider

<img src="images/en/task-slider.png" width="700" alt="First of three slider rounds with a green handle on the left and a dashed target near the right">

Drag the green handle into the dashed box and release. A miss resets the handle. This is round one of three. The [slider](../arena/public/tasks/slider.js) records the round, attempts and release position. A completed task can still have failed checks.

<details>
<summary>Read a shopping brief</summary>

<img src="images/en/task-shop.png" width="740" alt="Expanded order details above a grid of products in a simulated shop">

**Order details** says what to buy. Here it asks for three small wooden trays in the color Forest. Scroll down to find **Wooden tray** under **Choose a product**. Check the color, size, quantity and fictional address before you place the [order](../arena/public/tasks/shop.js).

</details>

## Phone gestures

<img src="images/en/phone.png" width="330" alt="Phone asking for the otter card while the penguin is visible, with a Choose this slide button">

The page asks for **Otter** and the card on screen says **Penguin**.

1. Swipe to **Otter** and tap **Choose this slide**.
2. Hold the requested tile until the page changes. The [gesture task](../arena/public/tasks/gesture.js) checks for a long press of 600 ms.
3. Spread two fingers to enlarge the circle to the dashed outline. Tap **Confirm size**.

Phones and tablets get gestures in the automatic task set. A chosen subset can differ.

## My data

<img src="images/en/mydata.png" width="770" alt="My data with 249 distinct items and two highlighted language differences between the page and workers">

Open **My data** from the task list. The [summary](../arena/src/server/summary.mjs) here counts 249 distinct names across 1,194 readings. A pattern like `headers.*` can produce many names. There are no interaction events yet. The separate raw record covers seven environments, 65 parts and 22 events.

Under **Browser details**, compare the two yellow rows.

| Reading | Page, frames and service worker | Dedicated and shared workers |
|---|---|---|
| `navigator.language` | `en-GB` | `en-US` |
| `navigator.languages` | `["en-GB"]` | `["en-US", "en"]` |

The highlight means the answers differ. It gives no cause. In this picture the browser was started by a script that changed the language of the page and missed two kinds of worker. **Download all data** saves `my-data.json` for this session. Use it to inspect values shortened on screen. Keep the file private.

## Withdrawal

<img src="images/en/withdraw.png" width="660" alt="Withdrawal form with a confirmation checkbox and a red Delete my data button">

**Withdraw** opens this confirmation. Check the box to say that you understand deletion is permanent, then choose **Delete my data**. Closing the tab leaves the session in place.

This covers every session for your participant code and the personal invitation. Other people can still use a shared link. The server cleans registered exports it can reach and asks the browser to clear site marks. Downloads, moved copies and derived files need [separate cleanup](architecture.md#storage-and-retention).

## Read a report

The operator opens `report.md` after a [loop round](architecture.md#one-round). For an existing export, [compare one round](../analyzer/README.md#compare-one-round) to get `leaks.md` and `leaks.json`. The picture shows the beginning of a real round of 27 December 2026: Waymark 0.40.0 in four configurations against ordinary Chrome on the same computer, seven visits each. We publish it as it came out.

<img src="images/en/report.png" width="800" alt="Report comparing four arms with ordinary Chrome, with cards for extra names, header order and replaced functions">

1. **Start with the summary.** Each arm is one driver configuration. `waymark` and `waymark-away` each have 10 findings, including two behavioral ones, and seven unresolved items. `window` and `window-away` each have 42 findings, including two behavioral ones, and nine unresolved items.
2. **Read across one card.** The first three concern extra names on the page, `Accept-Language` appearing before `Accept-Encoding` and replaced native functions. For both `window` arms each occurred in 7 of 7 visits. Standard Chrome, the scripted control, shows 0 of 7. The next engine detail appears in all four arms.
3. **Check the denominator.** Look for failed visits in `plays.json` and group counts in `samples.json`. Five usable visits per side is the usual comparison minimum. The loop's target is 20 groups per arm. Seven readings on one machine cannot establish how common a difference is elsewhere.
4. **Check direction.** A trace may belong to the control. Compare browser versions, entries and devices. See [how a difference becomes a finding](architecture.md#from-difference-to-finding).

## Try a fictional site

<img src="images/en/work-site.png" width="780" alt="Fictional creator page listing 237 videos with linked titles, play counts and dates">

The work range checks whether an agent finished a job correctly. The third row of this page shows **3.2M** plays. The exact count is in the `title` attribute of `.plays`. Copying the rounded text loses precision.

After [setting up the Playwright control](../work/README.md#run), run this from the repository root with a fresh output directory.

```bash
node work/run.mjs --arms playwright --only metadata/feed-pages --out out/work-demo
```

The [feed judge](../work/scenarios/metadata/feed.mjs) checks every original ID once, with the right title, exact plays and day. Skip promotions. A late arrival is ignored. Read `out/work-demo/report.md`, then inspect the checks for that seed in `results.jsonl`.

<details>
<summary>What if the job changes the site?</summary>

<img src="images/en/work-studio.png" width="620" alt="Fictional studio sign-in page with empty account and password fields">

The [draft scenario](../work/scenarios/ops/studio.mjs) signs in with generated credentials on a local site. The driver uploads a file and reads back a saved draft. The judge also checks that the work stayed unpublished.

</details>

**Next** · [Follow the data through the architecture →](architecture.md)
