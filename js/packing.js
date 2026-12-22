/* 模块 04：单品包装与外箱装箱
 * 单品包装（袋/盒）尺寸 + 外箱尺寸 → 每箱件数（6 种摆放取最多，整齐码放）、
 * 箱数、毛重、体积、单件包装分摊，以及按指定件数反推外箱尺寸。 */
(function (g) {
  'use strict';
  const { pos } = g.U;

  const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  const CONTAINERS = [['20GP', 28], ['40GP', 58], ['40HQ', 68]]; // 实际可装体积（m³）的常用经验值

  /* 单品 u=[a,b,c] 在内径 c=[A,B,C] 里整齐码放，最多能放几件 */
  function fit(u, c) {
    let best = { n: 0, nx: 0, ny: 0, nz: 0, dims: u };
    if (!u.every((v) => v > 0) || !c.every((v) => v > 0)) return best;
    PERMS.forEach((pm) => {
      const d = pm.map((i) => u[i]);
      const nx = Math.floor(c[0] / d[0] + 1e-9), ny = Math.floor(c[1] / d[1] + 1e-9), nz = Math.floor(c[2] / d[2] + 1e-9);
      const n = nx * ny * nz;
      if (n > best.n) best = { n, nx, ny, nz, dims: d };
    });
    return best;
  }

  /* 要装 n 件时，表面积最小（最省纸板）的码放方式和外箱外径 */
  function suggest(u, n, wall) {
    if (!(n > 0) || !u.every((v) => v > 0)) return null;
    let best = null;
    const add = 2 * wall + 1; // 两侧壁厚 + 1cm 松量
    for (let nx = 1; nx <= n; nx++) {
      for (let ny = 1; nx * ny <= n; ny++) {
        const nz = Math.ceil(n / (nx * ny));
        if (nx * ny * nz - n >= nx * ny) continue;
        PERMS.forEach((pm) => {
          const d = pm.map((i) => u[i]);
          const o = [nx * d[0] + add, ny * d[1] + add, nz * d[2] + add].sort((x, y) => y - x);
          const area = 2 * (o[0] * o[1] + o[1] * o[2] + o[0] * o[2]);
          const spare = nx * ny * nz - n;
          if (o[0] > 120) return; // 单边过长不好搬运
          if (!best || spare < best.spare || (spare === best.spare && area < best.area)) best = { nx, ny, nz, outer: o, inner: o.map(v=>Math.round((v-2*wall)*100)/100), area, spare };
        });
      }
    }
    return best;
  }

  function analyze(pk, productG, orderQty) {
    const U = pk.unit || {}, C = pk.carton || {};
    const u = [pos(U.L), pos(U.W), pos(U.H)];
    const wall = pos(C.wall);
    const inner = [pos(C.L), pos(C.W), pos(C.H)];
    const estimated = inner.map(v=>v>0?Math.round((v+2*wall)*100)/100:0);
    const measured = [C.outerL,C.outerW,C.outerH].map(v=>pos(v));
    const valid = measured.every((v,i)=>inner[i]>0 && v>=inner[i]);
    const outer = valid ? measured : estimated;
    const auto = fit(u, inner);
    const manual = C.mode === 'manual';
    const unitG = productG + pos(U.g);
    const ctnKg = pos(C.kg);
    const maxKg = pos(C.maxKg);
    // 毛重上限允许的件数；自动装箱取尺寸和重量两者中较小的
    const weightAllow = maxKg > 0 && ctnKg > maxKg ? 0 : maxKg > 0 && unitG > 0 ? Math.max(0, Math.floor(((maxKg - ctnKg) * 1000) / unitG + 1e-9)) : Infinity;
    const weightLimited = !manual && weightAllow < auto.n;
    const perCtn = manual ? Math.max(0, Math.floor(pos(C.perCtn))) : Math.min(auto.n, weightAllow);
    const invalid = !perCtn || (maxKg>0 && ctnKg+perCtn*unitG/1000>maxKg+1e-9);
    const grossKg = perCtn * unitG / 1000 + ctnKg;
    const cbm = outer[0] * outer[1] * outer[2] / 1e6;
    const qty = Math.max(1, Math.floor(pos(orderQty, 1)));
    const cartons = perCtn > 0 ? Math.ceil(qty / perCtn) : 0;
    const lastCtn = perCtn > 0 ? qty - (cartons - 1) * perCtn : 0;
    const cartonShare = cartons * pos(C.price) / qty;
    const perUnitCost = pos(U.price) + cartonShare;
    const fillRate = perCtn > 0 && inner.every((v) => v > 0) ? Math.min(1, (perCtn * u[0] * u[1] * u[2]) / (inner[0] * inner[1] * inner[2])) : 0;

    const warnings = [];
    if (measured.some(Boolean) && !valid) warnings.push('实测外径须填全且不小于内径，暂按壁厚估算物流体积。');
    if (inner.some(v=>!v)) warnings.push('请填写完整的外箱内径。');
    if (!u.every((v) => v > 0)) warnings.push('请填写单品包装的长、宽、高。');
    else if (!manual && outer.every((v) => v > 0) && auto.n === 0) warnings.push('单品包装比外箱内径还大，一件也放不下：请加大外箱或改小包装。');
    if (manual && perCtn > auto.n)
      warnings.push(`按外箱内径整齐码放最多 ${auto.n} 件，手填 ${perCtn} 件需要折叠或压缩，请实际装箱核对。`);
    if (weightLimited && perCtn > 0)
      warnings.push(`按尺寸每箱能装 ${auto.n} 件，但毛重会超过上限 ${maxKg}kg，已按重量改为每箱 ${perCtn} 件。`);
    if (weightLimited && perCtn === 0)
      warnings.push(`空箱加一件就超过毛重上限 ${maxKg}kg，请检查毛重上限或空箱重量。`);
    if (manual && maxKg > 0 && perCtn > 0 && grossKg > maxKg + 1e-9)
      warnings.push(`单箱毛重 ${grossKg.toFixed(1)}kg 超过上限 ${maxKg}kg，每箱最多装 ${weightAllow} 件。`);
    const containers = cbm > 0 && perCtn > 0 ? CONTAINERS.map(([k, v]) => ({ k, ctns: Math.floor(v / cbm), pcs: Math.floor(v / cbm) * perCtn })) : [];

    return {
      u, inner, outer, invalid, measured:valid, auto, manual, perCtn, weightLimited, maxKg, unitG, ctnKg, grossKg, cbm, qty, cartons, lastCtn, cartonShare, perUnitCost, fillRate,
      totalKg: cartons * ctnKg + qty * unitG / 1000, totalCbm: cartons * cbm, warnings, containers,
      suggest: suggest(u, perCtn, wall),
    };
  }

  g.Packing = { fit, suggest, analyze };
})(window);
