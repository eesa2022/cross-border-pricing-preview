/* 核价方案引擎：方案的默认值、旧数据兼容、模板同步、完整计算。
 * 没有任何界面代码，独立核价页、统一 ERP、服务器和测试共用这一份，
 * 快速核价与专业核价因此只有一套公式。改公式只改这里，并跑 tests/ 下的回归。 */
(function (g) {
  'use strict';
  const { pos, r2, uid, clone } = g.U;
  const T = g.Templates, PK = g.Packer, PR = g.Pricing, PG = g.Packing, CP = g.CutPlan, MK = g.Market;
  const Outline = g.Outline, Sections = g.Sections;
  /* 计算规则版本。公式口径变化时加一；订单会记录当时的版本，历史结果不重算。 */
  const VERSION = 3;

  function fabricLabel(f) {
    return f.color ? f.name + ' · ' + f.color : f.name;
  }

  /* ---------------- 默认方案 ---------------- */
  function fabricFrom(lib, id) {
    return { id: id || uid('f'), name: lib.name, estimate: !!lib.estimate, color: lib.color || '', width: lib.width, price: lib.price, gsm: lib.gsm, selvedge: 2, shrinkL: 0, shrinkW: 0, endLoss: 0 };
  }
  function defaultPackaging() {
    return {
      include: true,
      unit: { kind: 'OPP 自封袋', L: 38, W: 28, H: 10, g: 150, price: 0.35 },
      carton: { innerInput:true, L: 59, W: 39, H: 41, wall: 0.5, kg: 0.9, price: 6.5, maxKg: 25, mode: 'auto', perCtn: 8 },
    };
  }
  function defaultSeam(type){return type==='round'?0.5:1;}
  function switchType(product,type){
    if(type===product.type)return;
    product.seamByType[product.type]=product.seam;
    product.type=type;
    product.seam=product.seamByType[type]??defaultSeam(type);
  }
  /* fabric：主面料；不传时用预设面料库第一项 */
  function defaults(fabric = T.FABRIC_LIB[0]) {
    const st = {
      v: 2, id: uid('s'), name: '户外家具防水罩 180×120×74', updated: Date.now(),
      product: { type: 'rect', params: {}, seam: 1, ruleVersion:2, seamByType:{}, rotate: true },
      fabrics: [fabricFrom(fabric, 'main')],
      pieces: [],
      nest: 1,
      accessories: [
        { id: uid('a'), on: true, name: '包边条', spec: '2.5cm 涤纶斜纹', price: 0.25, unit: '米', usage: 6, weight: 4, auto: 'binding' },
        { id: uid('a'), on: false, name: '拉链', spec: '5# 尼龙码装', price: 0.8, unit: '米', usage: 0.5, weight: 12, auto: 'zipper' },
        { id: uid('a'), on: false, name: '织带', spec: '2.5cm PP', price: 0.4, unit: '米', usage: 1.3, weight: 10, auto: 'webbing' },
        { id: uid('a'), on: false, name: '抽绳 + 绳扣', spec: '5mm 涤纶', price: 0.3, unit: '米', usage: 2, weight: 6, auto: 'drawstring' },
        { id: uid('a'), on: true, name: '插扣 / 扣子', spec: '25mm 塑料', price: 0.3, unit: '套', usage: 2, weight: 8 },
        { id: uid('a'), on: false, name: '魔术贴', spec: '2.5cm 公母', price: 0.5, unit: '米', usage: 0.2, weight: 15 },
      ],
      processes: [
        { id: uid('p'), on: true, cat: '裁剪', name: '下料 / 裁剪费', mode: 'piece', rate: 0.3, qty: 0, note: '按每件裁片数，电剪、激光、冲床' },
        { id: uid('p'), on: true, cat: '车缝', name: '车缝人工', mode: 'seam', rate: 0.45, qty: 0, note: '按缝线 + 折边总长，平车、同步车、包边车' },
        { id: uid('p'), on: true, cat: '特种工艺', name: '锁边 / 打枣 / 加固', mode: 'spot', rate: 0.15, qty: 6, note: '提手、四角加固' },
        { id: uid('p'), on: false, cat: '特种工艺', name: '印花 / 刺绣 / Logo', mode: 'unit', rate: 1.5, qty: 0, note: '丝印、热转印、烫标' },
        { id: uid('p'), on: true, cat: '后道', name: '剪线 / 质检 / 整烫', mode: 'unit', rate: 0.8, qty: 0, note: '' },
        { id: uid('p'), on: true, cat: '后道', name: '折叠包装 / 贴标', mode: 'unit', rate: 0.6, qty: 0, note: '贴 FNSKU / 条码' },
        { id: uid('p'), on: false, cat: '前期', name: '开版 / 模具', mode: 'amort', rate: 600, qty: 0, note: '刀模、制版，按订单量分摊' },
      ],
      pricing: {
        orderQty: 500, usageBasis: 'plan', wasteRate: 3, wasteScope: 'material', profitMode: 'markup', profitValue: 35, freight: 1.5,
        taxMode: 'multiply', freightInVat: true, plainRate: 1, vatRate: 10, usdRate: 7.1,
      },
      market: {
        url: '', platform: 'amazon_us', price: 39.99, competitors: '32.99, 36.99, 45.99', topReviews: '',
        targetMargin: 20, adsRate: 12, basis: 'plain',
        fulfilOverride: '', diff: {}, params: {},
      },
      packaging: defaultPackaging(),
      cut: { qty: '', spare: 2, bedM: 12, maxPly: 40, plyLoss: 4, rollM: 100, showPrice: false },
      meta: { customer: '', quoteNo: '', validDays: 30, leadTime: '确认订单后 25 天', payment: '30% 定金，70% 出货前付清', notes: '', showUsd: true },
      ui: { hideOff: false, packTab: 'main', view: 'price', step: 1 },
    };
    Object.keys(T.DEFAULT_PARAMS).forEach((k) => (st.product.params[k] = clone(T.DEFAULT_PARAMS[k])));
    autoAcc(st);
    syncTemplate(st, true);
    return st;
  }
  /* 没设置过「随尺寸」的辅料默认打开；用户关过的保持关闭 */
  function autoAcc(st) { st.accessories.forEach((a) => { if (a.auto && a.autoOn == null) a.autoOn = true; }); return st; }

  /* 旧数据补齐字段 */
  function normalize(s, fabric) {
    const d = defaults(fabric);
    const st = Object.assign({}, d, s);
    ['product', 'pricing', 'market', 'meta', 'ui', 'cut'].forEach((k) => (st[k] = Object.assign({}, d[k], s[k] || {})));
    st.product.params = Object.assign({}, d.product.params, (s.product && s.product.params) || {});
    Object.keys(T.DEFAULT_PARAMS).forEach((k) => (st.product.params[k] = Object.assign({}, T.DEFAULT_PARAMS[k], st.product.params[k] || {})));
    st.market.diff = Object.assign({}, (s.market && s.market.diff) || {});
    st.market.params = Object.assign({}, (s.market && s.market.params) || {});
    if (!Array.isArray(st.fabrics) || !st.fabrics.length) st.fabrics = d.fabrics;
    const pk = s.packaging || {};
    st.packaging = { include: pk.include != null ? pk.include : true, unit: Object.assign({}, d.packaging.unit, pk.unit || {}), carton: Object.assign({}, d.packaging.carton, pk.carton || {}) };
    const box=st.packaging.carton;
    if(st.product.params.irregular.mode==='custom'){
      try{Outline.measure(st.product.params.irregular);}
      catch{st.product.params.irregular.curves=[];try{Outline.parse(st.product.params.irregular.coords);}catch{st.product.params.irregular.mode='tee';}}
    }
    if(pk.carton && !pk.carton.innerInput) {
      for(const k of ['L','W','H']) if(pk.carton[k]!=null) box[k]=Math.max(0,r2(pos(box[k])-2*pos(box.wall)));
      box.innerInput=true;
    }
    // 旧方案保留保存时的缝份、折边和裁片，报价不变；需要时由用户点「升级」
    if(!s.product?.ruleVersion) st.product.ruleVersion=1;
    // 旧方案没有单耗依据：沿用原来的同床件数口径
    if(s.pricing?.usageBasis==null) st.pricing.usageBasis='nest';
    if (!s.packaging && s.v) {
      // 旧方案：包装尺寸原来填在跨境模块里；包材费原来记在工序“包装材料”里，为免重复默认不计入
      const m = s.market || {};
      ['L', 'W', 'H'].forEach((k) => { if (m['pack' + k] != null) st.packaging.unit[k] = m['pack' + k]; });
      if (m.packG != null) st.packaging.unit.g = m.packG;
      if ((s.processes || []).some((x) => x.on && /包装材料|包材/.test(x.name + x.cat))) st.packaging.include = false;
    }
    return st;
  }

  /* 旧方案升级到新规则：折边 2→4，缝份 1.5→默认值，裁片按新规则（折边侧不再加缝份）重新生成 */
  function upgradeRules(st) {
    if(st.product.ruleVersion===1)Object.values(st.product.params).forEach(p=>{if(+p.hem===2)p.hem=4;});
    if(st.product.ruleVersion===1&&+st.product.seam===1.5) st.product.seam=defaultSeam(st.product.type);
    st.pieces.forEach(pc=>{ if(pc.tpl && !pc.locked) pc.seam=st.product.seam; });
    st.product.ruleVersion=2;
    syncTemplate(st,false);
  }

  /* ---------------- 模板同步 ---------------- */
  function syncTemplate(st, typeChanged) {
    const type = st.product.type;
    const gen = T.generate(type, st.product.params[type]);
    if (gen.needLining && !st.fabrics.some((f) => f.id === 'lining')) {
      st.fabrics.push(Object.assign(fabricFrom(T.FABRIC_LIB.find(f => f.name === '210D 涤纶里布'), 'lining'), { name: '里布 · 210D 涤纶' }));
    }
    const fabricOf = (role) => (role === 'lining' && st.fabrics.some((f) => f.id === 'lining') ? 'lining' : st.fabrics.some((f) => f.id === 'main') ? 'main' : st.fabrics[0].id);
    const keep = st.pieces.filter((p) => !p.tpl || (p.locked && !typeChanged && p.tplType === type));
    const next = [];
    gen.pieces.forEach((g) => {
      const tplKey = type + ':' + g.key;
      const locked = keep.find((p) => p.tpl === tplKey);
      if (locked) { next.push(locked); return; }
      const old = st.pieces.find((p) => p.tpl === tplKey);
      next.push({
        id: old ? old.id : uid('pc'), tpl: tplKey, tplType: type, locked: false,
        name: g.name, fabric: old && st.fabrics.some((f) => f.id === old.fabric) ? old.fabric : fabricOf(g.fabric),
        hemmed:!!g.hemmed, flat:!!g.flat, netArea: g.netArea, l: r2(g.l), w: r2(g.w), seam: g.flat?0:st.product.seam, spliceSeam:g.flat?st.product.seam:undefined, qty: g.qty, rotate: st.product.rotate, shape: g.shape,
      });
    });
    st.pieces = next.concat(keep.filter((p) => !p.tpl));
    st.hints = gen.hints;
    if (typeChanged) {
      const want = T.DEFAULT_ACC[type] || [];
      st.accessories.forEach((a) => { if (a.auto) a.on = want.includes(a.auto); });
    }
  }

  /* ---------------- 计算 ---------------- */
  /* 纯计算：给定方案 st 返回全部结果（批量核价也用它） */
  function calc(st, withMarket = true) {
    const gen = T.generate(st.product.type, st.product.params[st.product.type]);
    st.hints = gen.hints;
    // Resolve geometry again on load, including plans stored before outlines were drawn.
    for(const pc of st.pieces){
      const tpl=gen.pieces.find(g=>pc.tpl===st.product.type+':'+g.key);
      const match=!!tpl && +pc.l===r2(tpl.l) && +pc.w===r2(tpl.w);
      Object.defineProperties(pc,{
        matchesTemplate:{value:match,configurable:true},
        pattern:{value:match?tpl:null,configurable:true}
      });
      if(tpl){
        pc.netArea=match?tpl.netArea:undefined;
        pc.weightArea=match?tpl.weightArea:undefined;
        if(!pc.locked)pc.name=tpl.name;
      }
    }
    // 核价只使用交付数量，独立下料批次不覆盖报价。
    const usePlan = st.pricing.usageBasis === 'plan';
    const planQty = Math.max(1, Math.floor(pos(st.pricing.orderQty, 1)));
    const plan = usePlan ? CP.plan(st, Object.assign({}, st.cut, { qty: planQty })) : null;
    const fabrics = st.fabrics.map((f) => {
      const pcs = st.pieces.filter((p) => p.fabric === f.id);
      const pf = plan?.fabrics.find(x=>x.fabric.id===f.id&&x.cutSets);
      const pack = pf ? pf.pk : PK.packFabric(f, pcs, st.nest);
      const hints = pf ? [] : PK.widthHints(f, pcs, st.nest, pack);
      const weightG = (pack.netArea / 10000) * pos(f.gsm);
      const perUnitM = pf ? pf.totalM/planQty : pack.perUnitM;
      const basis = pf ? { k:pf.k, plyCm:pf.plyCm, qty:planQty, cutSets:pf.cutSets, totalM:pf.totalM } : null;
      return { id: f.id, name: fabricLabel(f), price: pos(f.price), pack, hints, perUnitM, basis, cost: perUnitM * pos(f.price), weightG, pieces: pcs.length };
    });
    const fabricCost = fabrics.reduce((s, f) => s + f.cost, 0);
    const accRows = PR.accessoryRows(st.accessories, st.hints);
    const accCost = accRows.reduce((s, a) => s + a.sub, 0);
    const accWeight = accRows.reduce((s, a) => s + a.weight * a.usage, 0);
    const panels = fabrics.reduce((s, f) => s + f.pack.panelsPerSet, 0);
    const seamM = stitchLength(st);
    const procRows = PR.processRows(st.processes, { panels, seamM, orderQty: st.pricing.orderQty });
    const procCost = procRows.reduce((s, p) => s + p.sub, 0);
    const productG = fabrics.reduce((s, f) => s + f.weightG, 0) + accWeight;
    const pkg = PG.analyze(st.packaging, productG, st.pricing.orderQty);
    const packCost = st.packaging.include ? pkg.perUnitCost : 0;
    const cost = PR.price(fabricCost, accCost, procCost, packCost, st.pricing);
    const qty = pkg.qty;
    // 对外按确认单价计分，内部成本仍用原精度。
    const total = unit => Math.round(r2(unit) * 100) * qty / 100;
    const order = {
      qty, cost: cost.cost * qty, untaxed: total(cost.untaxed), plain: total(cost.plain), vat: total(cost.vat),
      profit: total(cost.untaxed) - cost.cost * qty, fabricM: fabrics.reduce((s, f) => s + f.perUnitM, 0) * qty,
    };
    const r = { fabrics, accRows, procRows, cost, productG, panels, seamM, pkg, order };
    if(!st.pieces.length||st.pieces.some(x=>!pos(x.l)||!pos(x.w)||!pos(x.qty)||!st.fabrics.some(f=>f.id===x.fabric))||fabrics.some(f=>f.pieces&&!f.pack.placements.length)||plan?.fabrics.some(f=>f.failed))
      r.block='排料未完成，请核对裁片和门幅';
    else if(pkg.invalid)r.block='装箱不可行，请在第 4 步核对尺寸和毛重上限';
    else if(oldFlat(st))r.block='旧盖布未按四周折边备料，请先升级或核对裁片';
    if (withMarket) {
      const u = st.packaging.unit;
      r.market = MK.analyze(st.market, cost, { productG, pack: { L: u.L, W: u.W, H: u.H, g: u.g } });
      r.suggest = MK.suggestions(st, r, r.market);
    }
    return r;
  }
  /* 每件车缝长度（米）：拼缝按两片相接的边长合计 ÷ 2，折边整条计；超门幅拼接另加拼缝 */
  function oldFlat(st){
    const t=st.product.type,p=st.product.params[t];
    return ((t==='square'&&p.mode==='flat')||(t==='irregular'&&+p.H===0))&&
      st.pieces.some(x=>x.tpl===t+':top'&&!x.flat&&!x.locked);
  }
  function stitchLength(st) {
    let joint = 0, hem = 0;
    for (const pc of st.pieces) {
      const q = Math.max(0, Math.round(pos(pc.qty)));
      const l = pos(pc.l), w = pos(pc.w);
      if (!q || !l || !w) continue;
      const pts = pc.pattern && pc.pattern.outline;
      const per = pts ? pts.reduce((s, a, i) => { const b = pts[(i + 1) % pts.length]; return s + Math.hypot(b[0] - a[0], b[1] - a[1]); }, 0)
        : pc.shape === 'circle' ? Math.PI * l : 2 * (l + w);
      const fold=pos(st.product.params[st.product.type].hem);
      if(pc.flat){
        hem+=q*(pc.pattern?.finishedPerimeter??Math.max(0,per-8*fold));
      }else{
        const overlap=pc.tpl==='round:band'&&pc.matchesTemplate?3:0;
        const hemEdge=pc.hemmed?Math.max(0,l-overlap):0;
        joint+=q*Math.max(0,per-hemEdge-2*overlap-(pc.hemmed?2*fold:0));
        hem+=q*hemEdge;
      }
      const f = st.fabrics.find((x) => x.id === pc.fabric);
      if (f) {
        const ex = PK.expandPiece(pc, f, pos(f.width) - pos(f.selvedge));
        if (ex.split) joint += q * 2 * (ex.panels - 1) * ex.orients[0].netAlong;
      }
    }
    return (joint / 2 + hem) / 100;
  }
  const BFIELDS = { chair:[['W','宽'],['L','深'],['H','后高'],['F','前高']], irregular:[['L','总宽'],['W','深'],['H','高'],['depth','梁深'],['stem','竖宽'],['left','左伸']], round: [['D', '直径'], ['H', '高']], square: [['L', '边长'], ['H', '高']], cushion: [['L', '长'], ['W', '宽'], ['H', '厚']] };
  const bFields = (t) => BFIELDS[t] || [['L', '长'], ['W', '宽'], ['H', '高']];
  const dimText = (it) => bFields(it.type).map(([k]) => k==='F'&&!pos(it.F)?'估'+T.front(it):pos(it[k])).join('×') + 'cm';

  /* 用当前方案做模板，只换款式、尺寸和数量 */
  function variantOf(it, base) {
    const st = clone(base);
    st.cut.qty='';
    st.id = uid('s');
    st.name = `${it.name} ${dimText(it)}`;
    st.updated = Date.now();
    const type = it.type==='custom'?'irregular':T.TYPES[it.type] ? it.type : 'rect';
    const p = Object.assign({}, st.product.params[type]);
    if (type === 'round') { p.D = pos(it.D); p.H = pos(it.H); }
    else if (type === 'square') { p.L = pos(it.L); if (pos(it.H) > 0) { p.H = pos(it.H); p.mode = '3d'; } else p.mode = 'flat'; }
    else { p.L = pos(it.L); p.W = pos(it.W); p.H = pos(it.H); }
    if(type==='profile') p.sections=Sections.valid(it.sections)?clone(it.sections):[[0,100,100],[100,100,100]];
    if(type==='chair') p.F=pos(it.F);
    if(it.type==='custom')Object.assign(p,{mode:'custom',coords:[[0,0],[p.L,0],[p.L,p.W],[0,p.W]].join(';'),curves:[]});
    else if(type==='irregular') Object.assign(p,{mode:'tee',depth:pos(it.depth),stem:pos(it.stem),left:pos(it.left)});
    st.product.params[type] = p;
    const changed = type !== st.product.type;
    switchType(st.product,type);
    st.pieces = []; // 当前方案的自定义裁片不带入
    syncTemplate(st, changed);
    if (it.qty > 0) st.pricing.orderQty = it.qty;
    return st;
  }
  /* 把货单的款式和尺寸写进已有方案：保留面料、附加裁片、辅料、工序和报价设置。
     只处理填了的字段；尺寸有变化时模板裁片全部重新生成，返回被重置的手改裁片名称 */
  function adapt(st, it) {
    const type = T.TYPES[it.type] ? it.type : st.product.type;
    const p = Object.assign({}, st.product.params[type]);
    const before = JSON.stringify(p);
    const filled = (k) => it[k] != null && String(it[k]).trim() !== '' && Number.isFinite(+it[k]);
    // T 型和自定义轮廓的平面形状由轮廓决定，只能带入高度
    for (const k of type === 'irregular' ? ['H'] : ['L', 'W', 'H', 'D', 'F']) if (k in p && filled(k)) p[k] = +it[k];
    if (type === 'square' && filled('H')) {
      p.mode = +it.H > 0 ? '3d' : 'flat';
      if (!(+it.H > 0)) p.H = st.product.params.square.H;
    }
    const changed = type !== st.product.type;
    if (!changed && JSON.stringify(p) === before) return { changed: false, reset: [] };
    const reset = st.pieces.filter((x) => x.tpl && x.locked).map((x) => x.name);
    st.pieces.forEach((x) => { if (x.tpl) x.locked = false; });
    st.product.params[type] = p;
    switchType(st.product, type);
    syncTemplate(st, changed);
    return { changed: true, reset };
  }
  function missing(it) {
    const need = it.type === 'round' ? ['D', 'H'] : it.type === 'square' ? ['L'] : it.type === 'storage' ? ['L', 'H'] : ['L', 'W', 'H'];
    if(it.type==='irregular') {
      need.push('depth','stem');
      if(+it.depth>=+it.W || +it.stem>=+it.L || pos(it.left)+pos(it.stem)>+it.L) return ['L','W'];
    }
    return need.filter((k) => !(pos(it[k]) > 0));
  }

  /* 下料表和领料单：qty 留空时按报价数量 */
  function cutPlan(st, r, qty) {
    const n = qty || (pos(st.cut.qty) >= 1 ? Math.round(pos(st.cut.qty)) : r.pkg.qty);
    const P = CP.plan(st, Object.assign({}, st.cut, { qty: n }));
    P.pkg = PG.analyze(st.packaging, r.productG, n);
    P.req = CP.requisition(st, r.accRows, P.pkg, P);
    return P;
  }

  g.Scheme = { VERSION, fabricFrom, fabricLabel, defaultPackaging, defaultSeam, switchType, defaults, autoAcc, normalize, upgradeRules,
    syncTemplate, calc, oldFlat, stitchLength, cutPlan, variantOf, adapt, missing, bFields, dimText };
})(typeof window === 'undefined' ? globalThis : window);
