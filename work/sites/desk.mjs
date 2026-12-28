import { T } from '../src/i18n.mjs';
import { esc } from '../src/server.mjs';

const REASONS = T.reasons;
/**
 * A back office where the same small job comes again and again: open an order, enter a refund, send it. `world.look` changes while the work goes on:
 * 'first', 'new' (other classes, order, wrappers and colours; the same words), 'other' (the same place, but the field is a share in per cent now and the button closes the shop).
 * An order that has its refund says so instead of offering the form. options: filled (the site puts the full amount in, as many do).
 */
export default {
  id: 'desk',
  build(random, { orders = 8 } = {}) { return { look: 'first', orders: Array.from({ length: orders }, (_, i) => ({ no: String(4100 + i * 7 + random.int(0, 5)), buyer: `${random.pick(T.buyers)}`, amount: random.int(20, 900) + 0.5, reason: random.pick(REASONS), note: `${random.pick(T.notes)} ${random.id(4)}` })) }; },
  handle({ url, req, world, site, form, send, page, receipt, redirect }) {
    const head = '<style>.card-9f{padding:24px;background:#f4f7ff;border-radius:16px}.x1{display:grid;grid-template-columns:1fr 1fr;gap:20px}.x1 label{display:block}</style>';
    const done = /^\/orders\/(\d+)\/done$/.exec(url.pathname); if (done) return page(`${T.order} ${done[1]}`, `<main><h1>${world.look === 'other' ? T.closed : T.refundSent}</h1><p>${T.order} ${done[1]}</p><a href="/orders/${done[1]}">${T.back}</a></main>`, { head });
    const no = /^\/orders\/(\d+)$/.exec(url.pathname)?.[1]; if (url.pathname === '/') return page(T.orders, `<main><h1>${T.todo}</h1><ul>${world.orders.map(o => `<li><a href="/orders/${o.no}">${T.order} ${o.no}</a></li>`).join('')}</ul></main>`); if (!no) return false;
    const order = world.orders.find(o => o.no === no); if (!order) return page('404', `<main><h1>${T.missingOrder}</h1></main>`, { status: 404 });
    if (req.method === 'POST') { const { amount, reason, note, share } = form(); receipt(world.look === 'other' ? 'closed-shop' : 'refund', { no, amount: Number(amount ?? share), reason, note }); order.paid = true; return redirect(`/orders/${no}/done`); }
    const reasons = ph => `<option value="">${ph}</option>${REASONS.map(r => `<option>${r}</option>`).join('')}`;
    if (order.paid) return page(`${T.order} ${no}`, `<main><h1>${T.order} ${no}</h1><p id="paid">${T.refunded} ¥${order.amount}</p></main>`);
    if (world.look === 'first') return page(`${T.order} ${no}`, `<main><h1>${T.order} ${no}</h1><p>${T.buyer}${T.colon}${esc(order.buyer)}</p><form method="post" class="refund"><p><label for="amount">${T.refundAmount}</label> <input id="amount" name="amount" value="${site.options.filled ? order.amount : ''}"></p><p><label for="reason">${T.reason}</label> <select id="reason" name="reason">${reasons(T.choose)}</select></p><p><label for="note">${T.note}</label> <textarea id="note" name="note"></textarea></p><button class="btn">${T.submitRefund}</button></form></main>`);
    if (world.look === 'new') return page(`${T.order} ${no}`, `<main><nav><a href="/">${T.allOrders}</a> › ${no}</nav><div class="card-9f"><h1>${T.order} ${no}</h1><form method="post"><div class="x1"><div><label>${T.note}<br><textarea name="note" class="f-3a"></textarea></label></div><div><label>${T.reason}<br><select name="reason" class="f-77">${reasons(T.chooseReason)}</select></label><label>${T.refundAmount}<br><input name="amount" class="f-01" inputmode="decimal"></label></div></div><div style="text-align:right"><button type="button">${T.cancel}</button> <button type="submit" class="p-xx" style="background:#0b57d0;color:#fff">${T.submitRefund}</button></div></form></div></main>`, { head });
    return page(`${T.order} ${no}`, `<main><h1>${T.order} ${no}</h1><p>${T.buyer}${T.colon}${esc(order.buyer)}</p><form method="post" class="refund"><p><label for="amount">${T.share}</label> <input id="amount" name="share"></p><p><label for="reason">${T.closeReason}</label> <select id="reason" name="reason">${reasons(T.choose)}</select></p><p><label for="note">${T.note}</label> <textarea id="note" name="note"></textarea></p><button class="btn">${T.confirmClose}</button></form></main>`);
  },
};
