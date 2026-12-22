/* 下料表：按生产数量、裁床长度、拉布层数排出分床计划、卷数和领料
 * 思路：每种面料先找“一床排几套”（唛架长 + 每层余量 ≤ 裁床长），
 * 在能放下的套数里取总用布最少的；再按最多拉布层数分床，按卷长算要买几卷。 */
(function (g) {
  'use strict';
  const { pos } = g.U;
  const PK = g.Packer;
  const MAX_SETS = 12; // 一床最多试排几套（再多排料太慢，收益也小）
  const cache = new Map();

  function packCached(fabric, pcs, k) {
    const key = JSON.stringify([fabric.width, fabric.selvedge, fabric.shrinkL, fabric.shrinkW,
      pcs.map((p) => [p.id, p.name, p.weightArea, p.netArea, p.locked, p.matchesTemplate, p.l, p.w, p.hemmed, p.flat, p.spliceSeam, p.seam, p.qty, p.rotate, p.shape]), k]);
    if (cache.has(key)) return cache.get(key);
    const r = PK.packFabric(Object.assign({}, fabric, { endLoss: 0 }), pcs, k);
    if (cache.size > 300) cache.clear();
    cache.set(key, r);
    return r;
  }

  const code = (i) => (i < 26 ? String.fromCharCode(65 + i) : 'Z' + (i - 25));

  /* opts: { qty, spare, bedM, maxPly, plyLoss, rollM } */
  function plan(st, opts) {
    const qty = Math.max(1, Math.round(pos(opts.qty, 1)));
    const spare = pos(opts.spare);
    const sets = Math.ceil(qty * (1 + spare / 100) - 1e-9);
    const bed = pos(opts.bedM) * 100;
    const maxPly = Math.max(1, Math.round(pos(opts.maxPly, 1)));
    const plyLoss = pos(opts.plyLoss);
    const rollM = pos(opts.rollM);

    // 裁片编号按裁片清单顺序：A、B、C…
    const codes = {};
    st.pieces.forEach((p, i) => (codes[p.id] = code(i)));

    const fabrics = [];
    st.fabrics.forEach((f) => {
      const pcs = st.pieces.filter((p) => p.fabric === f.id && pos(p.qty) > 0 && pos(p.l) > 0 && pos(p.w) > 0);
      if (!pcs.length) return;
      const warnings = [];
      const one = packCached(f, pcs, 1);
      if (!one.placements.length) {
        fabrics.push({ fabric: f, pcs, warnings: one.warnings.length ? one.warnings : ['排料失败'], failed: true });
        return;
      }
      // 试排 1..kMax 套，取总用布最少的；同样用布取套数多的（层数少，裁得快）
      const est = bed > 0 ? Math.floor((bed - plyLoss) / one.markerLen) : 1;
      const kMax = Math.max(1, Math.min(MAX_SETS, sets, est + 2));
      let best = null;
      for (let k = 1; k <= kMax; k++) {
        const pk = k === 1 ? one : packCached(f, pcs, k);
        if (!pk.placements.length) break;
        const plyCm = pk.markerLen + plyLoss;
        if (k > 1 && bed > 0 && plyCm > bed + 1e-6) break;
        const plies = Math.ceil(sets / k);
        const total = plies * plyCm;
        if (!best || total < best.total - 0.5 || (Math.abs(total - best.total) <= 0.5 && k > best.k)) best = { k, pk, plyCm, plies, total };
      }
      const { k, pk, plyCm, plies } = best;
      if (bed > 0 && plyCm > bed + 1e-6) warnings.push(`一套裁片的唛架就有 ${(plyCm / 100).toFixed(2)} 米，超过裁床长度 ${(bed / 100).toFixed(1)} 米，需要分段拉布或换长裁床`);

      // 分床：每床拉满 maxPly 层，最后一床放余数
      const lays = [];
      let left = plies;
      while (left > 0) {
        const n = Math.min(maxPly, left);
        lays.push({ plies: n, sets: n * k, m: (n * plyCm) / 100 });
        left -= n;
      }
      const totalM = (plies * plyCm) / 100;
      const cutSets = plies * k;

      // 卷：一层不能跨卷接，按“每卷能拉几层”算
      let rolls = null;
      if (rollM > 0) {
        const plyM = plyCm / 100;
        const perRoll = Math.floor(rollM / plyM + 1e-9);
        if (perRoll < 1) {
          warnings.push(`每层 ${plyM.toFixed(2)} 米，超过每卷布长 ${rollM} 米，无法按卷拉布`);
        } else {
          const n = Math.ceil(plies / perRoll);
          const lastPlies = plies - perRoll * (n - 1);
          rolls = {
            n, perRoll, lastPlies, plyM,
            fullUse: perRoll * plyM, fullLeft: rollM - perRoll * plyM,
            lastUse: lastPlies * plyM, lastLeft: rollM - lastPlies * plyM,
            buyM: n * rollM, leftM: n * rollM - totalM,
          };
        }
      }

      // 裁片行
      const U = pos(f.width) - pos(f.selvedge);
      const rows = pcs.map((p) => {
        const ex = PK.expandPiece(p, f, U);

        const perSet = Math.round(pos(p.qty)) * (ex.panels || 1);
        const inMarker = pk.placements.filter((x) => x.id === p.id);
        // Use actual placements: warp and weft shrinkage can differ after a turn.
        const sizes=[];
        for(const item of inMarker){
          let size=sizes.find(x=>x.rot===item.rot);
          if(!size){size={rot:item.rot,a:item.a,b:item.b,count:0};sizes.push(size);}
          size.count++;
        }
        const o=sizes[0];
        const rotated = inMarker.filter((x) => x.rot).length;
        return {
          id: p.id, code: codes[p.id], name: p.name, shape: p.shape,
          sizes, cutA: o ? o.a : 0, cutB: o ? o.b : 0, split: ex.split ? ex.panels : 0,
          grain: !p.rotate ? '经向（不可转）' : rotated === 0 ? '经向' : rotated === inMarker.length ? '横向（转 90°）' : '经向 / 横向混排',
          perSet, perMarker: inMarker.length, need: perSet * sets, cut: inMarker.length * plies,
        };
      });

      fabrics.push({
        fabric: f, pcs, rows, k, pk, plyCm, plies, lays, totalM, cutSets, extra: cutSets - sets, rolls, warnings: warnings.concat(pk.warnings),
        perUnitM: totalM / qty, price: pos(f.price), amount: totalM * pos(f.price),
        piecesTotal: rows.reduce((s, r) => s + r.cut, 0),
      });
    });

    return {
      qty, spare, sets, bed, maxPly, plyLoss, rollM, codes, fabrics,
      piecesTotal: fabrics.reduce((s, f) => s + (f.piecesTotal || 0), 0),
      totalM: fabrics.reduce((s, f) => s + (f.totalM || 0), 0),
      lays: fabrics.reduce((s, f) => s + (f.lays ? f.lays.length : 0), 0),
      rolls: fabrics.reduce((s, f) => s + (f.rolls ? f.rolls.n : 0), 0),
    };
  }

  /* 领料：辅料按“生产套数（含备品）× 单件用量”，计件的向上取整 */
  function requisition(st, accRows, pkg, P) {
    const rows = [];
    st.accessories.forEach((a, i) => {
      if (!a.on) return;
      const r = accRows[i];
      const raw = r.usage * P.sets;
      const piece = a.unit !== '米';
      const amt = piece ? Math.ceil(raw - 1e-9) : Math.ceil(raw * 10 - 1e-9) / 10;
      rows.push({ kind: '辅料', name: a.name, spec: a.spec, unit: a.unit, per: r.usage, qty: amt, price: pos(a.price), amount: amt * pos(a.price) });
    });
    const u = st.packaging.unit, c = st.packaging.carton;
    rows.push({ kind: '包材', name: u.kind || '单品包装', spec: `${pos(u.L)}×${pos(u.W)}×${pos(u.H)}cm`, unit: '个', per: 1, qty: P.qty, price: pos(u.price), amount: P.qty * pos(u.price) });
    if (pkg.cartons) rows.push({ kind: '包材', name: '外箱', spec: `内径 ${pos(c.L)}×${pos(c.W)}×${pos(c.H)}cm，每箱 ${pkg.perCtn} 件`, unit: '个', per: pkg.cartons / P.qty, qty: pkg.cartons, price: pos(c.price), amount: pkg.cartons * pos(c.price), note: pkg.lastCtn !== pkg.perCtn ? `尾箱 ${pkg.lastCtn} 件` : '' });
    return rows;
  }

  g.CutPlan = { plan, requisition };
})(window);
