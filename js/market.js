/* 模块 06：跨境单件利润、规则评分与选品建议
 * 平台费率均为“粗估默认值”，可在页面上逐项改；评分是透明的规则打分，不是 AI。 */
(function (g) {
  'use strict';
  const { pos, clamp, median } = g.U;

  /* fulfil(kg)：尾程/履约配送粗估（USD），按计费重 */
  const band = (t, extra) => (kg) => {
    for (const [lim, fee] of t) if (kg <= lim) return fee;
    const last = t[t.length - 1];
    return last[1] + (kg - last[0]) * extra;
  };
  const PLATFORMS = {
    amazon_us: { name: 'Amazon 美国站 FBA', commission: 15, affiliate: 0, saleVat: 0, firstLeg: 12, volDiv: 6000, returns: 4, other: 0.3,
      fulfil: band([[0.25, 3.9], [0.5, 4.6], [1, 5.8], [2, 7.5], [3, 9]], 1.5) },
    amazon_eu: { name: 'Amazon 欧洲站 FBA（售价含 VAT）', commission: 15, affiliate: 0, saleVat: 20, firstLeg: 14, volDiv: 6000, returns: 5, other: 0.3,
      fulfil: band([[0.25, 4.2], [0.5, 5], [1, 6.2], [2, 8], [3, 9.6]], 1.6) },
    tiktok_us: { name: 'TikTok Shop 美区', commission: 6, affiliate: 10, saleVat: 0, firstLeg: 12, volDiv: 6000, returns: 6, other: 0,
      fulfil: band([[0.45, 4.5], [0.9, 5.6], [1.8, 7.2], [3, 8.8]], 1.4) },
    temu_semi: { name: 'Temu 半托管（海外仓）', commission: 3, affiliate: 0, saleVat: 0, firstLeg: 11, volDiv: 6000, returns: 4, other: 0,
      fulfil: band([[0.45, 4], [1, 5], [2, 6.4], [3, 7.6]], 1.2) },
    temu_full: { name: 'Temu 全托管（填供货价）', commission: 0, affiliate: 0, saleVat: 0, firstLeg: 2, volDiv: 6000, returns: 2, other: 0, full: true,
      fulfil: () => 0 },
    aliexpress: { name: 'AliExpress 速卖通直发', commission: 8, affiliate: 0, saleVat: 0, firstLeg: 0, volDiv: 8000, returns: 3, other: 0,
      fulfil: (kg) => Math.max(2.6, 1.6 + kg * 7.8) },
    shein: { name: 'SHEIN 半托管', commission: 10, affiliate: 0, saleVat: 0, firstLeg: 11, volDiv: 6000, returns: 4, other: 0,
      fulfil: band([[0.5, 4.2], [1, 5.2], [2, 6.6]], 1.3) },
  };
  const PARAM_KEYS = [
    ['commission', '平台佣金', '%'], ['affiliate', '达人/联盟佣金', '%'], ['saleVat', '售价内含 VAT', '%'],
    ['firstLeg', '头程运费', '元/kg'], ['volDiv', '体积重除数', 'cm³/kg'], ['returns', '退货损耗', '%'], ['other', '其他固定费', '$/件'],
  ];

  function detect(url) {
    const u = String(url || '').trim();
    const l = u.toLowerCase();
    let platform = null, id = '';
    if (/amazon\.(co\.uk|de|fr|it|es|nl|se|pl)/.test(l)) platform = 'amazon_eu';
    else if (l.includes('amazon.')) platform = 'amazon_us';
    else if (l.includes('tiktok.com')) platform = 'tiktok_us';
    else if (l.includes('temu.com')) platform = 'temu_semi';
    else if (l.includes('aliexpress.')) platform = 'aliexpress';
    else if (l.includes('shein.')) platform = 'shein';
    let m;
    if ((m = u.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i))) id = 'ASIN ' + m[1].toUpperCase();
    else if ((m = u.match(/goods_id=(\d+)/) || u.match(/-g-(\d+)\.html/))) id = 'Temu ' + m[1];
    else if ((m = u.match(/item\/(\d+)\.html/))) id = 'AE ' + m[1];
    else if ((m = u.match(/product\/(\d+)/))) id = 'TikTok ' + m[1];
    else if ((m = u.match(/-p-(\d+)/))) id = 'SHEIN ' + m[1];
    return { platform, id };
  }

  function parsePrices(s) {
    return String(s || '').split(/[,，\s、;；]+/).map(parseFloat).filter((x) => Number.isFinite(x) && x > 0);
  }

  function analyze(M, cost, ctx) {
    const base = PLATFORMS[M.platform] || PLATFORMS.amazon_us;
    const P = Object.assign({}, base, (M.params && M.params[M.platform]) || {});
    const fx = cost.fx;

    // 包装尺寸和包材重量取自模块 04
    const pk = ctx.pack || {};
    const actualKg = (ctx.productG + pos(pk.g)) / 1000;
    const volKg = (pos(pk.L) * pos(pk.W) * pos(pk.H)) / Math.max(1, pos(P.volDiv, 6000));
    const chargeKg = Math.max(actualKg, volKg);

    const buyCny = { plain: cost.plain, vat: cost.vat, untaxed: cost.untaxed, cost: cost.cost }[M.basis] ?? cost.plain;
    const buy = buyCny / fx;
    const firstLeg = (chargeKg * pos(P.firstLeg)) / fx;
    const fulfilAuto = base.fulfil(chargeKg);
    const fulfil = M.fulfilOverride === '' || M.fulfilOverride == null ? fulfilAuto : pos(M.fulfilOverride);
    const other = pos(P.other);
    const fixed = buy + firstLeg + fulfil + other;

    const vatK = 1 / (1 + pos(P.saleVat) / 100);
    const varRate = (pos(P.commission) + pos(P.affiliate) + pos(M.adsRate) + pos(P.returns)) / 100;
    const price = pos(M.price);
    const tm = pos(M.targetMargin) / 100;

    const lines = price > 0 ? [
      ['售价', price],
      ...(P.saleVat ? [['− 售价内含 VAT', -(price - price * vatK)]] : []),
      ['− 平台佣金', -price * pos(P.commission) / 100],
      ...(P.affiliate ? [['− 达人/联盟佣金', -price * pos(P.affiliate) / 100]] : []),
      ['− 广告费（ACoS）', -price * pos(M.adsRate) / 100],
      ['− 退货损耗', -price * pos(P.returns) / 100],
      ['− 采购成本', -buy],
      ['− 头程运费', -firstLeg],
      ['− 尾程 / 履约配送', -fulfil],
      ...(other ? [['− 其他固定费', -other]] : []),
    ] : [];
    const profit = price > 0 ? price * vatK - price * varRate - fixed : NaN;
    const margin = price > 0 ? profit / price : NaN;
    const den0 = vatK - varRate;
    const breakEven = den0 > 0 ? fixed / den0 : NaN;
    const targetPrice = den0 - tm > 0 ? fixed / (den0 - tm) : NaN;
    // 在当前售价下要达到目标净利率，采购价最多能到多少
    const maxBuy = price > 0 ? price * (den0 - tm) - (firstLeg + fulfil + other) : NaN;

    const comps = parsePrices(M.competitors);
    const compMed = median(comps);

    /* ---------- 规则评分 ---------- */
    const factors = [];
    const refPrice = price > 0 ? price : compMed;
    const refMargin = refPrice > 0 ? (refPrice * vatK - refPrice * varRate - fixed) / refPrice : NaN;
    const f1 = Number.isFinite(refMargin) ? clamp(refMargin / 0.25, 0, 1) * 35 : 0;
    factors.push({ k: '利润空间', max: 35, v: f1,
      why: Number.isFinite(refMargin) ? `按 $${refPrice.toFixed(2)} 售价净利率 ${(refMargin * 100).toFixed(1)}%（25% 及以上满分）` : '未填售价或竞品价' });

    let f2 = 0, why2 = '未填竞品价格';
    if (comps.length && Number.isFinite(breakEven)) {
      const ratio = breakEven / compMed;
      f2 = clamp((1 - ratio) / 0.4, 0, 1) * 20;
      why2 = `保本价 $${breakEven.toFixed(2)} 是竞品中位价 $${compMed.toFixed(2)} 的 ${(ratio * 100).toFixed(0)}%（≤60% 满分）`;
    }
    factors.push({ k: '价格竞争力', max: 20, v: f2, why: why2 });

    const f3 = clamp(1 - Math.log(Math.max(chargeKg, 0.3) / 0.3) / Math.log(5 / 0.3), 0, 1) * 15 * (volKg > actualKg * 1.3 ? 0.7 : 1);
    factors.push({ k: '物流友好度', max: 15, v: f3,
      why: `计费重 ${chargeKg.toFixed(2)}kg${volKg > actualKg ? '（按体积重计）' : ''}，越轻越高` });

    let f4 = 7.5, why4 = '未填头部竞品评论数，按中性计';
    if (pos(M.topReviews) > 0) {
      const r = pos(M.topReviews);
      f4 = clamp(1 - Math.log10(Math.max(r, 50) / 50) / Math.log10(10000 / 50), 0, 1) * 15;
      why4 = `头部竞品约 ${r} 条评论（≤50 满分，≥10000 为 0）`;
    }
    factors.push({ k: '竞争强度', max: 15, v: f4, why: why4 });

    const D = M.diff || {};
    const dCount = ['structure', 'bundle', 'material', 'brand'].filter((k) => D[k]).length;
    factors.push({ k: '差异化', max: 15, v: dCount * 3.75, why: `已勾选 ${dCount}/4 项改良点` });

    const score = Math.round(factors.reduce((s, f) => s + f.v, 0));
    const tier = score >= 70 ? ['high', '高潜力'] : score >= 45 ? ['mid', '中等潜力'] : ['low', '红海谨慎'];

    return {
      P, platformName: base.name, full: !!base.full, actualKg, volKg, chargeKg, buy, buyCny, firstLeg, fulfil, fulfilAuto,
      other, fixed, varRate, vatK, price, lines, profit, margin, breakEven, targetPrice, maxBuy,
      comps, compMed, compMin: comps.length ? Math.min(...comps) : NaN, compMax: comps.length ? Math.max(...comps) : NaN,
      factors, score, tier,
    };
  }

  /* 依据数字给出可执行建议 */
  function suggestions(st, R, A) {
    const out = [];
    const fx = R.cost.fx;
    R.fabrics.forEach((f) => {
      (f.hints || []).forEach((h) => {
        const gain = `单件省布 ${h.savedM.toFixed(2)} 米（${(h.savedPct * 100).toFixed(0)}%${h.kind === 'size' ? `，约 ¥${(h.savedM * f.price).toFixed(2)}` : ''}）`;
        out.push(['省料', h.kind === 'width'
          ? `「${f.name}」若改用门幅 ≥ ${h.needW}cm 的同款布，${h.names.join('、')}每排可放 ${h.perRow} 片，${gain}；宽幅布单价通常更高，请按报价复核。`
          : `「${f.name}」${h.names.join('、')}的纬向净尺寸 ${h.net}cm 只要减少 ${h.reduce}cm` +
            (h.seamTo != null ? `（或缝份 ${h.seam}→${h.seamTo}cm）` : '') + `，门幅里每排就能放 ${h.perRow} 片，${gain}。`]);
      });
      if (!f.hints.length && f.pack.utilization > 0 && f.pack.utilization < 0.75)
        out.push(['省料', `「${f.name}」利用率 ${(f.pack.utilization * 100).toFixed(0)}%，可试把小裁片放进同一面料组套排，或提高“同床件数”看批量单耗。`]);
    });
    const c = R.cost;
    if (c.cost > 0 && c.fabricCost / c.cost > 0.6)
      out.push(['降本', `面料占总成本 ${(c.fabricCost / c.cost * 100).toFixed(0)}%，是最大成本项：面料单价每降 10%，总成本降约 ¥${(c.fabricCost * 0.1).toFixed(2)}。`]);
    if (A && A.price > 0) {
      if (A.profit < 0) out.push(['定价', `当前售价亏损 $${(-A.profit).toFixed(2)}/件：保本售价 $${A.breakEven.toFixed(2)}；达到 ${st.market.targetMargin}% 净利需 $${A.targetPrice.toFixed(2)}。`]);
      else if (A.margin < pos(st.market.targetMargin) / 100)
        out.push(['定价', `净利率 ${(A.margin * 100).toFixed(1)}% 低于目标 ${st.market.targetMargin}%：售价提到 $${A.targetPrice.toFixed(2)}，或采购价压到 $${A.maxBuy.toFixed(2)}（¥${(A.maxBuy * fx).toFixed(2)}）以内。`]);
      if (A.volKg > A.actualKg * 1.2)
        out.push(['物流', `体积重 ${A.volKg.toFixed(2)}kg 大于实重 ${A.actualKg.toFixed(2)}kg：真空压缩或折叠后缩小包装，可直接降低头程和尾程。`]);
      if (A.comps.length && A.price > A.compMax) out.push(['定价', `售价高于所有已填竞品（最高 $${A.compMax.toFixed(2)}），需要有明确差异化卖点支撑。`]);
    }
    const t = st.product.type;
    const tips = {
      rect: '户外罩类常见差评是大风吹落、积水、褪色：可加下摆抽绳/插扣、顶部支撑、抗 UV 涂层，并在主图标明尺寸测量方法。',
      square: '户外罩类常见差评是大风吹落、积水、褪色：可加下摆抽绳/插扣、顶部支撑、抗 UV 涂层。',
      round: '圆罩常见问题是尺寸不合、下摆松：主图给出“桌面直径 + 垂边”测量示意，下摆加松紧或抽绳。',
      bag: '包类竞争集中在容量和耐用：突出内袋分区、承重测试、提手加固，可做大中小套装。',
      cushion: '垫类常见差评是滑动、拉链坏、尺寸偏差：可加防滑底布、隐形拉链、尺寸公差说明。',
      storage: '收纳袋卖点在“可视、承重、透气”：加透明视窗、加固提手、多件套组合。',
    };
    if (tips[t]) out.push(['产品', tips[t]]);
    return out;
  }

  g.Market = { PLATFORMS, PARAM_KEYS, detect, parsePrices, analyze, suggestions };
})(window);
