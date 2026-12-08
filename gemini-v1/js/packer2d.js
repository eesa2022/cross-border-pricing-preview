(function (global) {
  'use strict';

  const EPS = 1e-5;
  const INF_LEN = 10000000;

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  /**
   * 预处理单片裁片：计算下料毛尺寸，若超门幅则自动执行“整幅拼余幅”拼接拆分（叠加拼接缝份）
   */
  function expandAndSplicePieces(pieces, rollWidth) {
    const W = Math.max(10, round2(rollWidth));
    const expanded = [];
    const warnings = [];

    for (const p of pieces) {
      const qty = Math.max(0, Math.min(500, Math.floor(Number(p.qty) || 0)));
      if (qty <= 0) continue;

      const netL = Math.max(0.5, round2(p.netL));
      const netW = Math.max(0.5, round2(p.netW));
      const seam = Math.max(0, Math.min(round2(p.seam ?? 1.5), W * 0.25));
      const cutL = round2(netL + 2 * seam);
      const cutW = round2(netW + 2 * seam);
      const allowRotate = Boolean(p.allowRotate);

      // 判断是否需要超门幅拼接拆分
      let needsSplice = false;
      if (!allowRotate) {
        // 锁定经纬向：cutL 沿经向(走布长)，cutW 沿纬向(门幅宽)
        needsSplice = cutW > W + EPS;
      } else {
        // 允许旋转：仅当长和宽都超出门幅时才必须拼接
        needsSplice = (cutL > W + EPS) && (cutW > W + EPS);
      }

      if (!needsSplice) {
        for (let i = 0; i < qty; i++) {
          expanded.push({
            uid: `${p.id}_${i + 1}`,
            sourceId: p.id,
            name: p.name || '未命名裁片',
            copyIndex: i + 1,
            totalCopies: qty,
            netAreaCm2: netL * netW,
            cutL,
            cutW,
            netL,
            netW,
            seam,
            allowRotate,
            spliced: false,
            splicePart: null
          });
        }
      } else {
        // 需要超门幅拼接拆分
        // 若允许旋转且两边都超门幅，让较长边顺着走布方向(X)，对较短边沿门幅方向(Y)拆分以减少拼缝长度
        let alongRollNet = netL;
        let acrossRollNet = netW;
        let rotatedBeforeSplice = false;

        if (allowRotate && netL < netW) {
          alongRollNet = netW;
          acrossRollNet = netL;
          rotatedBeforeSplice = true;
        }

        const alongRollCut = round2(alongRollNet + 2 * seam);
        const spliceSeam = Math.max(1.0, seam); // 拼接处单边缝份至少 1.0cm
        const maxNetPerStrip = Math.max(2, round2(W - 2 * spliceSeam));
        const stripCount = Math.ceil(acrossRollNet / maxNetPerStrip);

        warnings.push({
          pieceId: p.id,
          pieceName: p.name || '未命名裁片',
          cutL,
          cutW,
          rollWidth: W,
          stripCount,
          reason: allowRotate
            ? `下料尺寸 ${cutL}×${cutW}cm 长宽均超门幅(${W}cm)，已自动拆分为 ${stripCount} 幅拼接（含拼接缝份 ${spliceSeam}cm/边）`
            : `锁定经纬向时纬向宽 ${cutW}cm 超出门幅(${W}cm)，已自动拆分为 ${stripCount} 幅拼接（含拼接缝份 ${spliceSeam}cm/边）`
        });

        for (let i = 0; i < qty; i++) {
          let remainNet = acrossRollNet;
          for (let sIdx = 0; sIdx < stripCount; sIdx++) {
            const thisNetW = sIdx < stripCount - 1 ? maxNetPerStrip : round2(remainNet);
            remainNet = round2(remainNet - thisNetW);
            const thisCutW = Math.min(W, round2(thisNetW + 2 * spliceSeam));

            expanded.push({
              uid: `${p.id}_${i + 1}_sp${sIdx + 1}`,
              sourceId: p.id,
              name: `${p.name || '裁片'} [拼${sIdx + 1}/${stripCount}]`,
              baseName: p.name || '裁片',
              copyIndex: i + 1,
              totalCopies: qty,
              netAreaCm2: alongRollNet * thisNetW,
              cutL: alongRollCut,
              cutW: thisCutW,
              netL: alongRollNet,
              netW: thisNetW,
              seam: spliceSeam,
              // 余幅窄条在允许旋转模式下可自由旋转塞入边角空隙
              allowRotate: allowRotate,
              spliced: true,
              rotatedBeforeSplice,
              splicePart: `${sIdx + 1}/${stripCount}`
            });
          }
        }
      }
    }

    return { expanded, warnings };
  }

  function rectsIntersect(a, b) {
    return (
      a.x < b.x + b.w - EPS &&
      a.x + a.w > b.x + EPS &&
      a.y < b.y + b.h - EPS &&
      a.y + a.h > b.y + EPS
    );
  }

  function isContainedIn(a, b) {
    return (
      a.x >= b.x - EPS &&
      a.y >= b.y - EPS &&
      a.x + a.w <= b.x + b.w + EPS &&
      a.y + a.h <= b.y + b.h + EPS
    );
  }

  function pruneFreeRects(freeRects) {
    const res = [];
    for (let i = 0; i < freeRects.length; i++) {
      const a = freeRects[i];
      if (a.w <= 0.05 || a.h <= 0.05) continue;
      let dominated = false;
      for (let j = 0; j < freeRects.length; j++) {
        if (i === j) continue;
        const b = freeRects[j];
        if (isContainedIn(a, b)) {
          if (
            Math.abs(a.x - b.x) < EPS &&
            Math.abs(a.y - b.y) < EPS &&
            Math.abs(a.w - b.w) < EPS &&
            Math.abs(a.h - b.h) < EPS &&
            i < j
          ) {
            continue;
          }
          dominated = true;
          break;
        }
      }
      if (!dominated) res.push(a);
    }
    return res;
  }

  /**
   * 单次 MaxRects 条带排料执行
   * scoreMode:
   *  - 'min_strip_bssf': 优先不增加当前总长，再最靠左，再短边最贴合
   *  - 'bottom_left': 最靠左(x最小)，其次y最小
   *  - 'min_end_x': 优先 x + dx 最小，其次 y 最小
   */
  function runSingleMaxRects(items, rollWidth, scoreMode) {
    let freeRects = [{ x: 0, y: 0, w: INF_LEN, h: rollWidth }];
    const placements = [];
    let currentMaxX = 0;

    for (const item of items) {
      const candidates = [];
      // 方向 0：未旋转 -> dx = cutL (走布方向), dy = cutW (门幅方向)
      if (item.cutW <= rollWidth + EPS) {
        candidates.push({ dx: item.cutL, dy: Math.min(rollWidth, item.cutW), rotated: false });
      }
      // 方向 1：90°旋转 -> dx = cutW (走布方向), dy = cutL (门幅方向)
      if (item.allowRotate && Math.abs(item.cutL - item.cutW) > EPS && item.cutL <= rollWidth + EPS) {
        candidates.push({ dx: item.cutW, dy: Math.min(rollWidth, item.cutL), rotated: true });
      }
      // 极端容错兜底
      if (candidates.length === 0) {
        const minSide = Math.min(item.cutL, item.cutW, rollWidth);
        const maxSide = Math.max(item.cutL, item.cutW);
        candidates.push({ dx: maxSide, dy: minSide, rotated: item.cutL < item.cutW });
      }

      let best = null;

      for (const fr of freeRects) {
        for (const cand of candidates) {
          if (cand.dx <= fr.w + EPS && cand.dy <= fr.h + EPS) {
            const px = round2(fr.x);
            const py = round2(fr.y);
            const endX = px + cand.dx;
            const newMaxX = Math.max(currentMaxX, endX);
            const leftoverH = Math.abs(fr.h - cand.dy);

            let s1, s2, s3, s4;
            if (scoreMode === 'bottom_left') {
              s1 = px;
              s2 = py;
              s3 = endX;
              s4 = leftoverH;
            } else if (scoreMode === 'min_end_x') {
              s1 = endX;
              s2 = leftoverH;
              s3 = px;
              s4 = py;
            } else {
              // 'min_strip_bssf'
              s1 = newMaxX;
              s2 = leftoverH;
              s3 = px;
              s4 = py;
            }

            if (
              !best ||
              s1 < best.s1 - EPS ||
              (Math.abs(s1 - best.s1) <= EPS && s2 < best.s2 - EPS) ||
              (Math.abs(s1 - best.s1) <= EPS && Math.abs(s2 - best.s2) <= EPS && s3 < best.s3 - EPS) ||
              (Math.abs(s1 - best.s1) <= EPS && Math.abs(s2 - best.s2) <= EPS && Math.abs(s3 - best.s3) <= EPS && s4 < best.s4 - EPS)
            ) {
              best = { x: px, y: py, w: cand.dx, h: cand.dy, rotated: cand.rotated, s1, s2, s3, s4 };
            }
          }
        }
      }

      if (!best) {
        // 追加到末尾兜底
        const c = candidates[0];
        best = { x: round2(currentMaxX), y: 0, w: c.dx, h: c.dy, rotated: c.rotated };
      }

      const placedRect = {
        ...item,
        x: best.x,
        y: best.y,
        w: best.w,
        h: best.h,
        rotated: best.rotated
      };
      placements.push(placedRect);
      currentMaxX = round2(Math.max(currentMaxX, best.x + best.w));

      // 拆分所有相交的空闲矩形
      const nextFree = [];
      for (const fr of freeRects) {
        if (!rectsIntersect(placedRect, fr)) {
          nextFree.push(fr);
          continue;
        }
        if (placedRect.x > fr.x + EPS) {
          nextFree.push({ x: fr.x, y: fr.y, w: round2(placedRect.x - fr.x), h: fr.h });
        }
        if (placedRect.x + placedRect.w < fr.x + fr.w - EPS) {
          const nx = round2(placedRect.x + placedRect.w);
          nextFree.push({ x: nx, y: fr.y, w: round2(fr.x + fr.w - nx), h: fr.h });
        }
        if (placedRect.y > fr.y + EPS) {
          nextFree.push({ x: fr.x, y: fr.y, w: fr.w, h: round2(placedRect.y - fr.y) });
        }
        if (placedRect.y + placedRect.h < fr.y + fr.h - EPS) {
          const ny = round2(placedRect.y + placedRect.h);
          nextFree.push({ x: fr.x, y: ny, w: fr.w, h: round2(fr.y + fr.h - ny) });
        }
      }

      freeRects = pruneFreeRects(nextFree);
    }

    return {
      usedLengthCm: round2(currentMaxX),
      placements
    };
  }

  /**
   * 对单一面料分组执行多策略寻优 2D 排料
   */
  function packFabricGroup(fabric, groupPieces) {
    const rollWidth = Math.max(10, round2(fabric.rollWidth || 150));
    const pricePerMeter = Math.max(0, Number(fabric.pricePerMeter) || 0);
    const gsm = Math.max(0, Number(fabric.gsm) || 0);

    const { expanded, warnings } = expandAndSplicePieces(groupPieces, rollWidth);

    if (expanded.length === 0) {
      return {
        fabricId: fabric.id,
        fabricName: fabric.name,
        rollWidthCm: rollWidth,
        pricePerMeter,
        gsm,
        pieceCount: 0,
        usedLengthCm: 0,
        usedLengthM: 0,
        rollAreaCm2: 0,
        cutAreaCm2: 0,
        netAreaCm2: 0,
        utilizationPercent: 0,
        wastePercent: 0,
        fabricCost: 0,
        netWeightG: 0,
        grossWeightG: 0,
        placements: [],
        warnings: []
      };
    }

    // 多排序启发式 × 多评分准则 组合寻优，取耗布长度最短解
    const sorters = [
      (a, b) => (b.cutL * b.cutW) - (a.cutL * a.cutW) || Math.max(b.cutL, b.cutW) - Math.max(a.cutL, a.cutW),
      (a, b) => Math.max(b.cutL, b.cutW) - Math.max(a.cutL, a.cutW) || (b.cutL * b.cutW) - (a.cutL * a.cutW),
      (a, b) => b.cutW - a.cutW || b.cutL - a.cutL,
      (a, b) => (b.cutL + b.cutW) - (a.cutL + a.cutW)
    ];
    const scoreModes = ['min_strip_bssf', 'min_end_x', 'bottom_left'];

    let bestSolution = null;
    for (const sorter of sorters) {
      const sorted = expanded.slice().sort(sorter);
      for (const mode of scoreModes) {
        const candidate = runSingleMaxRects(sorted, rollWidth, mode);
        if (!bestSolution || candidate.usedLengthCm < bestSolution.usedLengthCm - EPS) {
          bestSolution = candidate;
        }
      }
    }

    const usedLengthCm = bestSolution.usedLengthCm;
    const usedLengthM = round2((usedLengthCm / 100) * 10) / 10 === 0
      ? Number((usedLengthCm / 100).toFixed(3))
      : Number((usedLengthCm / 100).toFixed(3));

    const rollAreaCm2 = usedLengthCm * rollWidth;
    let cutAreaCm2 = 0;
    let netAreaCm2 = 0;
    for (const pl of bestSolution.placements) {
      cutAreaCm2 += pl.w * pl.h;
      netAreaCm2 += pl.netAreaCm2;
    }

    const utilizationPercent = rollAreaCm2 > 0
      ? Math.min(100, Number(((cutAreaCm2 / rollAreaCm2) * 100).toFixed(1)))
      : 0;
    const wastePercent = rollAreaCm2 > 0
      ? Math.max(0, Number((100 - utilizationPercent).toFixed(1)))
      : 0;

    const exactMeters = usedLengthCm / 100;
    const fabricCost = Number((exactMeters * pricePerMeter).toFixed(2));

    // 克重换算：1 ㎡ = 10000 c㎡ -> g = (areaCm2 / 10000) * gsm
    const netWeightG = gsm > 0 ? Math.round((cutAreaCm2 / 10000) * gsm) : 0;
    const grossWeightG = gsm > 0 ? Math.round((rollAreaCm2 / 10000) * gsm) : 0;

    return {
      fabricId: fabric.id,
      fabricName: fabric.name,
      color: fabric.color || '#2563eb',
      rollWidthCm: rollWidth,
      pricePerMeter,
      gsm,
      pieceCount: bestSolution.placements.length,
      usedLengthCm,
      usedLengthM: Number(exactMeters.toFixed(3)),
      rollAreaCm2: round2(rollAreaCm2),
      cutAreaCm2: round2(cutAreaCm2),
      netAreaCm2: round2(netAreaCm2),
      utilizationPercent,
      wastePercent,
      fabricCost,
      netWeightG,
      grossWeightG,
      placements: bestSolution.placements,
      warnings
    };
  }

  /**
   * 批量对所有面料执行分组 2D 排料并汇总
   */
  function packAllFabrics(fabrics, pieces) {
    const resultsByFabric = {};
    const orderedResults = [];
    let totalFabricCost = 0;
    let totalFabricNetWeightG = 0;
    let totalCutPiecesCount = 0;
    let allWarnings = [];

    const validFabricIds = new Set(fabrics.map(f => f.id));
    const fallbackFabricId = fabrics[0] ? fabrics[0].id : null;

    for (const fab of fabrics) {
      const groupPieces = pieces.filter(p => {
        const fid = validFabricIds.has(p.fabricId) ? p.fabricId : fallbackFabricId;
        return fid === fab.id;
      });
      const res = packFabricGroup(fab, groupPieces);
      resultsByFabric[fab.id] = res;
      orderedResults.push(res);
      totalFabricCost += res.fabricCost;
      totalFabricNetWeightG += res.netWeightG;
      totalCutPiecesCount += res.pieceCount;
      if (res.warnings.length > 0) {
        allWarnings = allWarnings.concat(res.warnings.map(w => ({ ...w, fabricName: fab.name })));
      }
    }

    return {
      orderedResults,
      resultsByFabric,
      totalFabricCost: Number(totalFabricCost.toFixed(2)),
      totalFabricNetWeightG,
      totalCutPiecesCount,
      allWarnings
    };
  }

  /**
   * 渲染带标尺刻度与裁片信息的交互式 SVG 2D 门幅排料图
   */
  function renderNestingSVG(packResult, zoomScale) {
    if (!packResult || packResult.pieceCount === 0) {
      return `<div style="padding:28px;color:#64748b;font-size:13px;width:100%;text-align:center;">当前面料分组暂无分配裁片</div>`;
    }

    const scale = Number(zoomScale) || 2.1; // 1cm 对应的 px
    const padLeft = 46;
    const padTop = 30;
    const padRight = 28;
    const padBottom = 22;

    const displayLenCm = Math.max(30, packResult.usedLengthCm);
    const rollW = packResult.rollWidthCm;

    const rollPxW = Math.round(displayLenCm * scale);
    const rollPxH = Math.round(rollW * scale);
    const svgW = padLeft + rollPxW + padRight;
    const svgH = padTop + rollPxH + padBottom;

    // 柔和裁片配色盘
    const palette = [
      { fill: '#dbeafe', stroke: '#2563eb', text: '#1e3a8a' },
      { fill: '#d1fae5', stroke: '#059669', text: '#064e3b' },
      { fill: '#fef3c7', stroke: '#d97706', text: '#78350f' },
      { fill: '#ede9fe', stroke: '#7c3aed', text: '#4c1d95' },
      { fill: '#fce7f3', stroke: '#db2777', text: '#831843' },
      { fill: '#cffafe', stroke: '#0891b2', text: '#164e63' },
      { fill: '#ffedd5', stroke: '#ea580c', text: '#7c2d12' }
    ];
    const colorMap = {};
    let cIdx = 0;

    let ticksX = '';
    const stepX = displayLenCm > 400 ? 50 : displayLenCm > 150 ? 25 : 10;
    for (let cm = 0; cm <= Math.ceil(displayLenCm); cm += stepX) {
      const x = padLeft + cm * scale;
      if (x > padLeft + rollPxW + 2) break;
      ticksX += `<line x1="${x}" y1="${padTop - 5}" x2="${x}" y2="${padTop + rollPxH}" stroke="${cm % 100 === 0 ? '#94a3b8' : '#e2e8f0'}" stroke-dasharray="${cm === 0 ? '' : '3 3'}" stroke-width="1"/>`;
      ticksX += `<text x="${x}" y="${padTop - 9}" font-size="10" fill="#64748b" text-anchor="middle">${cm >= 100 && cm % 50 === 0 ? (cm / 100).toFixed(2).replace(/\.00$/, '') + 'm' : cm + 'cm'}</text>`;
    }

    let ticksY = '';
    const stepY = rollW >= 120 ? 30 : 20;
    for (let cm = 0; cm <= rollW; cm += stepY) {
      const y = padTop + cm * scale;
      ticksY += `<line x1="${padLeft - 4}" y1="${y}" x2="${padLeft + rollPxW}" y2="${y}" stroke="#f1f5f9" stroke-width="1"/>`;
      ticksY += `<text x="${padLeft - 7}" y="${y + 3}" font-size="10" fill="#64748b" text-anchor="end">${cm}</text>`;
    }
    if (rollW % stepY !== 0) {
      const yEnd = padTop + rollPxH;
      ticksY += `<text x="${padLeft - 7}" y="${yEnd + 3}" font-size="10" fill="#0f172a" font-weight="700" text-anchor="end">${rollW}</text>`;
    }

    let rectsHtml = '';
    for (const pl of packResult.placements) {
      if (!colorMap[pl.sourceId]) {
        colorMap[pl.sourceId] = palette[cIdx % palette.length];
        cIdx++;
      }
      const col = pl.spliced
        ? { fill: '#fef3c7', stroke: '#d97706', text: '#92400e' }
        : colorMap[pl.sourceId];

      const rx = padLeft + pl.x * scale;
      const ry = padTop + pl.y * scale;
      const rw = Math.max(2, pl.w * scale);
      const rh = Math.max(2, pl.h * scale);

      const safeTitle = String(pl.name).replace(/"/g, '&quot;');
      const dimLabel = `${pl.w}×${pl.h}cm`;
      const tipText = `${safeTitle} (第${pl.copyIndex}/${pl.totalCopies}片) | 净尺寸: ${pl.netL}×${pl.netW}cm | 下料毛寸: ${pl.w}×${pl.h}cm (单边缝份${pl.seam}cm)${pl.rotated ? ' | 已90°旋转排料' : ''}${pl.spliced ? ' | 超门幅自动拼接片' : ''}`;

      rectsHtml += `<g class="nest-piece" data-tip="${tipText}">`;
      rectsHtml += `<rect x="${rx + 0.6}" y="${ry + 0.6}" width="${Math.max(1, rw - 1.2)}" height="${Math.max(1, rh - 1.2)}" rx="2" fill="${col.fill}" stroke="${col.stroke}" stroke-width="1.3" ${pl.spliced ? 'stroke-dasharray="4 2"' : ''}/>`;

      // 内部缝份虚线示意（当视觉足够大时）
      const seamPx = pl.seam * scale;
      if (rw > seamPx * 2 + 16 && rh > seamPx * 2 + 16 && seamPx >= 2) {
        rectsHtml += `<rect x="${rx + seamPx}" y="${ry + seamPx}" width="${rw - 2 * seamPx}" height="${rh - 2 * seamPx}" fill="none" stroke="${col.stroke}" stroke-opacity="0.32" stroke-dasharray="2 2" stroke-width="0.9"/>`;
      }

      if (rw >= 38 && rh >= 18) {
        const shortName = pl.name.length > Math.floor(rw / 9)
          ? pl.name.slice(0, Math.max(3, Math.floor(rw / 9) - 1)) + '…'
          : pl.name;
        const badge = `${pl.rotated ? '↻ ' : ''}${pl.spliced ? '✂ ' : ''}${shortName}`;
        rectsHtml += `<text x="${rx + rw / 2}" y="${ry + rh / 2 - (rh >= 32 ? 3 : -3)}" font-size="10.5" font-weight="700" fill="${col.text}" text-anchor="middle">${badge}</text>`;
        if (rh >= 32 && rw >= 48) {
          rectsHtml += `<text x="${rx + rw / 2}" y="${ry + rh / 2 + 10}" font-size="9.5" fill="${col.text}" fill-opacity="0.85" text-anchor="middle">${dimLabel}</text>`;
        }
      }
      rectsHtml += `</g>`;
    }

    const cutLineX = padLeft + packResult.usedLengthCm * scale;

    return `
      <svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" style="display:block;user-select:none;">
        <defs>
          <pattern id="wasteHatch" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
            <line x1="0" y1="0" x2="0" y2="8" stroke="#cbd5e1" stroke-width="1.2" stroke-opacity="0.5"/>
          </pattern>
        </defs>
        <!-- 布卷底纹（损耗余料区域） -->
        <rect x="${padLeft}" y="${padTop}" width="${rollPxW}" height="${rollPxH}" fill="url(#wasteHatch)" stroke="#475569" stroke-width="1.5"/>
        ${ticksX}
        ${ticksY}
        ${rectsHtml}
        <!-- 断布裁切红线 -->
        <line x1="${cutLineX}" y1="${padTop - 8}" x2="${cutLineX}" y2="${padTop + rollPxH + 6}" stroke="#e11d48" stroke-width="2" stroke-dasharray="5 3"/>
        <text x="${cutLineX}" y="${padTop + rollPxH + 17}" font-size="10.5" font-weight="700" fill="#e11d48" text-anchor="middle">断布线 ${packResult.usedLengthM}m (${packResult.usedLengthCm}cm)</text>
        <text x="12" y="${padTop + rollPxH / 2}" font-size="10.5" font-weight="600" fill="#475569" transform="rotate(-90 12 ${padTop + rollPxH / 2})" text-anchor="middle">门幅 ${rollW}cm</text>
      </svg>
    `;
  }

  const exported = {
    expandAndSplicePieces,
    packFabricGroup,
    packAllFabrics,
    renderNestingSVG
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (global) {
    global.Packer2D = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
