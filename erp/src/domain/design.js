'use strict';
/* 核价方案库、报价。金额和用料只来自 Scheme（js/scheme.js），ERP 不重算公式。
 * 方案存完整参数 S（尺寸、裁片、3D、面料、辅料、工序、包装、利润税费），可随时恢复继续改；
 * 报价和订单各自冻结一份结果快照，之后材料涨价或公式更新都不影响。 */

/* 客户要的发票类型 → 用核价结果里的哪个价。税率取方案里的设置，不在这里另设 */
const TAX_KIND = { vat: '专票含税含运', plain: '普票', none: '不开票' };
const priceOf = (cost, kind) => (kind === 'vat' ? cost.vat : kind === 'plain' ? cost.plain : cost.untaxed);
/* 订单要用的税率：不开票的收入同样要申报，按主体的征收率拆税 */
function rateOf(S, kind, storeId) {
  if (kind === 'vat') return +S.pricing.vatRate || 0;
  if (kind === 'plain') return +S.pricing.plainRate || 0;
  const st = store(storeId), e = st && entity(st.entity);
  return e && e.tax === '一般纳税人' ? DB.cfg.pricing.vatRate : DB.cfg.pricing.plainRate;
}
/* 开票主体的默认发票类型：一般纳税人开专票，小规模开普票 */
const defaultKind = (storeId) => { const s = store(storeId), e = s && entity(s.entity); return e && e.tax === '一般纳税人' ? 'vat' : 'plain'; };

/* ERP 新建方案的默认值：同一份 Scheme.defaults，再套公司参数和仓储现价。快速核价也走这里 */
function newScheme(fabricId) {
  const c = DB.cfg.pricing, m = mat(fabricId) || DB.mats.find((x) => x.kind === '面料');
  const S = Scheme.defaults(fabricOf(m));
  S.name = '新方案';
  Object.assign(S.pricing, { wasteRate: c.wasteRate, profitMode: 'markup', profitValue: c.profit, freight: c.freight, vatRate: c.vatRate, plainRate: c.plainRate, usdRate: c.usdRate, orderQty: c.orderQty });
  Object.assign(S.cut, { spare: c.spare, bedM: c.bedM, maxPly: c.maxPly, plyLoss: c.plyLoss, rollM: c.rollM });
  S.accessories.forEach((a) => { const x = findMat('辅料', a.name, a.spec); if (x) { a.price = r4(x.price); a.name = x.name; } });
  const bag = findMat('包材', S.packaging.unit.kind), ctn = DB.mats.find((x) => x.kind === '包材' && /59.*39.*41/.test(x.name));
  if (bag) S.packaging.unit.price = r4(bag.price);
  if (ctn) S.packaging.carton.price = r4(ctn.price);
  return S;
}
const fabricOf = (m) => ({ name: m.name, width: m.width, gsm: m.gsm, price: r4(m.price), color: '' });
/* 快速核价：几个字段 → 完整方案。结果可以直接在专业核价里打开继续改 */
function quickScheme(f) {
  let S = newScheme(f.fabric);
  S = Scheme.variantOf({ name: Templates.TYPES[f.type].name, type: f.type, L: f.L, W: f.W, H: f.H, D: f.D, F: f.F, depth: f.depth, stem: f.stem, left: f.left, qty: Math.max(1, Math.round(+f.qty || 0)) }, S);
  if (f.profit !== '' && f.profit != null) S.pricing.profitValue = +f.profit;
  if (f.freight !== '' && f.freight != null) S.pricing.freight = +f.freight;
  return S;
}
/* 物料档案匹配：先全名，再别名，再名称 + 规格 */
function findMat(kind, name, spec) {
  const full = name + (spec && kind === '包材' ? ' ' + String(spec).split('，')[0].replace('内径 ', '') : '');
  return DB.mats.find((x) => x.kind === kind && (x.name === name || x.name === full)) ||
    DB.mats.find((x) => x.kind === kind && (x.alias || []).includes(name) && (kind !== '包材' || !/外箱/.test(name) || !spec || x.name.replace(/\D+/g, 'x').includes(String(spec).split('，')[0].replace(/[^\d.×]/g, '').replace(/×/g, 'x'))));
}

