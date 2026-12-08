(function (global) {
  'use strict';

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  /**
   * 计算辅料明细与总费用、总克重
   */
  function computeAccessories(accessories) {
    let totalCost = 0;
    let totalWeightG = 0;
    const items = (accessories || []).map(acc => {
      const price = Math.max(0, Number(acc.price) || 0);
      const usage = Math.max(0, Number(acc.usage) || 0);
      const weightG = Math.max(0, Number(acc.weightG) || 0);
      const subtotal = acc.enabled ? round2(price * usage) : 0;
      if (acc.enabled) {
        totalCost += subtotal;
        totalWeightG += weightG;
      }
      return {
        ...acc,
        price,
        usage,
        subtotal
      };
    });

    return {
      items,
      totalAccessoryCost: round2(totalCost),
      totalAccessoryWeightG: Math.round(totalWeightG)
    };
  }

  /**
   * 计算单道工序金额
   */
  function calcProcessRow(proc, totalCutPiecesCount) {
    if (!proc.enabled) return 0;
    const rate = Math.max(0, Number(proc.rate) || 0);
    const qty = Math.max(0, Number(proc.qty) || 0);

    switch (proc.mode) {
      case 'per_piece':
        // 元/片 × 实际下料总片数
        return round2(rate * Math.max(1, totalCutPiecesCount || 1));
      case 'hourly':
        // 工时(分钟) × 时薪(元/小时)
        return round2((qty / 60) * rate);
      case 'per_spot':
        // 元/处 × 处数
        return round2(rate * qty);
      case 'amortized':
        // 总费用 ÷ 订单数量
        return qty > 0 ? round2(rate / qty) : round2(rate);
      case 'per_unit':
      default:
        // 元/件
        return round2(rate);
    }
  }

  /**
   * 计算全部加工与人工费用
   */
  function computeProcesses(processes, totalCutPiecesCount) {
    let totalProcessCost = 0;
    const items = (processes || []).map(proc => {
      const subtotal = calcProcessRow(proc, totalCutPiecesCount);
      if (proc.enabled) {
        totalProcessCost += subtotal;
      }
      return {
        ...proc,
        subtotal
      };
    });

    return {
      items,
      totalProcessCost: round2(totalProcessCost)
    };
  }

  /**
   * 模块 05：实时核价全链路汇总计算
   */
  function computePricingSummary(fabricCost, accessoryCost, processCost, config) {
    const cfg = Object.assign({
      wastageRate: 3,
      wastageScope: 'all_base',      // 'all_base' | 'material_only'
      profitMode: 'percent',         // 'percent' | 'fixed'
      profitValue: 18,
      shippingPerUnit: 1.0,
      taxFormulaMode: 'multiply',    // 'multiply' (乘法加点) | 'divide' (除法倒扣)
      shippingInTaxBase: true,       // true: (未税+运费)×(1+税率) | false: 未税×(1+税率)+运费
      plainTaxRate: 1,               // 默认 1% 普票
      vatTaxRate: 10,                // 默认 10% 含增值税
      usdRate: 7.20
    }, config || {});

    const fCost = Math.max(0, Number(fabricCost) || 0);
    const aCost = Math.max(0, Number(accessoryCost) || 0);
    const pCost = Math.max(0, Number(processCost) || 0);

    const baseCost = round2(fCost + aCost + pCost);

    const wastageRate = Math.max(0, Number(cfg.wastageRate) || 0);
    const wastageBase = cfg.wastageScope === 'material_only'
      ? round2(fCost + aCost)
      : baseCost;
    const wastageAmount = round2(wastageBase * (wastageRate / 100));

    const totalFactoryCost = round2(baseCost + wastageAmount);

    const profitVal = Number(cfg.profitValue) || 0;
    let manualProfit = 0;
    if (cfg.profitMode === 'fixed') {
      manualProfit = round2(profitVal);
    } else {
      manualProfit = round2(totalFactoryCost * (profitVal / 100));
    }

    const untaxedPrice = round2(Math.max(0, totalFactoryCost + manualProfit));
    const profitMarginOnUntaxed = untaxedPrice > 0
      ? Number(((manualProfit / untaxedPrice) * 100).toFixed(1))
      : 0;

    const rPlain = Math.min(0.95, Math.max(0, (Number(cfg.plainTaxRate) || 1) / 100));
    const rVat = Math.min(0.95, Math.max(0, (Number(cfg.vatTaxRate) || 10) / 100));
    const ship = Math.max(0, Number(cfg.shippingPerUnit) || 0);

    let plainTaxPrice = 0;
    let plainFormulaDesc = '';
    if (cfg.taxFormulaMode === 'divide') {
      plainTaxPrice = round2(untaxedPrice / (1 - rPlain));
      plainFormulaDesc = `未税价 ÷ ${(1 - rPlain).toFixed(2)}`;
    } else {
      plainTaxPrice = round2(untaxedPrice * (1 + rPlain));
      plainFormulaDesc = `未税价 × ${(1 + rPlain).toFixed(2)}`;
    }

    let vatShippingPrice = 0;
    let vatFormulaDesc = '';
    if (cfg.shippingInTaxBase) {
      if (cfg.taxFormulaMode === 'divide') {
        vatShippingPrice = round2((untaxedPrice + ship) / (1 - rVat));
        vatFormulaDesc = `(未税价 + 运费¥${ship}) ÷ ${(1 - rVat).toFixed(2)}`;
      } else {
        vatShippingPrice = round2((untaxedPrice + ship) * (1 + rVat));
        vatFormulaDesc = `(未税价 + 运费¥${ship}) × ${(1 + rVat).toFixed(2)}`;
      }
    } else {
      if (cfg.taxFormulaMode === 'divide') {
        vatShippingPrice = round2(untaxedPrice / (1 - rVat) + ship);
        vatFormulaDesc = `未税价 ÷ ${(1 - rVat).toFixed(2)} + 运费¥${ship}`;
      } else {
        vatShippingPrice = round2(untaxedPrice * (1 + rVat) + ship);
        vatFormulaDesc = `未税价 × ${(1 + rVat).toFixed(2)} + 运费¥${ship}`;
      }
    }

    const usdRate = Math.max(0.1, Number(cfg.usdRate) || 7.2);
    const untaxedUsd = round2(untaxedPrice / usdRate);
    const plainTaxUsd = round2(plainTaxPrice / usdRate);
    const vatShippingUsd = round2(vatShippingPrice / usdRate);
    const factoryCostUsd = round2(totalFactoryCost / usdRate);

    // 占比（基于总成本 totalFactoryCost）
    const denom = totalFactoryCost > 0 ? totalFactoryCost : 1;
    const shares = {
      fabricPct: totalFactoryCost > 0 ? Number(((fCost / denom) * 100).toFixed(1)) : 0,
      accessoryPct: totalFactoryCost > 0 ? Number(((aCost / denom) * 100).toFixed(1)) : 0,
      processPct: totalFactoryCost > 0 ? Number(((pCost / denom) * 100).toFixed(1)) : 0,
      wastagePct: totalFactoryCost > 0 ? Number(((wastageAmount / denom) * 100).toFixed(1)) : 0
    };

    return {
      fabricCost: fCost,
      accessoryCost: aCost,
      processCost: pCost,
      baseCost,
      wastageRate,
      wastageBase,
      wastageAmount,
      totalFactoryCost,
      factoryCostUsd,
      manualProfit,
      profitMarginOnUntaxed,
      untaxedPrice,
      untaxedUsd,
      shippingPerUnit: ship,
      plainTaxRate: Number(cfg.plainTaxRate) || 1,
      vatTaxRate: Number(cfg.vatTaxRate) || 10,
      plainTaxPrice,
      plainTaxUsd,
      plainFormulaDesc,
      vatShippingPrice,
      vatShippingUsd,
      vatFormulaDesc,
      usdRate,
      shares
    };
  }

  const exported = {
    computeAccessories,
    computeProcesses,
    computePricingSummary
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (global) {
    global.PricingEngine = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
