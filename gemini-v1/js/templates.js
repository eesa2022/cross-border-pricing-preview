(function (global) {
  'use strict';

  const FABRIC_COLORS = [
    '#2563eb', // 主面料蓝
    '#059669', // 里布绿
    '#d97706', // 拼色琥珀
    '#7c3aed', // 防水底布紫
    '#e11d48', // 辅布玫红
    '#0891b2'  // 青色
  ];

  const FABRIC_PRESETS = [
    { name: '600D 防水牛津布 (PVC/PU涂层)', rollWidth: 150, pricePerMeter: 13.5, gsm: 360 },
    { name: '420D 抗UV涂银牛津布', rollWidth: 150, pricePerMeter: 9.8, gsm: 210 },
    { name: '210D 加密涤纶里布/防尘布', rollWidth: 150, pricePerMeter: 5.8, gsm: 115 },
    { name: '12安 全棉坯布/染色帆布', rollWidth: 145, pricePerMeter: 16.5, gsm: 340 },
    { name: '16安 加厚洗水帆布', rollWidth: 145, pricePerMeter: 22.0, gsm: 450 },
    { name: '900D 重型箱包牛津布', rollWidth: 150, pricePerMeter: 18.0, gsm: 480 },
    { name: '80g 环保无纺布 (收纳常用)', rollWidth: 160, pricePerMeter: 2.6, gsm: 80 },
    { name: '科技布 / 亚麻沙发垫面料', rollWidth: 145, pricePerMeter: 19.5, gsm: 320 }
  ];

  const STYLE_DEFS = [
    {
      id: 'square_cover',
      name: '正方形罩子',
      desc: '支持平面盖布 / 立体五面方罩',
      icon: `<svg viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 12l12-6 12 6-12 6-12-6z"/><path d="M6 12v13l12 6 12-6V12"/><path d="M18 18v13"/></svg>`
    },
    {
      id: 'rect_cover',
      name: '长方形罩子',
      desc: '户外家具罩、设备防尘罩、电器罩',
      icon: `<svg viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 13l10-5 18 5-10 5-18-5z"/><path d="M4 13v12l18 5 10-5V13"/><path d="M22 18v12"/></svg>`
    },
    {
      id: 'round_cover',
      name: '圆形罩子',
      desc: '圆桌罩、烤炉罩、圆桶防雨罩',
      icon: `<svg viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="18" cy="11" rx="12" ry="5"/><path d="M6 11v14c0 2.8 5.4 5 12 5s12-2.2 12-5V11"/></svg>`
    },
    {
      id: 'bag',
      name: '包 / 手提袋',
      desc: '托特包、工具包、保温包（多结构开关）',
      icon: `<svg viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="2"><rect x="7" y="13" width="22" height="17" rx="2"/><path d="M13 13V9a5 5 0 0 1 10 0v4"/><path d="M7 19h22"/></svg>`
    },
    {
      id: 'cushion',
      name: '垫子',
      desc: '坐垫、飘窗垫、户外沙发海绵套',
      icon: `<svg viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 16l12-6 16 6-12 6-16-6z"/><path d="M4 16v5l16 6 12-6v-5"/><path d="M20 22v5"/></svg>`
    },
    {
      id: 'storage_bag',
      name: '收纳袋',
      desc: '抽绳束口袋、衣物被子收纳袋',
      icon: `<svg viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11h18l2 18a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2l2-18z"/><path d="M8 11c2-3 18-3 20 0"/><path d="M6 14h24"/></svg>`
    }
  ];

  function round1(n) {
    return Math.round((Number(n) || 0) * 10) / 10;
  }

  /**
   * 根据款式与结构参数自动生成模板裁片清单
   * 返回 { pieces, needLiningFabric }
   */
  function generateTemplatePieces(styleId, params, mainFabricId, liningFabricId) {
    const L = Math.max(1, Number(params.L) || 50);
    const W = Math.max(0, Number(params.W) || 40);
    const H = Math.max(1, Number(params.H) || 40);
    const D = Math.max(1, Number(params.D) || 80);
    const seam = Math.max(0, Number.isFinite(Number(params.defaultSeam)) ? Number(params.defaultSeam) : 1.5);
    const allowRot = params.defaultRotate !== false;

    const pieces = [];
    let needLiningFabric = false;
    let idx = 1;
    const mkId = () => 'tpl_p_' + (idx++);

    if (styleId === 'square_cover') {
      if (params.squareMode === 'flat') {
        pieces.push({
          id: mkId(),
          name: '正方形平面盖布主片',
          fabricId: mainFabricId,
          netL: L,
          netW: L,
          seam: seam,
          qty: 1,
          allowRotate: allowRot,
          isTemplate: true
        });
      } else {
        pieces.push({
          id: mkId(),
          name: '方罩顶面',
          fabricId: mainFabricId,
          netL: L,
          netW: L,
          seam: seam,
          qty: 1,
          allowRotate: allowRot,
          isTemplate: true
        });
        pieces.push({
          id: mkId(),
          name: '方罩立面侧片',
          fabricId: mainFabricId,
          netL: L,
          netW: H,
          seam: seam,
          qty: 4,
          allowRotate: allowRot,
          isTemplate: true
        });
      }
    } else if (styleId === 'rect_cover') {
      const wVal = Math.max(1, W);
      pieces.push({
        id: mkId(),
        name: '长方罩顶面',
        fabricId: mainFabricId,
        netL: L,
        netW: wVal,
        seam: seam,
        qty: 1,
        allowRotate: allowRot,
        isTemplate: true
      });
      pieces.push({
        id: mkId(),
        name: '前后面立片',
        fabricId: mainFabricId,
        netL: L,
        netW: H,
        seam: seam,
        qty: 2,
        allowRotate: allowRot,
        isTemplate: true
      });
      pieces.push({
        id: mkId(),
        name: '左右侧面立片',
        fabricId: mainFabricId,
        netL: wVal,
        netW: H,
        seam: seam,
        qty: 2,
        allowRotate: allowRot,
        isTemplate: true
      });
    } else if (styleId === 'round_cover') {
      const circum = round1(Math.PI * D);
      pieces.push({
        id: mkId(),
        name: '圆形顶片（按外接正方形下料）',
        fabricId: mainFabricId,
        netL: D,
        netW: D,
        seam: seam,
        qty: 1,
        allowRotate: true,
        isTemplate: true
      });
      pieces.push({
        id: mkId(),
        name: '圆周侧围展开片 (πD×H)',
        fabricId: mainFabricId,
        netL: circum,
        netW: H,
        seam: seam,
        qty: 1,
        allowRotate: allowRot,
        isTemplate: true
      });
    } else if (styleId === 'bag') {
      const bagW = Math.max(0, W);
      const bodyEnabled = params.bagBody !== false;
      const bodyMode = params.bagBodyMode || 'split'; // 'split' | 'fold'

      if (bodyEnabled) {
        if (bodyMode === 'fold') {
          pieces.push({
            id: mkId(),
            name: '主体一体折底大身 (2H+W)',
            fabricId: mainFabricId,
            netL: round1(2 * H + bagW),
            netW: L,
            seam: seam,
            qty: 1,
            allowRotate: allowRot,
            isTemplate: true
          });
          if (bagW > 0) {
            pieces.push({
              id: mkId(),
              name: '包身左右侧围',
              fabricId: mainFabricId,
              netL: H,
              netW: bagW,
              seam: seam,
              qty: 2,
              allowRotate: allowRot,
              isTemplate: true
            });
          }
        } else {
          pieces.push({
            id: mkId(),
            name: '包身前后主片',
            fabricId: mainFabricId,
            netL: L,
            netW: H,
            seam: seam,
            qty: 2,
            allowRotate: allowRot,
            isTemplate: true
          });
          if (bagW > 0) {
            pieces.push({
              id: mkId(),
              name: '包身左右侧幅',
              fabricId: mainFabricId,
              netL: bagW,
              netW: H,
              seam: seam,
              qty: 2,
              allowRotate: allowRot,
              isTemplate: true
            });
            pieces.push({
              id: mkId(),
              name: '包底裁片',
              fabricId: mainFabricId,
              netL: L,
              netW: bagW,
              seam: seam,
              qty: 1,
              allowRotate: allowRot,
              isTemplate: true
            });
          }
        }
      }

      if (params.bagLining) {
        needLiningFabric = true;
        const targetLinId = liningFabricId || mainFabricId;
        if (bodyMode === 'fold') {
          pieces.push({
            id: mkId(),
            name: '里布一体折底大身',
            fabricId: targetLinId,
            netL: round1(2 * H + bagW),
            netW: L,
            seam: seam,
            qty: 1,
            allowRotate: true,
            isTemplate: true
          });
          if (bagW > 0) {
            pieces.push({
              id: mkId(),
              name: '里布左右侧围',
              fabricId: targetLinId,
              netL: H,
              netW: bagW,
              seam: seam,
              qty: 2,
              allowRotate: true,
              isTemplate: true
            });
          }
        } else {
          pieces.push({
            id: mkId(),
            name: '里布前后大身',
            fabricId: targetLinId,
            netL: L,
            netW: H,
            seam: seam,
            qty: 2,
            allowRotate: true,
            isTemplate: true
          });
          if (bagW > 0) {
            pieces.push({
              id: mkId(),
              name: '里布左右侧幅',
              fabricId: targetLinId,
              netL: bagW,
              netW: H,
              seam: seam,
              qty: 2,
              allowRotate: true,
              isTemplate: true
            });
            pieces.push({
              id: mkId(),
              name: '里布包底片',
              fabricId: targetLinId,
              netL: L,
              netW: bagW,
              seam: seam,
              qty: 1,
              allowRotate: true,
              isTemplate: true
            });
          }
        }
      }

      if (params.bagPocket) {
        const pL = round1(Math.max(12, L * 0.58));
        const pH = round1(Math.max(12, H * 0.52));
        pieces.push({
          id: mkId(),
          name: '前幅外贴袋',
          fabricId: mainFabricId,
          netL: pL,
          netW: pH,
          seam: seam,
          qty: 1,
          allowRotate: allowRot,
          isTemplate: true
        });
        const inFabric = (params.bagLining && liningFabricId) ? liningFabricId : mainFabricId;
        pieces.push({
          id: mkId(),
          name: '内部插袋',
          fabricId: inFabric,
          netL: round1(Math.max(12, L * 0.5)),
          netW: round1(Math.max(10, H * 0.45)),
          seam: seam,
          qty: 1,
          allowRotate: true,
          isTemplate: true
        });
      }

      if (params.bagHandle) {
        const handleLen = Math.max(20, Number(params.handleLen) || 58);
        const handleWidth = Math.max(3, Number(params.handleWidth) || 8);
        pieces.push({
          id: mkId(),
          name: '本布对折提手条',
          fabricId: mainFabricId,
          netL: handleLen,
          netW: handleWidth,
          seam: 1.0,
          qty: 2,
          allowRotate: allowRot,
          isTemplate: true
        });
        pieces.push({
          id: mkId(),
          name: '侧边挂耳/D环袢',
          fabricId: mainFabricId,
          netL: 8,
          netW: 4,
          seam: 1.0,
          qty: 2,
          allowRotate: true,
          isTemplate: true
        });
      }

      if (params.bagZipperTop) {
        const zipStripW = round1(Math.max(6, (bagW > 0 ? bagW / 2 + 2 : 7)));
        pieces.push({
          id: mkId(),
          name: '拉链口贴边/顶盖片',
          fabricId: mainFabricId,
          netL: L,
          netW: zipStripW,
          seam: seam,
          qty: 2,
          allowRotate: allowRot,
          isTemplate: true
        });
      }
    } else if (styleId === 'cushion') {
      const wVal = Math.max(1, W);
      pieces.push({
        id: mkId(),
        name: '垫子正反主面',
        fabricId: mainFabricId,
        netL: L,
        netW: wVal,
        seam: seam,
        qty: 2,
        allowRotate: allowRot,
        isTemplate: true
      });
      pieces.push({
        id: mkId(),
        name: '垫子长围边',
        fabricId: mainFabricId,
        netL: L,
        netW: H,
        seam: seam,
        qty: 2,
        allowRotate: allowRot,
        isTemplate: true
      });
      pieces.push({
        id: mkId(),
        name: '垫子宽围边',
        fabricId: mainFabricId,
        netL: wVal,
        netW: H,
        seam: seam,
        qty: 2,
        allowRotate: allowRot,
        isTemplate: true
      });
    } else if (styleId === 'storage_bag') {
      const wVal = Math.max(0, W);
      const hem = Math.max(0, Number.isFinite(Number(params.hemAllowance)) ? Number(params.hemAllowance) : 4);
      pieces.push({
        id: mkId(),
        name: `袋身前后片 (含口部抽绳折边+${hem}cm)`,
        fabricId: mainFabricId,
        netL: L,
        netW: round1(H + hem),
        seam: seam,
        qty: 2,
        allowRotate: allowRot,
        isTemplate: true
      });
      if (wVal > 0) {
        pieces.push({
          id: mkId(),
          name: '收纳袋底部片',
          fabricId: mainFabricId,
          netL: L,
          netW: wVal,
          seam: seam,
          qty: 1,
          allowRotate: allowRot,
          isTemplate: true
        });
      }
      if (params.drawstringChannel) {
        pieces.push({
          id: mkId(),
          name: '独立抽绳束口通道贴条',
          fabricId: mainFabricId,
          netL: L,
          netW: 5,
          seam: 1.0,
          qty: 2,
          allowRotate: allowRot,
          isTemplate: true
        });
      }
    }

    return { pieces, needLiningFabric };
  }

  /**
   * 渲染款式 3D 线框尺寸示意图 SVG
   */
  function renderStyleSchematicSVG(styleId, params) {
    const L = params.L || 50;
    const W = params.W || 40;
    const H = params.H || 40;
    const D = params.D || 80;

    if (styleId === 'square_cover' && params.squareMode === 'flat') {
      return `
        <svg viewBox="0 0 200 130" fill="none">
          <polygon points="35,70 100,32 165,70 100,108" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>
          <text x="142" y="46" fill="#1e40af" font-size="11" font-weight="700">L=${L}cm</text>
          <text x="34" y="100" fill="#1e40af" font-size="11" font-weight="700">L=${L}cm</text>
        </svg>`;
    }
    if (styleId === 'round_cover') {
      return `
        <svg viewBox="0 0 200 130" fill="none">
          <ellipse cx="100" cy="36" rx="55" ry="18" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>
          <path d="M45 36v54c0 10 24.6 18 55 18s55-8 55-18V36" fill="#eff6ff" fill-opacity="0.7" stroke="#2563eb" stroke-width="2"/>
          <line x1="45" y1="36" x2="155" y2="36" stroke="#1d4ed8" stroke-dasharray="3 3"/>
          <text x="80" y="32" fill="#1e40af" font-size="11" font-weight="700">Ø D=${D}cm</text>
          <text x="158" y="68" fill="#059669" font-size="11" font-weight="700">H=${H}</text>
        </svg>`;
    }
    if (styleId === 'bag') {
      return `
        <svg viewBox="0 0 200 130" fill="none">
          <path d="M76 38 C76 12, 124 12, 124 38" stroke="#1e40af" stroke-width="3" fill="none"/>
          <polygon points="48,38 130,38 130,108 48,108" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>
          <polygon points="130,38 154,28 154,96 130,108" fill="#bfdbfe" stroke="#2563eb" stroke-width="2"/>
          <polygon points="48,38 74,28 154,28 130,38" fill="#eff6ff" stroke="#2563eb" stroke-width="2"/>
          <text x="72" y="122" fill="#1e40af" font-size="11" font-weight="700">L=${L}</text>
          <text x="157" y="68" fill="#059669" font-size="11" font-weight="700">H=${H}</text>
          <text x="142" y="112" fill="#d97706" font-size="11" font-weight="700">W=${W}</text>
        </svg>`;
    }
    const dispW = styleId === 'square_cover' ? L : W;
    const hVal = styleId === 'cushion' ? Math.max(14, Math.min(34, H * 1.6)) : 46;
    const topY = styleId === 'cushion' ? 48 : 34;
    return `
      <svg viewBox="0 0 200 130" fill="none">
        <polygon points="36,${topY} 86,${topY - 20} 164,${topY - 4} 114,${topY + 16}" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>
        <polygon points="36,${topY} 114,${topY + 16} 114,${topY + 16 + hVal} 36,${topY + hVal}" fill="#eff6ff" stroke="#2563eb" stroke-width="2"/>
        <polygon points="114,${topY + 16} 164,${topY - 4} 164,${topY - 4 + hVal} 114,${topY + 16 + hVal}" fill="#bfdbfe" stroke="#2563eb" stroke-width="2"/>
        <text x="54" y="${topY + hVal + 24}" fill="#1e40af" font-size="11" font-weight="700">L=${L}cm</text>
        <text x="142" y="${topY + hVal + 14}" fill="#d97706" font-size="11" font-weight="700">W=${dispW}</text>
        <text x="167" y="${topY + hVal / 2}" fill="#059669" font-size="11" font-weight="700">H=${H}</text>
      </svg>`;
  }

  function getDefaultAccessories() {
    return [
      { id: 'acc_1', enabled: true, name: 'PP 加密织带', spec: '2.5cm 宽黑色手提/加固织带', price: 0.65, unit: '米', usage: 1.5, weightG: 28 },
      { id: 'acc_2', enabled: true, name: '5# 尼龙拉链 + 拉头', spec: '顺滑防卡拉链含金属拉头', price: 1.20, unit: '条', usage: 1, weightG: 18 },
      { id: 'acc_3', enabled: false, name: '塑钢插扣 / 日字扣', spec: '2.5cm 环保 POM 调节扣具', price: 0.35, unit: '套', usage: 2, weightG: 15 },
      { id: 'acc_4', enabled: true, name: '无纺布/涤纶包边条', spec: '2.2cm 内缝拷边包边条', price: 0.15, unit: '米', usage: 4.5, weightG: 14 },
      { id: 'acc_5', enabled: false, name: '加密魔术贴 (勾+毛)', spec: '2.5cm 宽背靠背粘扣带', price: 0.80, unit: '米', usage: 0.4, weightG: 10 }
    ];
  }

  const QUICK_ACCESSORIES = [
    { name: '防风抽绳 + 弹簧猪鼻扣', spec: '3mm 涤纶绳含双孔弹簧扣', price: 0.45, unit: '套', usage: 1, weightG: 16 },
    { name: '高弹松紧带', spec: '2.0cm 底部收口橡筋', price: 0.42, unit: '米', usage: 2.0, weightG: 20 },
    { name: '金属 D 型环 / 气眼扣', spec: '防锈镀镍五金件', price: 0.18, unit: '个', usage: 4, weightG: 16 },
    { name: '品牌洗水标 + 尺码标', spec: '英文跨境合规成分洗唛', price: 0.08, unit: '张', usage: 1, weightG: 1 },
    { name: '防水压胶条 (PU热封)', spec: '接缝防漏水热熔压胶带', price: 0.45, unit: '米', usage: 3.5, weightG: 15 }
  ];

  /**
   * 8项工厂标准细化工序
   * mode:
   *  - 'per_unit': 元/件 (rate)
   *  - 'per_piece': 元/片 × 总裁片数 (rate)
   *  - 'hourly': 工时(分钟) × 时薪(元/小时) -> rate=时薪, qty=分钟数
   *  - 'per_spot': 元/处 × 处数 (rate=单价, qty=处数)
   *  - 'amortized': 总费用 ÷ 订单数量 (rate=总费用, qty=订单数量)
   */
  function getDefaultProcesses() {
    return [
      { id: 'proc_1', enabled: true, category: '裁剪阶段', name: '下料/裁剪费', mode: 'per_unit', rate: 0.80, qty: 1, note: '电剪/自动裁床冲裁下料' },
      { id: 'proc_2', enabled: true, category: '车缝阶段', name: '车缝人工工资', mode: 'per_unit', rate: 4.50, qty: 12, note: '平车/同步车/包边车主要车工费' },
      { id: 'proc_3', enabled: true, category: '特种工艺', name: '锁边/打枣/加固费', mode: 'per_spot', rate: 0.15, qty: 4, note: '提手打枣加固、内部五线拷边' },
      { id: 'proc_4', enabled: false, category: '特种工艺', name: '印花/刺绣/Logo工艺费', mode: 'per_unit', rate: 1.20, qty: 1, note: '丝印/热转印/车皮标/织唛' },
      { id: 'proc_5', enabled: true, category: '后道人工', name: '剪线/质检/整烫人工', mode: 'per_unit', rate: 0.60, qty: 1, note: '剪线头、全检外观、整烫定型' },
      { id: 'proc_6', enabled: true, category: '后道人工', name: '折叠包装/贴标人工', mode: 'per_unit', rate: 0.50, qty: 1, note: '折袋装入、贴跨境 FNSKU 条码' },
      { id: 'proc_7', enabled: true, category: '包材分摊', name: '包装材料费（可选）', mode: 'per_unit', rate: 0.85, qty: 1, note: '磨砂拉链袋 + 外箱分摊 + 警示语标' },
      { id: 'proc_8', enabled: false, category: '前期分摊', name: '开版/模具分摊费（可选）', mode: 'amortized', rate: 600, qty: 1000, note: '纸格制版费/刀模费按订单量分摊' }
    ];
  }

  /**
   * 预设典型工厂核价示例方案库
   */
  function getPresetDemoSchemes() {
    return [
      {
        id: 'demo_patio_cover',
        name: '亚马逊户外庭院家具防水罩 (600D)',
        updatedAt: '预设精选案例',
        isPreset: true,
        state: {
          schemeName: '亚马逊户外庭院家具防水罩 (600D)',
          styleId: 'rect_cover',
          params: { L: 180, W: 120, H: 74, D: 100, defaultSeam: 1.5, defaultRotate: true, squareMode: 'box', bagBody: true, bagBodyMode: 'split', bagLining: false, bagPocket: false, bagHandle: false, bagZipperTop: false, handleLen: 58, handleWidth: 8, hemAllowance: 4, drawstringChannel: false },
          fabrics: [
            { id: 'fab_main', name: '600D 防水抗UV牛津布', rollWidth: 150, pricePerMeter: 13.5, gsm: 360, color: '#2563eb' }
          ],
          useCustomPiecesOnly: false,
          customPieces: [
            { id: 'cust_1', name: '同料便携收纳小袋', fabricId: 'fab_main', netL: 32, netW: 26, seam: 1.2, qty: 2, allowRotate: true, isTemplate: false }
          ],
          accessories: [
            { id: 'acc_1', enabled: true, name: '底部防风插扣织带', spec: '2.0cm 绑腿固定卡扣带×4角', price: 0.55, unit: '套', usage: 4, weightG: 48 },
            { id: 'acc_2', enabled: true, name: '底部整圈收口抽绳+猪鼻扣', spec: '3mm 弹力绳双边收紧', price: 0.25, unit: '米', usage: 6.4, weightG: 36 },
            { id: 'acc_3', enabled: true, name: '接缝 PU 防水压胶条', spec: '顶部十字接缝热封防渗水', price: 0.45, unit: '米', usage: 4.2, weightG: 20 },
            { id: 'acc_4', enabled: true, name: '防潮透气窗网布组件', spec: '两侧立体防冷凝水透气口', price: 0.90, unit: '个', usage: 2, weightG: 24 }
          ],
          processes: [
            { id: 'proc_1', enabled: true, category: '裁剪阶段', name: '大幅面自动裁床下料', mode: 'per_unit', rate: 1.50, qty: 1, note: '大尺寸家具罩自动铺布裁剪' },
            { id: 'proc_2', enabled: true, category: '车缝阶段', name: '双针拼缝+车边人工', mode: 'per_unit', rate: 6.80, qty: 1, note: '双针链式线迹高强拼缝' },
            { id: 'proc_3', enabled: true, category: '特种工艺', name: '热风压胶防水机加工', mode: 'per_unit', rate: 1.80, qty: 1, note: '顶缝热压PU防水胶条' },
            { id: 'proc_4', enabled: false, category: '特种工艺', name: '印花/刺绣/Logo工艺费', mode: 'per_unit', rate: 0.80, qty: 1, note: '单色丝印' },
            { id: 'proc_5', enabled: true, category: '后道人工', name: '剪线/质检人工', mode: 'per_unit', rate: 0.80, qty: 1, note: '全检压胶密封度及线头' },
            { id: 'proc_6', enabled: true, category: '后道人工', name: '折叠入小袋+贴FNSKU', mode: 'per_unit', rate: 0.90, qty: 1, note: '折入同料收纳袋+贴亚马逊条码' },
            { id: 'proc_7', enabled: true, category: '包材分摊', name: 'PE拉链外袋+外箱分摊', mode: 'per_unit', rate: 1.20, qty: 1, note: '五层出口瓦楞纸箱分摊' },
            { id: 'proc_8', enabled: false, category: '前期分摊', name: '开版/模具分摊费', mode: 'amortized', rate: 500, qty: 1000, note: '大货满千件免版费' }
          ],
          pricingConfig: {
            wastageRate: 3,
            wastageScope: 'material_only',
            profitMode: 'percent',
            profitValue: 18,
            shippingPerUnit: 1.5,
            taxFormulaMode: 'multiply',
            shippingInTaxBase: true,
            plainTaxRate: 1,
            vatTaxRate: 10,
            usdRate: 7.20
          },
          crossBorder: {
            url: 'https://www.amazon.com/dp/B08PATIOCOVER-600D-WATERPROOF',
            platform: 'amazon_us',
            competitorPriceUsd: 34.99,
            packageWeightG: 0,
            sellingPoints: '600D重型抗撕裂牛津布、顶部PU防水压胶条、四角防风卡扣+双透气窗、附赠同料收纳袋',
            adRatePercent: 12
          }
        }
      },
      {
        id: 'demo_canvas_tote',
        name: '跨境爆款12安帆布内衬拉链托特包',
        updatedAt: '预设精选案例',
        isPreset: true,
        state: {
          schemeName: '跨境爆款12安帆布内衬拉链托特包',
          styleId: 'bag',
          params: { L: 38, W: 12, H: 34, D: 80, defaultSeam: 1.2, defaultRotate: false, squareMode: 'box', bagBody: true, bagBodyMode: 'fold', bagLining: true, bagPocket: true, bagHandle: true, bagZipperTop: true, handleLen: 60, handleWidth: 7.5, hemAllowance: 4, drawstringChannel: false },
          fabrics: [
            { id: 'fab_main', name: '12安 全棉染色帆布', rollWidth: 145, pricePerMeter: 16.5, gsm: 340, color: '#2563eb' },
            { id: 'fab_lining', name: '210D 加密涤纶里布', rollWidth: 150, pricePerMeter: 5.8, gsm: 115, color: '#059669' }
          ],
          useCustomPiecesOnly: false,
          customPieces: [],
          accessories: [
            { id: 'acc_1', enabled: true, name: '5# 顺滑金属牙拉链', spec: '袋口40cm主拉链+内袋18cm拉链', price: 1.85, unit: '套', usage: 1, weightG: 26 },
            { id: 'acc_2', enabled: true, name: '定制织唛主标+水洗标', spec: '棉质对折织唛标', price: 0.25, unit: '套', usage: 1, weightG: 3 },
            { id: 'acc_3', enabled: true, name: '底板 PE 衬垫 (可选)', spec: '11.5×37cm 软底托衬片', price: 0.65, unit: '片', usage: 1, weightG: 35 }
          ],
          processes: [
            { id: 'proc_1', enabled: true, category: '裁剪阶段', name: '冲床/电剪下料', mode: 'per_unit', rate: 0.65, qty: 1, note: '主布+里布分层裁剪' },
            { id: 'proc_2', enabled: true, category: '车缝阶段', name: '包袋全套车缝人工', mode: 'per_unit', rate: 5.20, qty: 1, note: '含上拉链、装里布、翻袋压明线' },
            { id: 'proc_3', enabled: true, category: '特种工艺', name: '提手十字打枣加固', mode: 'per_spot', rate: 0.15, qty: 4, note: '4处提手根部电脑打枣机加固' },
            { id: 'proc_4', enabled: true, category: '特种工艺', name: '前幅丝印/数码白墨烫画', mode: 'per_unit', rate: 1.10, qty: 1, note: '单面图案印花' },
            { id: 'proc_5', enabled: true, category: '后道人工', name: '剪线/质检/蒸汽整烫', mode: 'per_unit', rate: 0.55, qty: 1, note: '帆布袋平整烫台整烫' },
            { id: 'proc_6', enabled: true, category: '后道人工', name: '包装入袋+贴条码', mode: 'per_unit', rate: 0.40, qty: 1, note: '独立OPP包装贴标' },
            { id: 'proc_7', enabled: true, category: '包材分摊', name: '磨砂自粘袋+干燥剂+外箱', mode: 'per_unit', rate: 0.65, qty: 1, note: '防潮海运包装' },
            { id: 'proc_8', enabled: true, category: '前期分摊', name: '丝印网版制版分摊', mode: 'amortized', rate: 300, qty: 500, note: '500件分摊制版费' }
          ],
          pricingConfig: {
            wastageRate: 3,
            wastageScope: 'all_base',
            profitMode: 'percent',
            profitValue: 20,
            shippingPerUnit: 0.8,
            taxFormulaMode: 'multiply',
            shippingInTaxBase: true,
            plainTaxRate: 1,
            vatTaxRate: 10,
            usdRate: 7.20
          },
          crossBorder: {
            url: 'https://shop.tiktok.com/view/product/canvas-zipper-tote-bag-women',
            platform: 'tiktok_us',
            competitorPriceUsd: 16.99,
            packageWeightG: 0,
            sellingPoints: '12安厚实纯棉帆布、带拉链防盗顶口、全内衬+多分隔内插袋、提手十字打枣承重15kg',
            adRatePercent: 15
          }
        }
      },
      {
        id: 'demo_round_pit',
        name: '户外圆形火盆罩/烤炉防雨罩 (Ø92×55cm)',
        updatedAt: '预设精选案例',
        isPreset: true,
        state: {
          schemeName: '户外圆形火盆罩/烤炉防雨罩 (Ø92×55cm)',
          styleId: 'round_cover',
          params: { L: 92, W: 92, H: 55, D: 92, defaultSeam: 1.5, defaultRotate: true, squareMode: 'box', bagBody: true, bagBodyMode: 'split', bagLining: false, bagPocket: false, bagHandle: false, bagZipperTop: false, handleLen: 58, handleWidth: 8, hemAllowance: 4, drawstringChannel: false },
          fabrics: [
            { id: 'fab_main', name: '420D 涂银抗UV防水牛津布', rollWidth: 150, pricePerMeter: 9.8, gsm: 210, color: '#2563eb' }
          ],
          useCustomPiecesOnly: false,
          customPieces: [],
          accessories: [
            { id: 'acc_1', enabled: true, name: '底部防风弹力抽绳+卡扣', spec: '3mm抽绳整圈收口', price: 0.30, unit: '米', usage: 3.2, weightG: 20 },
            { id: 'acc_2', enabled: true, name: '反光织带提手', spec: '顶部两侧夜间反光提手', price: 0.70, unit: '米', usage: 0.6, weightG: 14 },
            { id: 'acc_3', enabled: true, name: '涤纶内包边条', spec: '顶圆圆周内缝包边加固', price: 0.15, unit: '米', usage: 3.0, weightG: 10 }
          ],
          processes: getDefaultProcesses(),
          pricingConfig: {
            wastageRate: 2.5,
            wastageScope: 'material_only',
            profitMode: 'fixed',
            profitValue: 4.5,
            shippingPerUnit: 1.0,
            taxFormulaMode: 'multiply',
            shippingInTaxBase: true,
            plainTaxRate: 1,
            vatTaxRate: 10,
            usdRate: 7.20
          },
          crossBorder: {
            url: 'https://www.temu.com/round-fire-pit-cover-waterproof-420d.html',
            platform: 'temu_semi',
            competitorPriceUsd: 15.49,
            packageWeightG: 0,
            sellingPoints: '420D高密涂银防晒、圆周一体无拼接侧围、夜间反光提手设计',
            adRatePercent: 5
          }
        }
      }
    ];
  }

  const exported = {
    FABRIC_COLORS,
    FABRIC_PRESETS,
    STYLE_DEFS,
    QUICK_ACCESSORIES,
    generateTemplatePieces,
    renderStyleSchematicSVG,
    getDefaultAccessories,
    getDefaultProcesses,
    getPresetDemoSchemes
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (global) {
    global.FabricTemplates = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