/* 冻结结果：订单、报价、打印、利润复盘都读这份，不再重新计算 */
function snapshot(S0) {
  const S = Scheme.normalize(clone(S0)), R = Scheme.calc(S, false);
  if (R.block) return { error: R.block };
  const qty = R.pkg.qty, P = Scheme.cutPlan(S, R, qty), c = R.cost;
  if (P.fabrics.some((f) => f.failed)) return { error: '排料未完成，请核对裁片和门幅' };
  const num = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'number'));
  return {
    engine: Scheme.VERSION, name: S.name, spec: specText(S), type: S.product.type, qty, sets: P.sets, cost: { ...num(c), usd: c.usd, formula: c.formula }, taxMode: S.pricing.taxMode, freight: +S.pricing.freight || 0,
    usage: r4(sum(R.fabrics, (f) => f.perUnitM)), weight: r2(R.productG), pkg: { perCtn: R.pkg.perCtn, cartons: R.pkg.cartons, lastCtn: R.pkg.lastCtn, outer: R.pkg.outer, grossKg: r2(R.pkg.grossKg), totalKg: r2(R.pkg.totalKg), totalCbm: r4(R.pkg.totalCbm) },
    procs: S.processes.map((p, i) => [p.name, r4(R.procRows[i].sub)]).filter((p) => p[1] > 0),
    req: [...P.fabrics.map((f) => ({ kind: '面料', name: f.fabric.name, unit: '米', per: f.totalM / qty, qty: Math.ceil(f.totalM * 10 - 1e-6) / 10, price: +f.fabric.price || 0, width: +f.fabric.width, gsm: +f.fabric.gsm })),
      ...P.req.map((r) => ({ kind: r.kind, name: r.name, spec: r.spec, unit: r.unit, per: r.per, qty: r.qty, price: +r.price || 0 }))],
    cut: P.fabrics.map((f) => ({ name: Scheme.fabricLabel(f.fabric), width: +f.fabric.width, k: f.k, plyCm: f.plyCm, plies: f.plies, lays: f.lays.length, totalM: f.totalM, rolls: f.rolls ? f.rolls.n : 0, use: f.pk.utilization, len: f.pk.markerLen, usable: f.pk.usable,
      rows: f.rows.map((r) => ({ code: r.code, name: r.name, a: r2(r.cutA), b: r2(r.cutB), perSet: r.perSet, cut: r.cut, grain: r.grain })), put: f.pk.placements.map((p) => [f.rows.findIndex((r) => r.id === p.id), r2(p.x), r2(p.y), r2(p.a), r2(p.b)]) })),
  };
}
const specText = (S) => { const p = S.product, q = p.params[p.type], t = Templates.TYPES[p.type]; const v = ['L', 'W', 'H', 'D'].filter((k) => +q[k] > 0 && !(p.type === 'square' && q.mode === 'flat' && k === 'H')).map((k) => (k === 'D' ? 'Φ' : '') + q[k]); return (t ? t.name : p.type) + ' ' + v.join('×') + 'cm'; };

/* 方案里的用料 → 物料档案。没有的物料自动建档，供应商待采购指定 */
function bomOf(req) {
  const bom = [], added = [];
  for (const r of req) {
    let m = findMat(r.kind, r.name, r.spec);
    if (!m) {
      const name = r.name + (r.kind === '包材' && r.spec ? ' ' + r.spec.split('，')[0].replace('内径 ', '') : '');
      m = { id: newId('M'), kind: r.kind, name, unit: r.unit, price: r.price, stock: 0, value: 0, reserved: 0, hold: 0, safety: 0, supplier: '待指定供应商', locs: {}, since: today(), alias: [r.name], pack: r.kind === '面料' ? 50 : 1, ...(r.width ? { width: r.width, gsm: r.gsm } : {}) };
      DB.mats.push(m); added.push(name);
    }
    const had = bom.find((b) => b.mat === m.id);
    if (had) { had.per = r4(had.per + r.per); had.total = r2(had.total + r.qty); } else bom.push({ mat: m.id, per: r4(r.per), total: r2(r.qty) });
  }
  return { bom, added };
}

