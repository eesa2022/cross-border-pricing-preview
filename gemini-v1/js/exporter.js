(function (global) {
  'use strict';

  // ---------------- Pure JS CRC32 & Stored ZIP (.xlsx) Builder ----------------
  const CRC_TABLE = (function () {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function strToUtf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(str);
    }
    const utf8 = unescape(encodeURIComponent(str));
    const arr = new Uint8Array(utf8.length);
    for (let i = 0; i < utf8.length; i++) arr[i] = utf8.charCodeAt(i);
    return arr;
  }

  function createStoredZip(files) {
    // files: [{ name: 'xl/workbook.xml', content: '...' }]
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const file of files) {
      const nameBytes = strToUtf8Bytes(file.name);
      const dataBytes = typeof file.content === 'string' ? strToUtf8Bytes(file.content) : file.content;
      const crc = crc32(dataBytes);
      const size = dataBytes.length;

      // Local file header (30 bytes + name + data)
      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);      // version needed
      lv.setUint16(6, 0x0800, true);  // UTF-8 flag
      lv.setUint16(8, 0, true);       // compression: 0 (stored)
      lv.setUint16(10, 0, true);      // mod time
      lv.setUint16(12, 0x5821, true); // mod date
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);

      localParts.push(lh, dataBytes);

      // Central directory header (46 bytes + name)
      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0x5821, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);

      centralParts.push(ch);
      offset += lh.length + size;
    }

    let centralSize = 0;
    for (const c of centralParts) centralSize += c.length;

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const totalLen = offset + centralSize + 22;
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const p of localParts) { out.set(p, pos); pos += p.length; }
    for (const p of centralParts) { out.set(p, pos); pos += p.length; }
    out.set(eocd, pos);
    return out;
  }

  function escXml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function colName(idx) {
    // 0 -> A, 25 -> Z, 26 -> AA
    let s = '';
    let n = idx;
    while (n >= 0) {
      s = String.fromCharCode((n % 26) + 65) + s;
      n = Math.floor(n / 26) - 1;
    }
    return s;
  }

  /**
   * rows: array of array of { v: value, s?: styleIndex } or primitive
   * styleIndex:
   *  0 = normal
   *  1 = title bold 14pt
   *  2 = section header fill blue
   *  3 = table header gray bold
   *  4 = highlight currency bold
   */
  function buildWorksheetXml(rows, colWidths) {
    let colsXml = '<cols>';
    colWidths.forEach((w, i) => {
      colsXml += `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`;
    });
    colsXml += '</cols>';

    let sheetData = '<sheetData>';
    rows.forEach((row, rIdx) => {
      const rNum = rIdx + 1;
      sheetData += `<row r="${rNum}">`;
      row.forEach((cell, cIdx) => {
        if (cell === null || cell === undefined || cell === '') return;
        const isObj = typeof cell === 'object' && cell !== null;
        const rawVal = isObj ? cell.v : cell;
        const styleIdx = isObj && cell.s !== undefined ? cell.s : 0;
        const ref = `${colName(cIdx)}${rNum}`;

        if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
          sheetData += `<c r="${ref}" s="${styleIdx}"><v>${rawVal}</v></c>`;
        } else {
          sheetData += `<c r="${ref}" s="${styleIdx}" t="inlineStr"><is><t>${escXml(rawVal)}</t></is></c>`;
        }
      });
      sheetData += '</row>';
    });
    sheetData += '</sheetData>';

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${colsXml}
  ${sheetData}
