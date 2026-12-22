/* 模块 02：多面料 2D 排料
 * 算法：MaxRects（条带模式，门幅固定、长度不限），多种排序 × 多种落位规则取最短唛架。
 * 选 MaxRects 而不是 Guillotine：裁片都是矩形、数量少，MaxRects 允许非一刀切布局，
 * 实测同样数据下唛架更短；裁床是电剪/激光，不要求一刀切。
 * 坐标：x 沿布卷长度（经向），y 横跨门幅（纬向）；a = 沿长度尺寸，b = 横跨尺寸。 */
(function (g) {
  'use strict';
  const { pos } = g.U;
  const EPS = 1e-6;

  /* 一片裁片 → 可选摆放方向（含缝份、缩水），放不下门幅时自动拼接拆分 */
  function netPieceArea(pc){
    if(pc.flat&&pc.weightArea&&(!pc.locked||pc.matchesTemplate))return pc.weightArea;
    return pc.shape==='circle' ? Math.PI*pos(pc.l)*pos(pc.w)/4 :
        pc.netArea && (!pc.locked || pc.matchesTemplate) ? pc.netArea : pos(pc.l)*pos(pc.w);
  }
  function cutWidth(pc) {
    return pos(pc.w)+(pc.flat?0:pc.hemmed?1:2)*pos(pc.seam);
  }
  function expandPiece(pc, fabric, U) {
    const s = pc.flat ? 0 : pos(pc.seam);
    const kL = 1 + pos(fabric.shrinkL) / 100;
    const kW = 1 + pos(fabric.shrinkW) / 100;
    const l = pos(pc.l), w = pos(pc.w);
    const o0 = { a: (l + 2 * s) * kL, b: cutWidth(pc) * kW, rot: false, netAcross: w, netAlong: l };
    const o1 = { a: cutWidth(pc) * kL, b: (l + 2 * s) * kW, rot: true, netAcross: l, netAlong: w };
    const opts = pc.rotate ? [o0, o1] : [o0];
    const fit = opts.filter((o) => o.b <= U + EPS);
    if (fit.length) return { panels: 1, orients: fit, split: false };

    // 超门幅：沿纬向拆成 n 片拼接，每条拼缝两侧各加一道缝份
    const base = pc.rotate && o1.netAcross < o0.netAcross ? o1 : o0;
    const splice=pc.flat?pos(pc.spliceSeam ?? pc.seam):s;
    if (2 * splice * kW >= U) return { error: '缝份大于可用门幅' };
    // Split into equal cut widths. A folded bottom replaces just one outside seam.
    const across = base.netAcross - 2*(splice-s) - (pc.hemmed && !base.rot ? s : 0);
    let n = 2;
    while ((across / n + 2 * splice) * kW > U + EPS && n < 50) n++;
    if ((across/n+2*splice)*kW>U+EPS)return {error:"拆片超过 50 片，请检查门幅"};
    const panel = { a: base.a, b: (across / n + 2 * splice) * kW, rot: base.rot, netAcross: base.netAcross / n, netAlong: base.netAlong };
    return { panels: n, orients: [panel], split: true };
  }

  /* ---------- MaxRects 条带 ---------- */
  function packOnce(items, U, rule) {
    const BIG = 1e7;
    let free = [{ x: 0, y: 0, w: BIG, h: U }];
    const placed = [];
    let maxX = 0;

    for (const it of items) {
      let best = null;
      for (const f of free) {
        for (const o of it.orients) {
          if (o.a > f.w + EPS || o.b > f.h + EPS) continue;
          const x = f.x, y = f.y;
          let s1, s2;
          if (rule === 'bl') { s1 = x + o.a; s2 = y; }
          else if (rule === 'left') { s1 = x; s2 = y; }
          else {
            // 贴合度：横向剩余越少越好；长度方向按“超出当前唛架”的部分计
            const over = Math.max(0, x + o.a - maxX);
            s1 = over * 4 + (f.h - o.b);
            s2 = x;
          }
          if (!best || s1 < best.s1 - EPS || (Math.abs(s1 - best.s1) <= EPS && s2 < best.s2)) {
            best = { s1, s2, x, y, o };
          }
        }
      }
      if (!best) return null;
      const r = { x: best.x, y: best.y, a: best.o.a, b: best.o.b, it, o: best.o };
      placed.push(r);
      maxX = Math.max(maxX, r.x + r.a);
      free = splitFree(free, r);
    }
    return { placed, length: maxX };
  }

  function splitFree(free, r) {
    const out = [];
    for (const f of free) {
      if (r.x >= f.x + f.w - EPS || r.x + r.a <= f.x + EPS || r.y >= f.y + f.h - EPS || r.y + r.b <= f.y + EPS) {
        out.push(f);
        continue;
      }
      if (r.x > f.x + EPS) out.push({ x: f.x, y: f.y, w: r.x - f.x, h: f.h });
      if (r.x + r.a < f.x + f.w - EPS) out.push({ x: r.x + r.a, y: f.y, w: f.x + f.w - r.x - r.a, h: f.h });
      if (r.y > f.y + EPS) out.push({ x: f.x, y: f.y, w: f.w, h: r.y - f.y });
      if (r.y + r.b < f.y + f.h - EPS) out.push({ x: f.x, y: r.y + r.b, w: f.w, h: f.y + f.h - r.y - r.b });
    }
    // 去掉被包含的空闲矩形
    return out.filter((a, i) =>
      a.w > EPS && a.h > EPS &&
      !out.some((b, j) => j !== i &&
        a.x >= b.x - EPS && a.y >= b.y - EPS &&
        a.x + a.w <= b.x + b.w + EPS && a.y + a.h <= b.y + b.h + EPS &&
        (j < i || a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h)));
  }

  const ORDERS = [
    (p, q) => q.area - p.area,
    (p, q) => q.maxB - p.maxB || q.area - p.area,
    (p, q) => q.maxA - p.maxA || q.area - p.area,
    (p, q) => q.maxSide - p.maxSide || q.area - p.area,
    (p, q) => q.perim - p.perim,
  ];
  const RULES = ['bl', 'fit', 'left'];

  function bestPack(items, U) {
    items.forEach((it) => {
      const o = it.orients[0];
      it.area = o.a * o.b;
      it.maxB = Math.max(...it.orients.map((x) => x.b));
      it.maxA = Math.max(...it.orients.map((x) => x.a));
      it.maxSide = Math.max(o.a, o.b);
      it.perim = o.a + o.b;
    });
    let best = null;
    for (const ord of ORDERS) {
      const sorted = items.slice().sort(ord);
      for (const rule of RULES) {
        const res = packOnce(sorted, U, rule);
        if (res && (!best || res.length < best.length - EPS)) best = res;
      }
    }
    return best;
  }

  /* 一个面料组的完整排料：sets = 同床件数 */
  function packFabric(fabric, pieces, sets) {
    sets = Math.max(1, Math.round(pos(sets, 1)));
    const width = pos(fabric.width);
    const U = width - pos(fabric.selvedge);
    const res = {
      fabricId: fabric.id, width, usable: U, sets, placements: [], warnings: [], splits: [],
      length: 0, markerLen: 0, perUnitM: 0, utilization: 0, netRatio: 0, cutArea: 0, netArea: 0, panelsPerSet: 0,
    };
    if (U <= 0) { res.warnings.push('可用门幅为 0，请检查门幅和布边'); return res; }

    const items = [];
    for (const pc of pieces) {
      const q = Math.max(0, Math.round(pos(pc.qty)));
      if (!q || pos(pc.l) <= 0 || pos(pc.w) <= 0) continue;
      const ex = expandPiece(pc, fabric, U);
      if (ex.error) { res.warnings.push(`「${pc.name}」${ex.error}`); return res; }
      if (ex.split) res.splits.push({ id: pc.id, name: pc.name, panels: ex.panels });
      const netArea = netPieceArea(pc);
      if(pc.locked && !pc.matchesTemplate && pc.tpl)res.warnings.push('「'+pc.name+'」手改尺寸与模板不符，请核对或恢复模板。');
      if(pc.shape==='circle' && +pc.l!==+pc.w)res.warnings.push('顶圆长宽不同，当前按椭圆估算，需复核侧围。');
      res.netArea += netArea * q;
      res.panelsPerSet += ex.panels * q;
      for (let k = 0; k < q * sets; k++) {
        for (let p = 0; p < ex.panels; p++) {
          items.push({ pc, copy:k%q, orients: ex.orients, panel: ex.split ? `${p + 1}/${ex.panels}` : '' });
        }
      }
    }
    if (!items.length) return res;

    const packed = bestPack(items, U);
    if (!packed) { res.warnings.push('排料失败：有裁片放不进门幅'); return res; }

    res.markerLen = packed.length;
    res.length = packed.length + pos(fabric.endLoss);
    res.perUnitM = res.length / sets / 100;
    res.placements = packed.placed.map((r) => ({
      x: r.x, y: r.y, a: r.a, b: r.b, id: r.it.pc.id, name: r.it.pc.name,
      rot: r.o.rot, copy:r.it.copy, panel: r.it.panel, shape: r.it.pc.shape,
    }));
    res.cutArea = packed.placed.reduce((s, r) => s + r.a * r.b, 0) / sets;
    res.utilization = res.cutArea * sets / (width * res.length);
    res.netRatio=res.netArea*sets/(width*res.length);
    res.splits.forEach((s) => res.warnings.push(`「${s.name}」超出门幅，已自动拆成 ${s.panels} 片拼接（每条拼缝两侧各加缝份）`));
    return res;
  }

  /* 门幅临界提示：某裁片只差几厘米就能在门幅里多排一片 */
  function widthHints(fabric, pieces, sets, base) {
    const U = pos(fabric.width) - pos(fabric.selvedge);
    const kW = 1 + pos(fabric.shrinkW) / 100;
    const hints = [];
    if (!base || !base.length || U <= 0) return hints;
    const tried = new Set();
    for (const pc of pieces) {
      const s = pos(pc.seam);
      const cands = pc.hemmed ? [] : [pos(pc.w)];
      if (pc.rotate) cands.push(pos(pc.l));
      for (const net of cands) {
        const key = net + '|' + s;
        if (tried.has(key)) continue;
        tried.add(key);
        const cut = (net + 2 * s) * kW;
        if (cut > U) continue;
        const k = Math.floor(U / cut + EPS);
        // 同一净尺寸、同缝份的裁片一起改（例如罩子四面共用高度 H）
        const names = [];
        let count = 0;
        pieces.forEach((p) => {
          if (pos(p.seam) !== s) return;
          if ((!p.hemmed && pos(p.w) === net) || (p.rotate && pos(p.l) === net)) { names.push(p.name); count += pos(p.qty); }
        });
        if (count * sets < 2) continue;

        // 方案 A：减小尺寸（差 8cm 以内才提示）
        const need = cut - U / (k + 1);
        if (need > 0.05 && need <= 8 && !pieces.some(p=>['round','irregular','profile','chair'].includes(p.tplType)||p.shape==='circle')) {
          const reduce = Math.ceil((need / kW) * 10 - 1e-6) / 10;
          const trial = pieces.map((p) => {
            if (pos(p.seam) !== s) return p;
            if (!p.hemmed && pos(p.w) === net) return Object.assign({}, p, { w: net - reduce });
            if (p.rotate && pos(p.l) === net) return Object.assign({}, p, { l: net - reduce });
            return p;
          });
          const r = packFabric(fabric, trial, sets);
          const saved = base.perUnitM - r.perUnitM;
          if (saved >= 0.02 && saved / base.perUnitM >= 0.05) {
            const seamTo = Math.round((s - reduce / 2) * 100) / 100;
            hints.push({
              kind: 'size', names, net, reduce, savedM: saved, savedPct: saved / base.perUnitM,
              perRow: k + 1, seam: s, seamTo: seamTo >= 0.5 ? seamTo : null, newUtil: r.utilization,
            });
          }
        }
        // 方案 B：换更宽门幅（加宽 30cm 以内）
        const needW = Math.ceil((k + 1) * cut + pos(fabric.selvedge));
        if (needW > pos(fabric.width) && needW - pos(fabric.width) <= 30) {
          const r = packFabric(Object.assign({}, fabric, { width: needW }), pieces, sets);
          const saved = base.perUnitM - r.perUnitM;
          if (saved >= 0.02 && saved / base.perUnitM >= 0.05) {
            hints.push({ kind: 'width', names, net, needW, savedM: saved, savedPct: saved / base.perUnitM, perRow: k + 1, newUtil: r.utilization });
          }
        }
      }
    }
    hints.sort((x, y) => y.savedM - x.savedM);
    const size = hints.filter((h) => h.kind === 'size').slice(0, 2);
    const width = hints.filter((h) => h.kind === 'width').sort((a, b) => a.needW - b.needW).slice(0, 1);
    return size.concat(width);
  }

  g.Packer = { netPieceArea, cutWidth, packFabric, widthHints, expandPiece };
})(window);