/* ============ 方案库 ============ */
const design = (id) => byId('designs', id);
const verOf = (d, v) => d.versions.find((x) => x.ver === (v || d.ver));
const seeDesign = (d) => role() !== 'sales' || !d.owner || d.owner === ME || (d.custId && (cust(d.custId) || {}).owner === ME);
const slim = (S) => { const s = clone(S); delete s.ui; delete s.hints; return s; };
const sameS = (a, b) => JSON.stringify({ ...slim(a), updated: 0, id: 0 }) === JSON.stringify({ ...slim(b), updated: 0, id: 0 });
/* 保存：S.id 已在库里就存成新版本，没有就新建。锁定的生产版本不会被覆盖，只会往后加版本 */
function designSave(S, info = {}) {
  if (!guard('design')) return;
  const res = snapshot(S);
  let d = info.id ? design(info.id) : DB.designs.find((x) => x.sid === S.id);
  if (d && !seeDesign(d)) return deny('design', d.no + ' 是其他业务员的方案');
  const keep = { ver: 1, at: today(), by: ME, note: clean(info.note), S: slim(S), res: res.error ? null : res, err: res.error || '' };
  if (d) {
    if (sameS(verOf(d).S, S)) { say(d.no + ' 没有改动'); return d; }
    keep.ver = Math.max(...d.versions.map((v) => v.ver)) + 1; d.versions.push(keep); d.ver = keep.ver; d.name = S.name || d.name;
  } else {
    d = { id: newId('d'), no: no('HJ'), sid: S.id, name: S.name || '未命名方案', owner: ME, custId: info.custId || '', from: info.from || '', date: today(), ver: 1, versions: [keep] };
    DB.designs.unshift(d);
  }
  if (info.custId) d.custId = info.custId;
  log('核价方案', `${d.no} ${d.name} 第 ${d.ver} 版` + (res.error ? '（未完成：' + res.error + '）' : '，出厂成本 ' + cny(res.cost.cost)));
  say(`已保存 ${d.no} 第 ${d.ver} 版` + (res.error ? '，还不能报价：' + res.error : '')); return d;
}
function designSaveMany(list) { if (!guard('design')) return; let n = 0; for (const S of list || []) if (designSave(S)) n++; say('已存入方案库 ' + n + ' 个'); return n; }
/* 复制返单：带出完整方案另存为新方案。prices=true 时按仓储现价刷新单价，其余参数不动 */
function designCopy(id, ver, prices) {
  if (!guard('design')) return; const d = design(id), v = d && verOf(d, ver); if (!v || !seeDesign(d)) return say('找不到这个方案');
  const S = clone(v.S); S.id = 's' + newId(''); S.name = d.name + (prices ? '（现价重核）' : ' 副本'); if (prices) refreshPrices(S);
  return designSave(S, { custId: d.custId, from: d.no + ' 第 ' + v.ver + ' 版' });
}
function refreshPrices(S) {
  const hit = [];
  const set = (x, m, k = 'price') => { if (m && Math.abs((+x[k] || 0) - m.price) > 0.0001) { hit.push([m.name, +x[k] || 0, r4(m.price)]); x[k] = r4(m.price); } };
  S.fabrics.forEach((f) => set(f, findMat('面料', f.name))); S.accessories.forEach((a) => a.on && set(a, findMat('辅料', a.name, a.spec)));
  set(S.packaging.unit, findMat('包材', S.packaging.unit.kind)); const c = S.packaging.carton; set(c, findMat('包材', '外箱', `${c.L}×${c.W}×${c.H}`)); return hit;
}
function designLock(id, ver, on) {
  if (!guard('design.lock')) return; const d = design(id), v = verOf(d, ver);
  if (!on && DB.orders.some((o) => o.designId === id && o.designVer === v.ver && !['contract', 'void'].includes(o.stage))) return deny('design.lock', d.no + ' 第 ' + v.ver + ' 版已用于生效订单，不能解锁');
  v.locked = on ? today() : ''; log('核价方案', `${d.no} 第 ${v.ver} 版${on ? '锁定为生产版本' : '解锁'}`); say(on ? '已锁定，之后的修改会存成新版本' : '已解锁'); return true;
}
/* 两个版本逐项比较：参数差异 + 结果差异 */
function designDiff(a, b) {
  const rows = [], put = (n, x, y, f = (v) => v) => { if (String(x ?? '') !== String(y ?? '')) rows.push([n, f(x ?? '—'), f(y ?? '—')]); }, A = a.S, B = b.S, money = (v) => (typeof v === 'number' ? cny(v) : v);
  put('产品', specText(A), specText(B)); const pa = A.product.params[A.product.type], pb = B.product.params[B.product.type];
  if (A.product.type === B.product.type) for (const k of new Set([...Object.keys(pa), ...Object.keys(pb)])) if (typeof pa[k] !== 'object') put('参数 ' + k, pa[k], pb[k]); else if (JSON.stringify(pa[k]) !== JSON.stringify(pb[k])) rows.push(['参数 ' + k, '原轮廓', '已修改']);
  const lines = (S) => ({ 面料: S.fabrics.map((f) => [f.name, `${cny(+f.price)}/米，门幅 ${f.width}`]), 裁片: S.pieces.map((p) => [p.name, `${p.l}×${p.w} × ${p.qty}`]), 辅料: S.accessories.filter((x) => x.on).map((x) => [x.name, `${cny(+x.price)} × ${x.usage}${x.unit}`]), 工序: S.processes.filter((x) => x.on).map((x) => [x.name, `${x.rate} · ${x.mode}`]) });
  const la = lines(A), lb = lines(B);
  for (const k of Object.keys(la)) { const x = Object.fromEntries(la[k]), y = Object.fromEntries(lb[k]); for (const n of new Set([...Object.keys(x), ...Object.keys(y)])) put(k + ' ' + n, x[n], y[n]); }
  for (const [k, n] of [['orderQty', '数量'], ['wasteRate', '损耗 %'], ['profitValue', '利润'], ['freight', '运费'], ['vatRate', '专票税率 %'], ['plainRate', '普票税率 %'], ['taxMode', '加税方式'], ['usdRate', '汇率']]) put(n, A.pricing[k], B.pricing[k]);
  if (a.res && b.res) for (const [k, n] of [['fabricCost', '面料成本'], ['accCost', '辅料成本'], ['procCost', '工费'], ['packCost', '包装'], ['cost', '出厂成本'], ['untaxed', '未税价'], ['plain', '普票价'], ['vat', '含税含运价']]) put('结果 ' + n, r2(a.res.cost[k]), r2(b.res.cost[k]), money);
  return rows;
}

