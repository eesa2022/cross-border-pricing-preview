/* 模块 02~05：辅料、工序、成本与税费核价
 * 全程保留完整精度，只在显示时四舍五入，避免逐级取整的累计误差。 */
(function (g) {
  'use strict';
  const { pos } = g.U;

  const PROC_MODES = {
    unit: { label: '按件', rate: '元/件' },
    piece: { label: '按裁片数', rate: '元/片' },
    seam: { label: '按车缝长度', rate: '元/米' },
    hourly: { label: '按工时', rate: '元/小时', qty: '分钟/件' },
    spot: { label: '按部位', rate: '元/处', qty: '处' },
    amort: { label: '总额分摊', rate: '总额 元', qty: '÷ 订单量' },
  };

  function accessoryRows(accs, hints) {
    return accs.map((a) => {
      let usage = pos(a.usage);
      let autoNote = '';
      if (a.auto && a.autoOn && hints && hints[a.auto] != null) {
        const cmv = hints[a.auto];
        // 随尺寸：米按 cm/100 加 5% 余量；条/个按 1 计
        usage = a.unit === '米' ? Math.ceil(cmv * 1.05 - 1e-6) / 100 : cmv > 0 ? 1 : 0;
        autoNote = cmv > 0 ? `按尺寸 ${Math.round(cmv)}cm` : '本款无需';
      }
      const sub = a.on ? pos(a.price) * usage : 0;
      return { id: a.id, usage, sub, weight: a.on ? pos(a.weight) : 0, autoNote };
    });
  }

  function processRows(procs, ctx) {
    return procs.map((p) => {
      const rate = pos(p.rate), qty = pos(p.qty);
      let sub = 0;
      switch (p.mode) {
        case 'piece': sub = rate * ctx.panels; break;
        case 'seam': sub = rate * pos(ctx.seamM); break;
        case 'hourly': sub = (qty / 60) * rate; break;
        case 'spot': sub = rate * qty; break;
        case 'amort': sub = rate / Math.max(1, pos(ctx.orderQty, 1)); break;
        default: sub = rate;
      }
      return { id: p.id, sub: p.on ? sub : 0 };
    });
  }

  /* 核价主链路 */
  function price(fabricCost, accCost, procCost, packCost, P) {
    const base = fabricCost + accCost + procCost + packCost;
    const wasteBase = P.wasteScope === 'material' ? fabricCost + accCost : base;
    const waste = wasteBase * pos(P.wasteRate) / 100;
    const cost = base + waste;

    const pv = pos(P.profitValue);
    let profit;
    if (P.profitMode === 'fixed') profit = pv;
    else if (P.profitMode === 'margin') profit = pv >= 95 ? NaN : cost / (1 - pv / 100) - cost;
    else profit = cost * pv / 100;
    const untaxed = cost + profit;

    const rp = pos(P.plainRate) / 100, rv = pos(P.vatRate) / 100, fr = pos(P.freight);
    const div = P.taxMode === 'divide';
    const addTax = (x, r) => (div ? x / (1 - r) : x * (1 + r));
    const plain = addTax(untaxed, rp);
    const vat = P.freightInVat ? addTax(untaxed + fr, rv) : addTax(untaxed, rv) + fr;

    const fx = pos(P.usdRate, 7.1) || 7.1;
    return {
      fabricCost, accCost, procCost, packCost, base, wasteBase, waste, cost, profit, untaxed, plain, vat,
      marginOnPrice: untaxed > 0 ? profit / untaxed : 0,
      markupOnCost: cost > 0 ? profit / cost : 0,
      plainTax: plain - untaxed,
      vatTax: vat - untaxed - fr,
      fx,
      usd: { cost: cost / fx, untaxed: untaxed / fx, plain: plain / fx, vat: vat / fx },
      formula: {
        plain: div ? `未税价 ÷ (1 − ${P.plainRate}%)` : `未税价 × (1 + ${P.plainRate}%)`,
        vat: P.freightInVat
          ? (div ? `(未税价 + 运费) ÷ (1 − ${P.vatRate}%)` : `(未税价 + 运费) × (1 + ${P.vatRate}%)`)
          : (div ? `未税价 ÷ (1 − ${P.vatRate}%) + 运费` : `未税价 × (1 + ${P.vatRate}%) + 运费`),
      },
    };
  }

  g.Pricing = { PROC_MODES, accessoryRows, processRows, price };
})(window);
