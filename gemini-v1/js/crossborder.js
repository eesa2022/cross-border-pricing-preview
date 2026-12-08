(function (global) {
  'use strict';

  const PLATFORMS = {
    amazon_us: {
      name: 'Amazon 美国站 (FBA)',
      commissionRate: 0.15,
      affiliateRate: 0,
      firstLegUsdPerKg: 1.55,
      returnRate: 0.04,
      calcLastMileUsd(weightKg) {
        if (weightKg <= 0.25) return 3.65;
        if (weightKg <= 0.5) return 4.35;
        if (weightKg <= 1.0) return 5.45;
        if (weightKg <= 1.5) return 6.35;
        if (weightKg <= 2.5) return 7.40;
        return 7.40 + (weightKg - 2.5) * 1.15;
      }
    },
    amazon_eu: {
      name: 'Amazon 欧洲站 (FBA 含税预估)',
      commissionRate: 0.15,
      affiliateRate: 0,
      firstLegUsdPerKg: 1.90,
      returnRate: 0.045,
      calcLastMileUsd(weightKg) {
        if (weightKg <= 0.25) return 3.90;
        if (weightKg <= 0.5) return 4.65;
        if (weightKg <= 1.0) return 5.80;
        if (weightKg <= 2.0) return 7.10;
        return 7.10 + (weightKg - 2.0) * 1.25;
      }
    },
    tiktok_us: {
      name: 'TikTok Shop 美区 (自运营+达人)',
      commissionRate: 0.06,
      affiliateRate: 0.10,
      firstLegUsdPerKg: 1.50,
      returnRate: 0.05,
      calcLastMileUsd(weightKg) {
        if (weightKg <= 0.45) return 4.25;
        if (weightKg <= 0.9) return 5.40;
        if (weightKg <= 1.8) return 6.90;
        return 6.90 + (weightKg - 1.8) * 1.30;
      }
    },
    temu_semi: {
      name: 'Temu 半托管 (美欧海外仓)',
      commissionRate: 0.03,
      affiliateRate: 0,
      firstLegUsdPerKg: 1.35,
      returnRate: 0.035,
      calcLastMileUsd(weightKg) {
        if (weightKg <= 0.45) return 3.85;
        if (weightKg <= 1.0) return 4.95;
        if (weightKg <= 2.0) return 6.30;
        return 6.30 + (weightKg - 2.0) * 1.10;
      }
    },
    temu_full: {
      name: 'Temu 全托管 (国内仓供货核价)',
      commissionRate: 0.0,
      affiliateRate: 0,
      firstLegUsdPerKg: 0,
      returnRate: 0.02,
      isFullManaged: true,
      calcLastMileUsd() {
        return 0;
      }
    },
    aliexpress: {
      name: 'AliExpress 速卖通 (Choice/直发)',
      commissionRate: 0.08,
      affiliateRate: 0,
      firstLegUsdPerKg: 0,
      returnRate: 0.03,
      calcLastMileUsd(weightKg) {
        // 跨境直发专线按克重计费
        return Math.max(2.6, 1.6 + weightKg * 7.8);
      }
    },
    shein: {
      name: 'SHEIN 平台 / 半托管',
      commissionRate: 0.10,
      affiliateRate: 0,
      firstLegUsdPerKg: 1.45,
      returnRate: 0.04,
      calcLastMileUsd(weightKg) {
        if (weightKg <= 0.5) return 3.95;
        if (weightKg <= 1.0) return 5.10;
        return 5.10 + (weightKg - 1.0) * 1.20;
      }
    }
  };

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  /**
   * 从竞品链接自动识别平台及提取 URL 关键词线索
   */
  function parseCompetitorUrl(url) {
    const raw = String(url || '').trim();
    if (!raw) return { detectedPlatform: null, keywords: [] };

    const lower = raw.toLowerCase();
    let detectedPlatform = null;
    if (lower.includes('amazon.co.uk') || lower.includes('amazon.de') || lower.includes('amazon.fr')) {
      detectedPlatform = 'amazon_eu';
    } else if (lower.includes('amazon.')) {
      detectedPlatform = 'amazon_us';
    } else if (lower.includes('tiktok.com')) {
      detectedPlatform = 'tiktok_us';
    } else if (lower.includes('temu.com')) {
      detectedPlatform = 'temu_semi';
    } else if (lower.includes('aliexpress.')) {
      detectedPlatform = 'aliexpress';
    } else if (lower.includes('shein.')) {
      detectedPlatform = 'shein';
    }

    // 提取 URL slug 中的有意义英文材质/品类词
    const slugMatch = raw.replace(/^https?:\/\/[^/]+/i, '');
    const tokens = slugMatch
      .split(/[^a-zA-Z0-9]+/)
      .filter(t => t.length >= 3 && !['dp', 'gp', 'html', 'htm', 'www', 'com', 'view', 'product', 'item', 'ref'].includes(t.toLowerCase()));

    return {
      detectedPlatform,
      keywords: tokens.slice(0, 8)
    };
  }

  /**
   * 内置智能跨境测算与选品评估规则引擎（零延迟、纯离线可用）
   */
  function evaluateCrossBorder(context) {
    const {
      styleId,
      params,
      packingSummary,
      pricingSummary,
      cbInput
    } = context;

    const platKey = PLATFORMS[cbInput.platform] ? cbInput.platform : 'amazon_us';
    const plat = PLATFORMS[platKey];
    const usdRate = pricingSummary.usdRate || 7.2;

    // 默认采用 1% 普票出厂价作为跨境采购基准（也兼容对比 10% 含税含运费价）
    const supplyCostUsd = pricingSummary.plainTaxUsd;
    const supplyCostRmb = pricingSummary.plainTaxPrice;
    const vatSupplyUsd = pricingSummary.vatShippingUsd;

    // 预估单件打包毛重（面料净重 + 辅料克重 + 8%包材余量，支持用户手动覆盖）
    const autoWeightG = Math.max(80, Math.round((context.estimatedProductWeightG || 320) * 1.08));
    const finalWeightG = Number(cbInput.packageWeightG) > 0
      ? Math.round(Number(cbInput.packageWeightG))
      : autoWeightG;
    const weightKg = Number((finalWeightG / 1000).toFixed(3));

    // 目标竞品售价（若用户未填，按出厂美元价 × 3.8 倍生成市场基准参考价）
    const sellPriceUsd = Number(cbInput.competitorPriceUsd) > 0
      ? round2(cbInput.competitorPriceUsd)
      : round2(Math.max(9.99, supplyCostUsd * 3.8));

    const adRate = Math.max(0, Number(cbInput.adRatePercent ?? 12)) / 100;

    let firstLegUsd = 0;
    let lastMileUsd = 0;
    let commissionUsd = 0;
    let adCostUsd = 0;
    let returnCostUsd = 0;
    let netProfitUsd = 0;
    let netMarginPct = 0;
    let breakEvenUsd = 0;
    let recommendedMinUsd = 0;
    let recommendedMaxUsd = 0;

    if (plat.isFullManaged) {
      // Temu 全托管模式：平台核价通常要求 供货价 <= 终端零售价 / 3.0
      const targetSupplyCeilingUsd = round2(sellPriceUsd / 3.0);
      const domesticShipUsd = round2((pricingSummary.shippingPerUnit || 1.0) / usdRate);
      firstLegUsd = domesticShipUsd;
      returnCostUsd = round2(supplyCostUsd * plat.returnRate);
      netProfitUsd = round2(targetSupplyCeilingUsd - supplyCostUsd - domesticShipUsd - returnCostUsd + (pricingSummary.manualProfit / usdRate));
      netMarginPct = targetSupplyCeilingUsd > 0
        ? Number(((netProfitUsd / targetSupplyCeilingUsd) * 100).toFixed(1))
        : 0;
      breakEvenUsd = round2((pricingSummary.totalFactoryCost / usdRate + domesticShipUsd) * 3.0);
      recommendedMinUsd = round2(supplyCostUsd * 2.9);
      recommendedMaxUsd = round2(supplyCostUsd * 3.6);
    } else {
      firstLegUsd = round2(weightKg * plat.firstLegUsdPerKg);
      lastMileUsd = round2(plat.calcLastMileUsd(weightKg));
      const totalCommRate = plat.commissionRate + plat.affiliateRate;
      commissionUsd = round2(sellPriceUsd * totalCommRate);
      adCostUsd = round2(sellPriceUsd * adRate);
      returnCostUsd = round2(sellPriceUsd * plat.returnRate);

      const totalDeductions = supplyCostUsd + firstLegUsd + lastMileUsd + commissionUsd + adCostUsd + returnCostUsd;
      netProfitUsd = round2(sellPriceUsd - totalDeductions);
      netMarginPct = sellPriceUsd > 0
        ? Number(((netProfitUsd / sellPriceUsd) * 100).toFixed(1))
        : 0;

      const fixedUsd = supplyCostUsd + firstLegUsd + lastMileUsd;
      const varRate = Math.min(0.85, totalCommRate + adRate + plat.returnRate);
      breakEvenUsd = round2(fixedUsd / (1 - varRate));
      recommendedMinUsd = round2(fixedUsd / Math.max(0.15, 1 - varRate - 0.15));
      recommendedMaxUsd = round2(fixedUsd / Math.max(0.12, 1 - varRate - 0.25));
    }

    const netProfitRmb = round2(netProfitUsd * usdRate);
    const markupRatio = supplyCostUsd > 0 ? Number((sellPriceUsd / supplyCostUsd).toFixed(2)) : 0;

    // 计算 0~100 爆款潜力综合评分
    // 1) 毛利空间得分 (0~38)
    let marginScore = 10;
    if (netMarginPct >= 25) marginScore = 38;
    else if (netMarginPct >= 18) marginScore = 32;
    else if (netMarginPct >= 12) marginScore = 24;
    else if (netMarginPct >= 5) marginScore = 15;
    else if (netMarginPct < 0) marginScore = 4;

    // 2) 采销倍率得分 (0~24)
    let markupScore = 8;
    if (markupRatio >= 4.2) markupScore = 24;
    else if (markupRatio >= 3.4) markupScore = 20;
    else if (markupRatio >= 2.7) markupScore = 14;
    else markupScore = 7;

    // 3) 跨境轻小件物流友好度 (0~20)
    let weightScore = 10;
    if (weightKg <= 0.45) weightScore = 20;
    else if (weightKg <= 0.95) weightScore = 16;
    else if (weightKg <= 1.8) weightScore = 12;
    else weightScore = 8;

    // 4) 面料利用率与工艺差异化壁垒 (0~18)
    const avgUtil = packingSummary.orderedResults.length > 0
      ? packingSummary.orderedResults.reduce((s, r) => s + r.utilizationPercent, 0) / packingSummary.orderedResults.length
      : 75;
    let craftScore = avgUtil >= 80 ? 10 : avgUtil >= 68 ? 8 : 5;
    const spText = String(cbInput.sellingPoints || '');
    if (spText.length >= 10) craftScore += 5;
    if (packingSummary.orderedResults.length >= 2) craftScore += 3; // 多面料复合结构壁垒更高
    craftScore = Math.min(18, craftScore);

    const totalScore = Math.max(12, Math.min(98, Math.round(marginScore + markupScore + weightScore + craftScore)));

    let verdictLabel = '中等潜力 · 建议优化细节测款';
    let verdictClass = 'verdict-mid';
    if (totalScore >= 76 && netMarginPct >= 16) {
      verdictLabel = '高潜力爆款 · 利润与倍率健康';
      verdictClass = 'verdict-high';
    } else if (totalScore < 55 || netMarginPct < 6) {
      verdictLabel = '红海谨慎 · 毛利偏薄需调价降本';
      verdictClass = 'verdict-low';
    }

    // 动态生成针对性的版房降本 & 差异化产品改良建议
    const suggestions = [];

    // 1. 排料利用率精准反馈
    for (const r of packingSummary.orderedResults) {
      if (r.pieceCount > 0 && r.utilizationPercent < 74) {
        suggestions.push(
          `【版房省料优化】「${r.fabricName}」当前门幅利用率仅 ${r.utilizationPercent}%（损耗 ${r.wastePercent}%）。建议微调长/宽尺寸 2~4cm 或将内袋/提手等小裁片套排在余料区，预计单件可省布 8%~14%。`
        );
      } else if (r.pieceCount > 0 && r.utilizationPercent >= 84) {
        suggestions.push(
          `【排料优势显著】「${r.fabricName}」门幅利用率高达 ${r.utilizationPercent}%，几乎无大块边角余料浪费，工厂大货成本极具竞争力。`
        );
      }
      if (r.warnings && r.warnings.length > 0) {
        suggestions.push(
          `【超宽拼接提醒】检测到裁片超出 ${r.rollWidthCm}cm 门幅触发拼接，户外防水类产品务必在拼缝处增加 PU 热封压胶条，避免跨境买家因漏水给 1 星差评。`
        );
      }
    }

    // 2. 品类专属差异化改良建议
    if (styleId === 'rect_cover' || styleId === 'square_cover' || styleId === 'round_cover') {
      suggestions.push(
        '【痛点改良升级】欧美户外罩差评集中在“大风吹飞、积水塌陷、褪色撕裂”：建议增配 4 角防风插扣绑带 + 侧边防冷凝水透气窗 + 附赠同面料小收纳袋（可用排料边角余料零成本制作！）。'
      );
    } else if (styleId === 'bag') {
      suggestions.push(
        '【箱包溢价设计】海外消费者高度关注承重与分区收纳：建议提手根部采用十字方框打枣加固（详情页标注承重 15kg+），并在内衬增加水杯松紧侧袋或钥匙挂扣以拉开与低价白牌差距。'
      );
    } else if (styleId === 'cushion') {
      suggestions.push(
        '【垫类跨境策略】建议采用“外套可拆洗隐形拉链 + 底部防滑滴塑布拼接”双面料结构；仅售卖垫套（2件装/4件装 Bundle）可大幅降低海运体积重，毛利率通常比含芯发货高 12% 以上。'
      );
    } else if (styleId === 'storage_bag') {
      suggestions.push(
        '【套装拉高客单】单只收纳袋客单价偏低易被尾程运费吃掉利润（当前尾程占比高），强烈建议组合为 3只装 / 5只装家庭收纳套装售卖，平摊尾程配送费后净利率可提升 10%~18%。'
      );
    }

    // 3. 重量卡档建议
    if (finalWeightG > 450 && finalWeightG <= 530) {
      suggestions.push(
        `【物流卡档降费】当前预估打包重 ${finalWeightG}g 刚好跨过 450g/1lb 轻小件计费档位！若能改用轻量化包装袋或微调克重控制在 445g 以内，尾程每单可立省约 $0.70~$1.10（折合 ¥5~¥8 纯利润）。`
      );
    }

    // 整体行动总结
    let actionSummary = '';
    if (netMarginPct >= 18) {
      actionSummary = `当前 1% 普票出厂价 $${supplyCostUsd} (¥${supplyCostRmb})，对应 ${plat.name} 售价 $${sellPriceUsd}（采销倍率 ${markupRatio}x），扣除头尾程物流、佣金及 ${(adRate * 100).toFixed(0)}% 广告费后，单件预估净赚 $${netProfitUsd} (¥${netProfitRmb}，净利率 ${netMarginPct}%)。财务模型健康，建议锁定当前版型打样制作 50~100 件小批量测款。`;
    } else if (netMarginPct >= 6) {
      actionSummary = `当前单件跨境净利 $${netProfitUsd} (净利率 ${netMarginPct}%)，处于微利区间，抗广告波动能力较弱。建议：① 终端定价上调至 $${recommendedMinUsd}~$${recommendedMaxUsd} 区间；或 ② 采用 2 件装组合包摊薄 $${lastMileUsd} 尾程运费后再正式备货。`;
    } else {
      actionSummary = `风险预警：按售价 $${sellPriceUsd} 测算单件净利为 $${netProfitUsd} (${netMarginPct}%)，低于保本安全线 $${breakEvenUsd}！请勿直接盲目备货，需将终端售价提高至 $${recommendedMinUsd} 以上，或更换高性价比面料/缩减超门幅损耗将出厂价压降至 $${round2(sellPriceUsd / 3.8)} 以内。`;
    }

    return {
      source: 'builtin',
      platformName: plat.name,
      isFullManaged: Boolean(plat.isFullManaged),
      totalScore,
      verdictLabel,
      verdictClass,
      subScores: {
        marginScore,
        markupScore,
        weightScore,
        craftScore
      },
      financials: {
        sellPriceUsd,
        supplyCostUsd,
        supplyCostRmb,
        vatSupplyUsd,
        finalWeightG,
        autoWeightG,
        weightKg,
        firstLegUsd,
        lastMileUsd,
        commissionUsd,
        adCostUsd,
        returnCostUsd,
        netProfitUsd,
        netProfitRmb,
        netMarginPct,
        markupRatio,
        breakEvenUsd,
        recommendedMinUsd,
        recommendedMaxUsd
      },
      suggestions,
      actionSummary
    };
  }

  /**
   * 调用用户配置的自定义大模型 API（OpenAI / DeepSeek / Gemini 兼容格式）进行深度选品分析
   */
  async function runLLMDeepAnalysis(baseResult, context, llmConfig) {
    const endpoint = String(llmConfig.endpoint || '').trim();
    const apiKey = String(llmConfig.apiKey || '').trim();
    const model = String(llmConfig.model || 'deepseek-chat').trim();

    if (!endpoint || !apiKey) {
      throw new Error('请先在 AI 配置栏填入有效的 API 接口地址与 API Key');
    }

    const prompt = `你是一位资深跨境电商选品总监与箱包家纺工厂核价专家。请基于以下真实算料核价数据，对目标跨境商品进行深度评估，并严格返回 JSON 对象（不要包含 Markdown 代码块包裹）：

【产品与算料数据】
- 款式类别：${context.styleName}，规格参数：L=${context.params.L}cm, W=${context.params.W}cm, H=${context.params.H}cm, D=${context.params.D}cm
- 面料配置：${context.packingSummary.orderedResults.map(r => `${r.fabricName}(门幅${r.rollWidthCm}cm, 单件耗布${r.usedLengthM}m, 利用率${r.utilizationPercent}%, 面料成本¥${r.fabricCost})`).join('；')}
- 成本与报价：工厂总成本 ¥${context.pricingSummary.totalFactoryCost} ($${context.pricingSummary.factoryCostUsd})，1%普票出厂价 ¥${context.pricingSummary.plainTaxPrice} ($${context.pricingSummary.plainTaxUsd})，10%含税含运费价 ¥${context.pricingSummary.vatShippingPrice} ($${context.pricingSummary.vatShippingUsd})
- 预估打包重量：${baseResult.financials.finalWeightG}g

【目标跨境平台与竞品信息】
- 目标平台：${baseResult.platformName}
- 竞品链接：${context.cbInput.url || '未提供具体链接'}
- 目标/竞品售价：$${baseResult.financials.sellPriceUsd} USD
- 补充卖点与材质信息：${context.cbInput.sellingPoints || '无额外补充'}
- 规则引擎初步测算：单件净利 $${baseResult.financials.netProfitUsd} (净利率 ${baseResult.financials.netMarginPct}%)，保本售价 $${baseResult.financials.breakEvenUsd}

请返回如下 JSON 结构：
{
  "score": 0到100之间的整数评分,
  "verdictLabel": "简短判定标签，如 高潜力爆款 / 中等稳健款 / 红海低毛利谨慎",
  "suggestions": ["具体可落地的面料/辅料/尺寸省料/套装差异化改良建议1", "建议2", "建议3", "建议4"],
  "actionSummary": "结合真实出厂价、平台费用与市场竞争格局的120字以内选品行动总结"
}`;

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        temperature: 0.4,
        messages: [
          { role: 'system', content: '你只输出合法的 JSON 对象，不输出任何多余解释文字。' },
          { role: 'user', content: prompt }
        ]
      })
    });

    if (!resp.ok) {
      const errTxt = await resp.text().catch(() => '');
      throw new Error(`大模型 API 请求失败 (HTTP ${resp.status}): ${errTxt.slice(0, 120)}`);
    }

    const data = await resp.json();
    const rawContent = data?.choices?.[0]?.message?.content || '';
    const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('大模型返回内容未能解析为结构化 JSON');
    }

    const parsed = JSON.parse(jsonMatch[0]);
    const aiScore = Math.max(5, Math.min(99, Number(parsed.score) || baseResult.totalScore));
    let verdictClass = 'verdict-mid';
    if (aiScore >= 75) verdictClass = 'verdict-high';
    else if (aiScore < 55) verdictClass = 'verdict-low';

    return {
      ...baseResult,
      source: 'llm',
      llmModel: model,
      totalScore: aiScore,
      verdictLabel: parsed.verdictLabel || baseResult.verdictLabel,
      verdictClass,
      suggestions: Array.isArray(parsed.suggestions) && parsed.suggestions.length > 0
        ? parsed.suggestions
        : baseResult.suggestions,
      actionSummary: parsed.actionSummary || baseResult.actionSummary
    };
  }

  const exported = {
    PLATFORMS,
    parseCompetitorUrl,
    evaluateCrossBorder,
    runLLMDeepAnalysis
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (global) {
    global.CrossBorderEngine = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