</worksheet>`;
  }

  function buildStylesXml() {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="4">
    <font><sz val="11"/><color rgb="FF0F172A"/><name val="PingFang SC"/></font>
    <font><b/><sz val="14"/><color rgb="FF1E3A8A"/><name val="PingFang SC"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="PingFang SC"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="PingFang SC"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF2563EB"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFECFDF5"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
  </cellXfs>
</styleSheet>`;
  }

  /**
   * 生成包含双工作表（对外客户报价单 + 内部详细成本核算表）的原生 .xlsx 二进制字节流
   */
  function generateQuotationXlsxBytes(exportBundle) {
    const {
      schemeName,
      styleName,
      dimText,
      quoteMeta,
      packingSummary,
      pieces,
      accessoriesResult,
      processesResult,
      pricingSummary,
      cbEvaluation
    } = exportBundle;

    const dateStr = new Date().toISOString().slice(0, 10);

    // Sheet 1: 对外客户报价单 (隐藏内部利润率与工序底价)
    const s1 = [
      [{ v: `${quoteMeta.companyName || '智能布艺箱包工厂'} — 产品报价单 (Quotation)`, s: 1 }],
      ['报价单号', quoteMeta.quoteNo || `QT-${dateStr.replace(/-/g, '')}`, '报价日期', dateStr, '报价有效期', quoteMeta.validDays || '15天'],
      ['客户名称', quoteMeta.clientName || '尊敬的客户', '核算汇率 (RMB/USD)', pricingSummary.usdRate, '预估单件净重(g)', exportBundle.estimatedWeightG],
      [],
      [{ v: '一、产品基本信息与主辅料规格', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }],
      [{ v: '产品方案名称', s: 3 }, schemeName, { v: '款式结构类别', s: 3 }, styleName, { v: '成品规格尺寸', s: 3 }, dimText],
      [{ v: '采用面料组合', s: 3 }, packingSummary.orderedResults.map(r => `${r.fabricName}(门幅${r.rollWidthCm}cm${r.gsm ? ', ' + r.gsm + 'g/㎡' : ''})`).join(' + '), '', '', '', ''],
      [{ v: '主要辅料配置', s: 3 }, accessoriesResult.items.filter(a => a.enabled).map(a => `${a.name}(${a.spec})`).join('、') || '标准车缝辅料', '', '', '', ''],
      [],
      [{ v: '二、阶梯/多税制出厂报价明细', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }],
      [{ v: '报价口径', s: 3 }, { v: '人民币单价 (RMB ¥)', s: 3 }, { v: '美元折算价 (USD $)', s: 3 }, { v: '起订量 (MOQ)', s: 3 }, { v: '计税与运费说明', s: 3 }, { v: '备注', s: 3 }],
      ['出厂未税报价 (EXW 未税)', pricingSummary.untaxedPrice, pricingSummary.untaxedUsd, Number(quoteMeta.moq) || 500, '不含税票、不含运费', '工厂自提价'],
      [{ v: `${pricingSummary.plainTaxRate}% 普票含税出厂价`, s: 4 }, { v: pricingSummary.plainTaxPrice, s: 4 }, { v: pricingSummary.plainTaxUsd, s: 4 }, { v: Number(quoteMeta.moq) || 500, s: 4 }, { v: `含 ${pricingSummary.plainTaxRate}% 普通发票 (${pricingSummary.plainFormulaDesc})`, s: 4 }, { v: '跨境采购常用', s: 4 }],
      [{ v: `${pricingSummary.vatTaxRate}% 增值税含运费到仓价`, s: 4 }, { v: pricingSummary.vatShippingPrice, s: 4 }, { v: pricingSummary.vatShippingUsd, s: 4 }, { v: Number(quoteMeta.moq) || 500, s: 4 }, { v: `含 ${pricingSummary.vatTaxRate}% 专票及国内进仓运费 (${pricingSummary.vatFormulaDesc})`, s: 4 }, { v: '一般纳税人退税适用', s: 4 }],
      [],
      ['打样周期与备注说明', quoteMeta.remarks || '打样周期 3~5 天，大货交期 12~18 天；以上报价基于当前面料行情测算。']
    ];

    // Sheet 2: 内部详细成本核算及裁片排料表
    const s2 = [
      [{ v: `内部成本核算与算料明细表 — ${schemeName}`, s: 1 }],
      ['导出时间', new Date().toLocaleString('zh-CN'), '款式模板', styleName, '成品尺寸', dimText],
      [],
      [{ v: '【模块 05】全链路成本与利润核价汇总', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }],
      [{ v: '核算项目', s: 3 }, { v: '金额 (RMB ¥)', s: 3 }, { v: '折合美元 (USD $)', s: 3 }, { v: '占总成本比例', s: 3 }, { v: '计算公式与口径说明', s: 3 }, ''],
      ['1. 面料总成本', pricingSummary.fabricCost, Number((pricingSummary.fabricCost / pricingSummary.usdRate).toFixed(2)), `${pricingSummary.shares.fabricPct}%`, '按各面料 2D 门幅智能排料实际耗布米数汇总', ''],
      ['2. 辅料总费用', pricingSummary.accessoryCost, Number((pricingSummary.accessoryCost / pricingSummary.usdRate).toFixed(2)), `${pricingSummary.shares.accessoryPct}%`, '已启用辅料 单价×用量 汇总', ''],
      ['3. 加工与人工总费用', pricingSummary.processCost, Number((pricingSummary.processCost / pricingSummary.usdRate).toFixed(2)), `${pricingSummary.shares.processPct}%`, '裁剪+车缝+特种工艺+后道包装分摊汇总', ''],
      ['基础成本合计', pricingSummary.baseCost, Number((pricingSummary.baseCost / pricingSummary.usdRate).toFixed(2)), '-', '面料 + 辅料 + 加工人工', ''],
      [`生产损耗金额 (${pricingSummary.wastageRate}%)`, pricingSummary.wastageAmount, Number((pricingSummary.wastageAmount / pricingSummary.usdRate).toFixed(2)), `${pricingSummary.shares.wastagePct}%`, `损耗计提基数: ¥${pricingSummary.wastageBase}`, ''],
      [{ v: '出厂总成本 (保本底价)', s: 4 }, { v: pricingSummary.totalFactoryCost, s: 4 }, { v: pricingSummary.factoryCostUsd, s: 4 }, { v: '100%', s: 4 }, { v: '基础成本 + 损耗金额', s: 4 }, ''],
      ['工厂目标利润', pricingSummary.manualProfit, Number((pricingSummary.manualProfit / pricingSummary.usdRate).toFixed(2)), `未税毛利率 ${pricingSummary.profitMarginOnUntaxed}%`, '手动设定利润额', ''],
      ['未税利润价', pricingSummary.untaxedPrice, pricingSummary.untaxedUsd, '-', '总成本 + 手动利润', ''],
      [`${pricingSummary.plainTaxRate}% 普票利润价`, pricingSummary.plainTaxPrice, pricingSummary.plainTaxUsd, '-', pricingSummary.plainFormulaDesc, ''],
      [`${pricingSummary.vatTaxRate}% 含增值税+运费价`, pricingSummary.vatShippingPrice, pricingSummary.vatShippingUsd, '-', pricingSummary.vatFormulaDesc, ''],
      [],
      [{ v: '【模块 02-A】多面料 2D 智能排料耗布汇总', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }],
      [{ v: '面料名称', s: 3 }, { v: '门幅宽度(cm)', s: 3 }, { v: '单价(元/米)', s: 3 }, { v: '单件实际耗布(米)', s: 3 }, { v: '排料利用率(%)', s: 3 }, { v: '面料小计(元)', s: 3 }]
    ];

    for (const r of packingSummary.orderedResults) {
      s2.push([r.fabricName, r.rollWidthCm, r.pricePerMeter, r.usedLengthM, `${r.utilizationPercent}% (损耗${r.wastePercent}%)`, r.fabricCost]);
    }

    s2.push([]);
    s2.push([{ v: '【模块 02-B】裁片明细清单', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }]);
    s2.push([{ v: '裁片名称', s: 3 }, { v: '所属面料', s: 3 }, { v: '净尺寸 长×宽(cm)', s: 3 }, { v: '单边缝份(cm)', s: 3 }, { v: '下料毛尺寸(cm)', s: 3 }, { v: '数量(片) & 旋转', s: 3 }]);
    const fabNameMap = {};
    packingSummary.orderedResults.forEach(r => { fabNameMap[r.fabricId] = r.fabricName; });
    for (const p of pieces) {
      const cutL = Number((Number(p.netL) + 2 * Number(p.seam)).toFixed(2));
      const cutW = Number((Number(p.netW) + 2 * Number(p.seam)).toFixed(2));
      s2.push([
        p.name,
        fabNameMap[p.fabricId] || '主面料',
        `${p.netL} × ${p.netW}`,
        Number(p.seam),
        `${cutL} × ${cutW}`,
        `${p.qty} 片 (${p.allowRotate ? '允许90°旋转' : '锁定经纬向'})`
      ]);
    }

    s2.push([]);
    s2.push([{ v: '【模块 03】辅料核算明细', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }]);
    s2.push([{ v: '启用状态', s: 3 }, { v: '辅料名称', s: 3 }, { v: '规格说明', s: 3 }, { v: '单价(元)', s: 3 }, { v: '单件用量/单位', s: 3 }, { v: '小计(元)', s: 3 }]);
    for (const a of accessoriesResult.items) {
      s2.push([a.enabled ? '启用' : '未启用', a.name, a.spec, a.price, `${a.usage} ${a.unit}`, a.subtotal]);
    }

    s2.push([]);
    s2.push([{ v: '【模块 04】加工与人工细化工序', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }]);
    s2.push([{ v: '阶段分类', s: 3 }, { v: '工序名称', s: 3 }, { v: '计价模式', s: 3 }, { v: '单价/总费', s: 3 }, { v: '数量/工时参数', s: 3 }, { v: '单件小计(元)', s: 3 }]);
    for (const pr of processesResult.items) {
      if (!pr.enabled) continue;
      s2.push([pr.category, pr.name, pr.mode, pr.rate, pr.qty, pr.subtotal]);
    }

    if (cbEvaluation) {
      s2.push([]);
      s2.push([{ v: '【模块 06】跨境选品毛利评估摘要', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }, { v: '', s: 2 }]);
      s2.push(['目标跨境平台', cbEvaluation.platformName, '爆款潜力评分', `${cbEvaluation.totalScore} 分 (${cbEvaluation.verdictLabel})`, '竞品售价(USD)', cbEvaluation.financials.sellPriceUsd]);
      s2.push(['单件跨境净毛利(USD)', cbEvaluation.financials.netProfitUsd, '折合人民币净利(¥)', cbEvaluation.financials.netProfitRmb, '跨境净利率(%)', `${cbEvaluation.financials.netMarginPct}%`]);
      s2.push(['行动总结建议', cbEvaluation.actionSummary, '', '', '', '']);
    }

    const sheet1Xml = buildWorksheetXml(s1, [24, 24, 22, 18, 34, 22]);
    const sheet2Xml = buildWorksheetXml(s2, [26, 22, 22, 18, 32, 24]);

    const files = [
      {
        name: '[Content_Types].xml',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`
      },
      {
        name: '_rels/.rels',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
      },
      {
        name: 'xl/workbook.xml',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="对外客户报价单" sheetId="1" r:id="rId1"/>
    <sheet name="内部成本核算及排料明细" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
      },
      {
        name: 'xl/styles.xml',
        content: buildStylesXml()
      },
      {
        name: 'xl/worksheets/sheet1.xml',
        content: sheet1Xml
      },
      {
        name: 'xl/worksheets/sheet2.xml',
        content: sheet2Xml
      }
    ];

    return createStoredZip(files);
  }

  function downloadBlob(bytesOrStr, filename, mimeType) {
    const blob = new Blob([bytesOrStr], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 200);
  }

  /**
   * 渲染可打印 / 另存为 PDF 的标准报价单 HTML（支持切换：对外客户报价单 vs 内部详细成本核算表）
   */
  function renderPrintableQuoteHTML(exportBundle, viewMode) {
    const {
      schemeName,
      styleName,
      dimText,
      quoteMeta,
      packingSummary,
      pieces,
      accessoriesResult,
      processesResult,
      pricingSummary
    } = exportBundle;

    const isExternal = viewMode === 'external';
    const dateStr = new Date().toISOString().slice(0, 10);

    const fabricSummaryHtml = packingSummary.orderedResults.map(r =>
      `${r.fabricName}（门幅 ${r.rollWidthCm}cm${r.gsm ? ` / ${r.gsm}g/㎡` : ''}${!isExternal ? `，耗布 ${r.usedLengthM}m，利用率 ${r.utilizationPercent}%，¥${r.fabricCost}` : ''}）`
    ).join('<br/>');

    const enabledAcc = accessoriesResult.items.filter(a => a.enabled);
    const enabledProc = processesResult.items.filter(p => p.enabled);

    let internalDetailsHtml = '';
    if (!isExternal) {
      const fabMap = {};
      packingSummary.orderedResults.forEach(r => { fabMap[r.fabricId] = r.fabricName; });

      internalDetailsHtml = `
        <h4 style="margin:14px 0 6px;font-size:13.5px;color:#1e3a8a;">二、内部成本构成与利润拆解</h4>
        <table>
          <thead>
            <tr>
              <th>面料总成本</th>
              <th>辅料总费用</th>
              <th>加工与人工费</th>
              <th>损耗 (${pricingSummary.wastageRate}%)</th>
              <th>出厂总成本 (底价)</th>
              <th>设定利润</th>
              <th>未税利润价</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>¥${pricingSummary.fabricCost.toFixed(2)} (${pricingSummary.shares.fabricPct}%)</td>
              <td>¥${pricingSummary.accessoryCost.toFixed(2)} (${pricingSummary.shares.accessoryPct}%)</td>
              <td>¥${pricingSummary.processCost.toFixed(2)} (${pricingSummary.shares.processPct}%)</td>
              <td>¥${pricingSummary.wastageAmount.toFixed(2)}</td>
              <td><strong>¥${pricingSummary.totalFactoryCost.toFixed(2)} ($${pricingSummary.factoryCostUsd})</strong></td>
              <td>¥${pricingSummary.manualProfit.toFixed(2)}</td>
              <td><strong>¥${pricingSummary.untaxedPrice.toFixed(2)}</strong></td>
            </tr>
          </tbody>
        </table>

        <h4 style="margin:14px 0 6px;font-size:13.5px;color:#1e3a8a;">三、裁片规格与排料清单（共 ${packingSummary.totalCutPiecesCount} 片）</h4>
        <table>
          <thead>
            <tr>
              <th>裁片名称</th>
              <th>所属面料</th>
              <th>净尺寸 (cm)</th>
              <th>单边缝份</th>
              <th>下料毛寸 (cm)</th>
              <th>片数</th>
            </tr>
          </thead>
          <tbody>
            ${pieces.map(p => `
              <tr>
                <td>${p.name}</td>
                <td>${fabMap[p.fabricId] || '主面料'}</td>
                <td>${p.netL} × ${p.netW}</td>
                <td>${p.seam} cm</td>
                <td>${(Number(p.netL) + 2 * Number(p.seam)).toFixed(1)} × ${(Number(p.netW) + 2 * Number(p.seam)).toFixed(1)}</td>
                <td>${p.qty} 片</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
          <div>
            <h4 style="margin:8px 0 4px;font-size:13px;color:#1e3a8a;">四、启用辅料明细</h4>
            <table>
              <thead><tr><th>辅料</th><th>用量</th><th>小计</th></tr></thead>
              <tbody>
                ${enabledAcc.map(a => `<tr><td>${a.name}</td><td>${a.usage}${a.unit}×¥${a.price}</td><td>¥${a.subtotal.toFixed(2)}</td></tr>`).join('') || '<tr><td colspan="3">无启用辅料</td></tr>'}
              </tbody>
            </table>
          </div>
          <div>
            <h4 style="margin:8px 0 4px;font-size:13px;color:#1e3a8a;">五、加工与人工工序</h4>
            <table>
              <thead><tr><th>工序</th><th>备注/说明</th><th>单件小计</th></tr></thead>
              <tbody>
                ${enabledProc.map(p => `<tr><td>${p.name}</td><td>${p.category}</td><td>¥${p.subtotal.toFixed(2)}</td></tr>`).join('') || '<tr><td colspan="3">无启用工序</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    return `
      <div class="quote-sheet">
        <div class="quote-sheet-header">
          <div>
            <h2 style="font-size:20px;font-weight:800;color:#0f172a;">
              ${quoteMeta.companyName || '智能布艺箱包制造工厂'} — ${isExternal ? '产品对外报价单 (Quotation)' : '内部成本核算及排料审核单'}
            </h2>
            <p style="font-size:12px;color:#475569;margin-top:3px;">
              客户名称：<strong>${quoteMeta.clientName || '尊敬的合作伙伴'}</strong> &nbsp;|&nbsp;
              报价单号：${quoteMeta.quoteNo || 'QT-' + dateStr.replace(/-/g, '')} &nbsp;|&nbsp;
              日期：${dateStr} &nbsp;|&nbsp; 有效期：${quoteMeta.validDays || '15天'}
            </p>
          </div>
          <div style="text-align:right;font-size:12px;color:#475569;">
            <div>核算汇率：1 USD = <strong>${pricingSummary.usdRate}</strong> RMB</div>
            <div>起订量 (MOQ)：<strong>${quoteMeta.moq || 500}</strong> 件</div>
          </div>
        </div>

        <h4 style="margin:0 0 6px;font-size:13.5px;color:#1e3a8a;">一、产品规格与材质说明</h4>
        <table>
          <tbody>
            <tr>
              <th style="width:16%;">产品方案名称</th>
              <td style="width:34%;"><strong>${schemeName}</strong></td>
              <th style="width:16%;">款式类别 & 尺寸</th>
              <td style="width:34%;">${styleName}（${dimText}）</td>
            </tr>
            <tr>
              <th>面料材质配置</th>
              <td>${fabricSummaryHtml}</td>
              <th>预估单件重量</th>
              <td>约 ${exportBundle.estimatedWeightG} g / 件</td>
            </tr>
            <tr>
              <th>主要辅料工艺</th>
              <td colspan="3">${enabledAcc.map(a => `${a.name}(${a.spec})`).join('；') || '标准五金车缝辅料'}</td>
            </tr>
          </tbody>
        </table>

        ${internalDetailsHtml}

        <h4 style="margin:14px 0 6px;font-size:13.5px;color:#1e3a8a;">${isExternal ? '二、正式核定单价明细' : '六、对外含税及美元核定报价汇总'}</h4>
        <table>
          <thead>
            <tr>
              <th>价格类型 / 贸易条款</th>
              <th>人民币单价 (RMB)</th>
              <th>美元单价 (USD)</th>
              <th>税票及运费包含说明</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>未税出厂价 (EXW 未税)</td>
              <td><strong>¥ ${pricingSummary.untaxedPrice.toFixed(2)}</strong></td>
              <td>$ ${pricingSummary.untaxedUsd.toFixed(2)}</td>
              <td>工厂自提未税价</td>
            </tr>
            <tr style="background:#eff6ff;">
              <td><strong>${pricingSummary.plainTaxRate}% 普票含税出厂价</strong></td>
              <td style="color:#1d4ed8;font-size:15px;"><strong>¥ ${pricingSummary.plainTaxPrice.toFixed(2)}</strong></td>
              <td style="color:#1d4ed8;"><strong>$ ${pricingSummary.plainTaxUsd.toFixed(2)}</strong></td>
              <td>含 ${pricingSummary.plainTaxRate}% 普通增值税发票（不含运费）</td>
            </tr>
            <tr style="background:#ecfdf5;">
              <td><strong>${pricingSummary.vatTaxRate}% 增值税含运费到仓价</strong></td>
              <td style="color:#047857;font-size:15px;"><strong>¥ ${pricingSummary.vatShippingPrice.toFixed(2)}</strong></td>
              <td style="color:#047857;"><strong>$ ${pricingSummary.vatShippingUsd.toFixed(2)}</strong></td>
              <td>含 ${pricingSummary.vatTaxRate}% 增值税专用发票 + 单件国内进仓运费 ¥${pricingSummary.shippingPerUnit}</td>
            </tr>
          </tbody>
        </table>

        <div style="margin-top:12px;font-size:12px;color:#475569;border-top:1px dashed #cbd5e1;padding-top:10px;display:flex;justify-content:space-between;">
          <div><strong>备注条款：</strong>${quoteMeta.remarks || '打样期 3~5 工作日，大货交期 12~18 天；大宗原材料价格波动超 5% 时双方协商更新报价。'}</div>
          <div style="min-width:160px;text-align:right;">核价签章：__________________</div>
        </div>
      </div>
    `;
  }

  const exported = {
    generateQuotationXlsxBytes,
    downloadBlob,
    renderPrintableQuoteHTML
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (global) {
    global.Exporter = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