/* ============ 报价 ============ */
/* 由方案生成报价。结果在这里（服务器模式就是在服务器上）重新计算一遍，不接受页面传来的金额 */
function quoteFrom(S, f) {
  if (!guard('quote')) return; const c = cust(f.custId), st = store(f.storeId);
  if (!c || (role() === 'sales' && c.owner !== ME)) return say('请选择自己名下的客户'); if (!st || !storeOk(st.id)) return say('请选择接单店铺');
  const kind = TAX_KIND[f.kind] ? f.kind : defaultKind(f.storeId), res = snapshot(S); if (res.error) return say(res.error);
  if (!Number.isFinite(res.cost.untaxed)) return say('利润率设置过高，算不出价格');
  const d = designSave(S, { custId: c.id, note: '报价时保存' }); if (!d) return;
  return addQuote({ c, st, kind, rate: rateOf(S, kind, f.storeId), res, name: S.name && S.name !== '新方案' ? S.name : res.spec, price: r2(priceOf(res.cost, kind)), source: 'design', designId: d.id, designVer: d.ver });
}
const quoteQuick = (f) => { try { return quoteFrom(quickScheme(f), f); } catch (e) { return say('尺寸无法计算：' + e.message); } };
function addQuote({ c, st, kind, rate, res, name, price, source, ...more }) {
  const q = { id: newId('q'), no: no('QT'), date: today(), owner: c.owner, custId: c.id, storeId: st.id, name, qty: res.qty, kind, tax: rate, price, unitCost: r2(res.cost.cost), freight: kind === 'vat' ? res.freight || 0 : 0, res, source, status: '已报价', valid: plus(today(), 30), ...more };
  DB.quotes.unshift(q); log('报价', `新建报价 ${q.no}：${name} × ${q.qty}，${TAX_KIND[kind]} ${cny(price)}`); say('已保存报价 ' + q.no + '，' + TAX_KIND[kind] + ' ' + cny(price)); return q;
}
/* 改报价单价：不改核价结果，只改对外价，毛利随之变化 */
function quotePrice(id, price, why) {
  if (!guard('quote')) return; const q = byId('quotes', id); price = r2(+price); if (q.status !== '已报价') return say('已转订单的报价不能改'); if (!(price > 0) || !clean(why)) return say('请填写单价和原因');
  log('报价', `${q.no} 单价 ${cny(q.price)} → ${cny(price)}：${clean(why)}`); q.priceLog = (q.priceLog || []).concat({ date: today(), by: ME, from: q.price, to: price, why: clean(why) }); q.price = price; say('已改价'); return true;
}
/* 标准产品（按用料配方）报价 */
function prodCost(p) { const m = sum(p.bom, (b) => b.per * mat(b.mat).price), pr = sum(p.procs, (x) => x[1]), w = m * DB.cfg.pricing.wasteRate / 100; return { m, pr, waste: w, cost: m + w + pr }; }
function prodQuote(id, v) {
  if (!guard('quote')) return; const p = byId('prods', id), qty = Math.round(+v.q || 0), c = prodCost(p), cu = cust(v.c), st = store(v.s); if (!(qty > 0)) return say('请填写数量'); if (!cu || !st) return say('请选择客户和店铺');
  const kind = defaultKind(st.id), cfg = DB.cfg.pricing, un = c.cost * (1 + Math.max(0, +v.p || 0) / 100), rate = kind === 'vat' ? cfg.vatRate : cfg.plainRate, waste = 1 + cfg.wasteRate / 100;
  const res = { engine: 0, name: p.name, spec: p.name, type: 'prod', qty, sets: qty, freight: 0, cost: { cost: c.cost, untaxed: un, profit: un - c.cost, fabricCost: c.m, accCost: 0, packCost: 0, procCost: c.pr, waste: c.waste, vat: un * (1 + rate / 100), plain: un * (1 + rate / 100) }, procs: p.procs.map((x) => [...x]), cut: [], pkg: { perCtn: p.perCtn, cartons: Math.ceil(qty / p.perCtn) },
    bom: p.bom.map((b) => { const m = mat(b.mat), t = b.per * qty * (m.kind === '包材' ? 1 : waste); return { mat: b.mat, per: b.per, total: /米|公斤/.test(m.unit) ? Math.ceil(t * 10 - 1e-9) / 10 : Math.ceil(t - 1e-9) }; }) };
  return addQuote({ c: cu, st, kind, rate, res, name: p.name, price: r2(un * (1 + rate / 100)), source: 'prod', prodId: id });
}
/* 现货或贸易采购的成品：不生产，直接从库存或供应商来。trade=true 时库存不足也能接单，自动采购 */
function goodsQuote(id, v) {
  if (!guard('quote')) return; const m = mat(id), cu = cust(v.c), st = store(v.s), qty = Math.round(+v.q || 0), price = r2(+v.p); if (!cu || !st) return say('请选择客户和店铺'); if (!(qty > 0) || !(price > 0)) return say('请填写数量和单价');
  if (!v.trade && qty > sellable(m, cu.owner)) return say('可售只有 ' + fmt(sellable(m, cu.owner), 0) + ' ' + m.unit);
  const kind = defaultKind(st.id), rate = DB.cfg.pricing[kind === 'vat' ? 'vatRate' : 'plainRate'], per = m.perCtn || 10, un = price / (1 + rate / 100);
  const res = { engine: 0, name: m.name, spec: m.name, type: 'goods', qty, sets: qty, freight: 0, cost: { cost: m.price, untaxed: un, profit: un - m.price, fabricCost: m.price, accCost: 0, packCost: 0, procCost: 0, waste: 0, vat: price, plain: price }, procs: [], cut: [], pkg: { perCtn: per, cartons: Math.ceil(qty / per) }, bom: [{ mat: id, per: 1, total: qty }] };
  return addQuote({ c: cu, st, kind, rate, res, name: m.name, price, source: v.trade ? 'trade' : 'goods' });
}
