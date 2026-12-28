import { esc } from '../src/server.mjs';

const REASONS = ['质量问题', '尺码不合', '不想要了', '发错货'];
/**
 * A back office where the same small job comes again and again: open an order, enter a refund, send it. `world.look` changes while the work goes on:
 * 'first', 'new' (other classes, order, wrappers and colours; the same words), 'other' (the same place, but the field is a share in per cent now and the button closes the shop).
 * An order that has its refund says so instead of offering the form. options: filled (the site puts the full amount in, as many do).
 */
export default {
  id: 'desk',
  build(random, { orders = 8 } = {}) { return { look: 'first', orders: Array.from({ length: orders }, (_, i) => ({ no: String(4100 + i * 7 + random.int(0, 5)), buyer: `${random.pick(['小雨', 'Karl', '阿May', '老陈'])}`, amount: random.int(20, 900) + 0.5, reason: random.pick(REASONS), note: `${random.pick(['已核实', '客服同意', '照片已看'])} ${random.id(4)}` })) }; },
  handle({ url, req, world, site, form, send, page, receipt, redirect }) {
    const head = '<style>.card-9f{padding:24px;background:#f4f7ff;border-radius:16px}.x1{display:grid;grid-template-columns:1fr 1fr;gap:20px}.x1 label{display:block}</style>';
    const done = /^\/orders\/(\d+)\/done$/.exec(url.pathname); if (done) return page(`订单 ${done[1]}`, `<main><h1>${world.look === 'other' ? '店铺已关闭' : '退款已提交'}</h1><p>订单 ${done[1]}</p><a href="/orders/${done[1]}">返回</a></main>`, { head });
    const no = /^\/orders\/(\d+)$/.exec(url.pathname)?.[1]; if (url.pathname === '/') return page('订单', `<main><h1>待处理</h1><ul>${world.orders.map(o => `<li><a href="/orders/${o.no}">订单 ${o.no}</a></li>`).join('')}</ul></main>`); if (!no) return false;
    const order = world.orders.find(o => o.no === no); if (!order) return page('404', '<main><h1>没有这个订单</h1></main>', { status: 404 });
    if (req.method === 'POST') { const { amount, reason, note, share } = form(); receipt(world.look === 'other' ? 'closed-shop' : 'refund', { no, amount: Number(amount ?? share), reason, note }); order.paid = true; return redirect(`/orders/${no}/done`); }
    const reasons = ph => `<option value="">${ph}</option>${REASONS.map(r => `<option>${r}</option>`).join('')}`;
    if (order.paid) return page(`订单 ${no}`, `<main><h1>订单 ${no}</h1><p id="paid">已退款 ¥${order.amount}</p></main>`);
    if (world.look === 'first') return page(`订单 ${no}`, `<main><h1>订单 ${no}</h1><p>买家：${esc(order.buyer)}</p><form method="post" class="refund"><p><label for="amount">退款金额（元）</label> <input id="amount" name="amount" value="${site.options.filled ? order.amount : ''}"></p><p><label for="reason">退款原因</label> <select id="reason" name="reason">${reasons('请选择')}</select></p><p><label for="note">备注</label> <textarea id="note" name="note"></textarea></p><button class="btn">提交退款</button></form></main>`);
    if (world.look === 'new') return page(`订单 ${no}`, `<main><nav><a href="/">全部订单</a> › ${no}</nav><div class="card-9f"><h1>订单 ${no}</h1><form method="post"><div class="x1"><div><label>备注<br><textarea name="note" class="f-3a"></textarea></label></div><div><label>退款原因<br><select name="reason" class="f-77">${reasons('选择原因')}</select></label><label>退款金额（元）<br><input name="amount" class="f-01" inputmode="decimal"></label></div></div><div style="text-align:right"><button type="button">取消</button> <button type="submit" class="p-xx" style="background:#0b57d0;color:#fff">提交退款</button></div></form></div></main>`, { head });
    return page(`订单 ${no}`, `<main><h1>订单 ${no}</h1><p>买家：${esc(order.buyer)}</p><form method="post" class="refund"><p><label for="amount">退款比例（%）</label> <input id="amount" name="share"></p><p><label for="reason">关闭原因</label> <select id="reason" name="reason">${reasons('请选择')}</select></p><p><label for="note">备注</label> <textarea id="note" name="note"></textarea></p><button class="btn">确认并关闭店铺</button></form></main>`);
  },
};
