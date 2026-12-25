/* 主程序：状态、渲染、事件、存储、导出 */
(function () {
  'use strict';
  const { num, pos, r2, fmt, cny, usd, pct, cm, uid, esc, $, $$, debounce, clone, getPath, setPath, store } = window.U;
  const T = window.Templates, PK = window.Packer, PR = window.Pricing, MK = window.Market;
  const PG = window.Packing, SC = window.Schematic, VI = window.Vision, CP = window.CutPlan;

  const KEY_CUR = 'cbp2.current', KEY_LIB = 'cbp2.schemes';
  const fabricLibrary = store.get('cbp2.fabricLibrary', clone(T.FABRIC_LIB));
  const defaultFabric = T.FABRIC_LIB[0];
  if (!store.get('cbp2.oxfordAdded', false)) {
    const old = fabricLibrary.find(f => f.name === '420D 涂银牛津布');
    if (old && !fabricLibrary.some(f => f.name === defaultFabric.name)) old.name = defaultFabric.name;
    const presets = T.FABRIC_LIB.slice(0, 8);
    const missing = presets.filter(f => !fabricLibrary.some(row => row.name === f.name));
    fabricLibrary.unshift(...clone(missing));
    if (store.set('cbp2.fabricLibrary', fabricLibrary)) store.set('cbp2.oxfordAdded', true);
  }
  if (!store.get('cbp2.gsmFix1', false)) {
    const OLD = { '600D 牛津布 PU 涂层': 360, '900D 重型牛津布': 480, '1680D 牛津布 PU 涂层': 600 };
    fabricLibrary.forEach((f) => {
      const preset = T.FABRIC_LIB.find((x) => x.name === f.name);
      if (preset && OLD[f.name] === f.gsm) f.gsm = preset.gsm;
    });
    if (store.set('cbp2.fabricLibrary', fabricLibrary)) store.set('cbp2.gsmFix1', true);
  }
  const customAcc = store.get('cbp2.customAcc', []);
  const COLORS = ['#0f766e', '#7c3aed', '#c2410c', '#0369a1', '#be185d', '#4d7c0f', '#a16207', '#475569'];
  const PIECE_FILL = ['#ccfbf1', '#ede9fe', '#ffedd5', '#e0f2fe', '#fce7f3', '#ecfccb', '#fef9c3', '#e2e8f0', '#d1fae5', '#fae8ff'];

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
  function defaults() {
    const st = {
      v: 2, id: uid('s'), name: '户外家具防水罩 180×120×74', updated: Date.now(),
      product: { type: 'rect', params: {}, seam: 1, ruleVersion:2, seamByType:{}, rotate: true },
      fabrics: [fabricFrom(fabricLibrary.find(f => f.name === defaultFabric.name) || defaultFabric, 'main')],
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
  function normalize(s) {
    const d = defaults();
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

  let S = normalize(store.get(KEY_CUR, null) || defaults());
  let R = null; // 计算结果
  let savedSnapshot = JSON.stringify(S);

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
    const order = {
      qty, cost: cost.cost * qty, untaxed: cost.untaxed * qty, plain: cost.plain * qty, vat: cost.vat * qty,
      profit: cost.profit * qty, fabricM: fabrics.reduce((s, f) => s + f.perUnitM, 0) * qty,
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
  function compute() { R = calc(S); }

  /* ---------------- 输出渲染 ---------------- */
  function out(key, html) {
    $$(`[data-o="${key}"]`).forEach((el) => (el.innerHTML = html));
  }

  function renderOutputs() {
    const c = R.cost, P = S.pricing;
    out('pieceCount', `· 共 ${S.pieces.length} 种，每件下料 ${R.panels} 片`);
    out('pieceTotal', `${S.pieces.length} 种 · 每件 ${R.panels} 片`);
    out('qtyTxt', String(R.pkg.qty));
    out('panels', String(R.panels));
    out('seamM', fmt(R.seamM, 2));
    renderLegacy();
    out('accTotal', '合计 ' + cny(c.accCost));
    out('procTotal', '合计 ' + cny(c.procCost));

    // 裁片下料尺寸
    S.pieces.forEach((p) => {
      const f = S.fabrics.find((x) => x.id === p.fabric);
      const s = pos(p.seam);
      let txt = `${r2(pos(p.l) + 2 * s)} × ${r2(PK.cutWidth(p))}`;
      if (f) {
        const ex = PK.expandPiece(p, f, pos(f.width) - pos(f.selvedge));
        if (ex.split) txt += ` <span class="badge warn" title="超出可用门幅，自动拼接">拆 ${ex.panels} 片</span>`;
      }
      out('cut-' + p.id, txt);
    });
    S.accessories.forEach((a, i) => {
      const r = R.accRows[i];
      out('accSub-' + a.id, a.on ? cny(r.sub) : '<span class="muted">—</span>');
      if (a.auto) {
        const el = $(`[data-k="accessories.${i}.usage"]`);
        const autoOn = !!a.autoOn;
        if (el && autoOn) { el.value = r.usage; el.disabled = true; } else if (el) el.disabled = false;
        out('accAuto-' + a.id, autoOn ? r.autoNote : '');
      }
    });
    S.processes.forEach((p, i) => out('procSub-' + p.id, p.on ? cny(R.procRows[i].sub) : '<span class="muted">—</span>'));

    renderFabricOutputs();
    renderPack();
    renderSchematic();
    renderPackaging();

    // 核价看板
    out('cost', cny(c.cost));
    out('cost2', cny(c.cost));
    out('costUsd', '≈ ' + usd(c.usd.cost));
    out('weight', `${Math.round(R.productG)} g`);
    out('accCost', cny(c.accCost));
    out('procCost', cny(c.procCost));
    out('packCost', S.packaging.include ? cny(c.packCost) : '<span class="muted">未计入</span>');
    out('packNote', R.pkg.perCtn > 0 ? `包材 + 外箱 ÷ ${R.pkg.perCtn} 件` : '');
    out('base', cny(c.base));
    out('waste', '+' + cny(c.waste));
    out('profit', Number.isFinite(c.profit) ? '+' + cny(c.profit) : '<span class="neg">毛利率需小于 95%</span>');
    out('profitUnit', P.profitMode === 'fixed' ? '元' : '%');
    out('marginNote', Number.isFinite(c.profit) ? `售价毛利 ${pct(c.marginOnPrice)} · 成本加成 ${pct(c.markupOnCost)}` : '');
    out('untaxed', `${cny(c.untaxed)} <small>${usd(c.usd.untaxed)}</small>`);
    out('plainLabel', `${P.plainRate}% 普票价`);
    out('vatLabel', `${P.vatRate}% 含税 + 运费价`);
    out('plainLabelShort', `${P.plainRate}% 普票`);
    out('vatLabelShort', `${P.vatRate}% 含税运`);
    out('plain', cny(c.plain));
    out('vat', cny(c.vat));
    out('untaxedUnit', cny(c.untaxed));
    out('untaxedUsd', usd(c.usd.untaxed) + ' USD');
    out('plainUsd', usd(c.usd.plain) + ' USD');
    out('vatUsd', usd(c.usd.vat) + ' USD');
    out('plainF', `${c.formula.plain} · 税点 ${cny(c.plainTax)}`);
    out('vatF', `${c.formula.vat} · 运费 ${cny(pos(P.freight))}`);
    $$('[data-seg="pricing.profitMode"] button').forEach((b) => b.classList.toggle('on', b.dataset.v === P.profitMode));

    $('#fabricLines').innerHTML = R.fabrics.filter((f) => f.pieces).map((f) =>
      `<div><dt>面料 · ${esc(f.name)} <em class="muted">${fmt(f.perUnitM, 2)} 米 × ${cny(f.price)}</em></dt><dd>${cny(f.cost)}</dd></div>`).join('') ||
      '<div><dt>面料</dt><dd>¥0.00</dd></div>';

    const parts = [['面料', c.fabricCost, '#0f766e'], ['辅料', c.accCost, '#7c3aed'], ['工序', c.procCost, '#c2410c'], ['包装', c.packCost, '#0369a1'], ['损耗', c.waste, '#94a3b8']].filter((p) => p[1] > 0 || p[0] !== '包装');
    const tot = c.cost || 1;
    $('#shareBar').innerHTML = `<div class="bar">${parts.map((p) => `<i style="width:${(p[1] / tot) * 100}%;background:${p[2]}"></i>`).join('')}</div>` +
      `<ul>${parts.map((p) => `<li><b style="background:${p[2]}"></b>${p[0]} ${pct(p[1] / tot, 0)}</li>`).join('')}</ul>`;

    renderOrder();
    renderSteps();
    renderMarket();
    $('#quoteBlock').hidden=!R.block;
    $('#quoteBlock').textContent=R.block||'';
    if(R.block){
      for(const k of ['cost','cost2','costUsd','profit','untaxed','plain','vat','untaxedUnit','untaxedUsd','plainUsd','vatUsd','plainF','vatF','sum5'])out(k,'待核对');
      $('#orderBox').textContent=$('#orderMini').textContent=R.block;
    }
    if (S.ui.view === 'cut') refreshCut();
    document.title = (S.name ? S.name + ' · ' : '') + '布艺算料核价';
  }

  function productionSpec(){
    const type=S.product.type,p=S.product.params[type];
    if(type==='irregular')return outlineSpec();
    const caption=SC.caption(type,p,T.TYPES[type].name);
    if(type!=='profile')return caption;
    return caption+' · 截面位置/宽/高 (cm) '+Sections.stations(p).map(row=>row.map(r2).join('/')).join('，');
  }
  function outlineSpec() {
    const p = S.product.params.irregular;
    return SC.caption('irregular',p) + ' · 顶点(cm) ' + window.Outline.measure(p).handles.map(pt=>pt.map(r2).join(',')).join(' / ')+
      (p.mode==='custom'?(p.curves||[]).map((c,i)=>c?` · 边${i+1} ${c.kind==='arc'?'圆弧':'贝塞尔'} 弧高${r2(c.h)}cm${c.shift?' 偏移'+r2(c.shift)+'cm':''}`:'').join(''):'');
  }
  function highlightPoint(){
    const index=$('#curveEdge').value;
    $$('#pointList button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.index===index));
    $$('#schemSvg [data-point]').forEach(g=>g.classList.toggle('selectedPoint',g.dataset.point===index));
  }
  function renderSchematic() {
    const type = S.product.type, p = S.product.params[type];
    if (type === 'irregular' && $('#shapeNote')) {
      const m = window.Outline.measure(p);
      $('#shapeNote').textContent = p.mode === 'tee' ? `实际横梁进深 ${+m.depth.toFixed(2)} cm，竖身宽 ${+m.stem.toFixed(2)} cm，左伸 ${+m.left.toFixed(2)} cm，右伸 ${+(m.width-m.left-m.stem).toFixed(2)} cm（超出范围自动限位）` : '当前轮廓 · ' + m.edges.length + ' 条边';
    }
    const flat=$('#schemSvg'),tee=type==='irregular'&&p.mode==='tee';
    $('#teeTurns').hidden=!tee;
    if(!tee)flat.angle=0;
    flat.innerHTML = tee?Outline.draw(p,undefined,flat.angle):SC.render(type,p);
    if($('#pointList'))highlightPoint();
    window.CoverView(type,p,next=>{
      if(drawing && type==='irregular' && p.mode==='custom')return drawing.apply3D(next);
      Object.assign(p,next);
      syncTemplate(S,false);renderParams();renderPieces();recompute(true);
    });
    drawing?.refresh();
    out('schemCap', esc(SC.caption(type, p, T.TYPES[type].name)));
  }

  function renderPackaging() {
    const g = R.pkg, pk = S.packaging;
    out('packTotal', pk.include ? '单件 ' + cny(g.perUnitCost) : '<span class="muted">未计入核价</span>');
    $('#perCtnBox').hidden = pk.carton.mode !== 'manual';
    $$('[data-seg="packaging.carton.mode"] button').forEach((b) => b.classList.toggle('on', b.dataset.v === pk.carton.mode));
    const arr = g.auto.n ? `${g.auto.nx}×${g.auto.ny}×${g.auto.nz} 码放` : '放不下';
    $('#pkStats').innerHTML = [
      ['物流外径',g.outer.join(' × ')+' cm',g.measured?'按实测外径':'按内径 + 两侧壁厚估算'],
      ['每箱件数', g.perCtn ? `${g.perCtn} 件` : '—', g.manual ? `自定义（按尺寸最多 ${g.auto.n} 件）` : g.weightLimited ? `受毛重上限 ${fmt(g.maxKg, 1)} kg 限制（按尺寸可装 ${g.auto.n} 件）` : `按尺寸自动算 · ${arr}`],
      ['单箱毛重', g.perCtn ? `${fmt(g.grossKg, 2)} kg` : '—', `单件含包装 ${Math.round(g.unitG)} g + 空箱 ${fmt(g.ctnKg, 2)} kg`],
      ['单箱体积', `${fmt(g.cbm, 3)} m³`, g.perCtn ? `装满率 ${pct(g.fillRate, 0)}` : ''],
      ['总箱数', g.cartons ? `${g.cartons} 箱` : '—', g.cartons ? `${g.qty} 件${g.lastCtn !== g.perCtn ? `，尾箱 ${g.lastCtn} 件` : ''}` : ''],
      ['总毛重 / 总体积', g.cartons ? `${fmt(g.totalKg, 1)} kg` : '—', g.cartons ? `${fmt(g.totalCbm, 2)} m³` : ''],
      ['单件包装费', cny(g.perUnitCost), `包材 ${cny(pos(pk.unit.price))} + 外箱按总箱数分摊 ${g.perCtn ? cny(g.cartonShare) : '—'}`],
    ].map((x) => `<div><span>${x[0]}</span><b>${x[1]}</b><em>${x[2]}</em></div>`).join('');
    const warns = g.warnings.map((w) => `<div class="alert warn">${esc(w)}</div>`);
    const notes = [];
    if (g.suggest && g.perCtn > 0) {
      const o = g.suggest.inner.map((v) => Math.ceil(v));
      const [a, b, c] = g.outer;
      const curArea = 2 * (a * b + b * c + a * c);
      const worth = !(curArea > 0) || g.perCtn > g.auto.n || curArea > g.suggest.area * 1.05;
      if (worth) notes.push(`<div class="alert tip"><b>外箱建议</b>装 ${g.perCtn} 件最省纸板的码放是 ${g.suggest.nx}×${g.suggest.ny}×${g.suggest.nz}，建议内径约 <b>${o.join(' × ')} cm</b>` +
        `（含 1cm 松量${g.suggest.spare ? `，空 ${g.suggest.spare} 格` : ''}）。 <button class="btn ghost sm" data-act="pk-apply">用这个尺寸</button></div>`);
    }
    if (g.containers.length) notes.push(`<div class="alert tip"><b>整柜参考</b>${g.containers.map((c) => `${c.k} 约 ${c.ctns} 箱 / ${c.pcs} 件`).join('；')}（按经验可装体积粗估，实际以装柜为准）。</div>`);
    $('#pkNotes').innerHTML = warns.join('') + tipsBox('pkg', notes, '条装箱建议');
    const u = pk.unit;
    out('mkPack', `${esc(u.kind || '单品包装')} ${pos(u.L)}×${pos(u.W)}×${pos(u.H)}cm，包材 ${pos(u.g)}g`);
  }

  function renderOrder() {
    const o = R.order, c = R.cost, P = S.pricing, g = R.pkg;
    out('qtyInfo', g.cartons ? `约 ${g.cartons} 箱 · ${fmt(g.totalCbm, 2)} m³ · ${fmt(g.totalKg, 0)} kg` : '');
    $('#orderBox').innerHTML = `
      <div class="order-h">订单合计 <span class="muted">${o.qty} 件</span></div>
      <dl>
        <div><dt>出厂总成本</dt><dd>${cny(o.cost)}</dd></div>
        <div><dt>未税利润价合计</dt><dd>${cny(o.untaxed)}</dd></div>
        <div><dt>利润合计</dt><dd class="${o.profit < 0 ? 'neg' : 'pos'}">${Number.isFinite(o.profit) ? cny(o.profit) : '—'}</dd></div>
        <div class="hl"><dt>${P.plainRate}% 普票总额</dt><dd>${cny(o.plain)} <small>${usd(o.plain / c.fx)}</small></dd></div>
        <div class="hl"><dt>${P.vatRate}% 含税 + 运费总额</dt><dd>${cny(o.vat)} <small>${usd(o.vat / c.fx)}</small></dd></div>
        <div><dt>面料用量合计</dt><dd>${fmt(o.fabricM, 1)} 米</dd></div>
      </dl>`;
  }

  /* ---------------- 步骤条、看板摘要 ---------------- */
  function renderSteps() {
    const type = S.product.type, p = S.product.params[type], c = R.cost, g = R.pkg;
    const used = R.fabrics.filter((f) => f.pieces);
    const m = used.reduce((s, f) => s + f.perUnitM, 0);
    out('sum1', esc(SC.caption(type, p, T.TYPES[type].name)));
    out('sum2', used.length ? `${fmt(m, 2)} 米/件 · 备料占布 ${pct(used.reduce((a,f)=>a+f.pack.cutArea,0)/(used.reduce((a,f)=>a+f.pack.width*f.pack.perUnitM*100,0)||1), 0)}` : '还没有裁片');
    out('sum3', `辅料 ${cny(c.accCost)} · 工序 ${cny(c.procCost)}`);
    out('sum4', g.perCtn ? `${g.perCtn} 件/箱 · ${g.cartons} 箱` : '未装箱');
    out('sum5', `普票 ${cny(c.plain)}`);
    const P = S.pricing, o = R.order;
    $('#orderMini').innerHTML = `<div class="order-h">订单合计 <span class="muted">${o.qty} 件</span></div><dl>
      <div><dt>出厂总成本</dt><dd>${cny(o.cost)}</dd></div>
      <div><dt>未税利润价合计</dt><dd>${cny(o.untaxed)}</dd></div>
      <div class="hl"><dt>${P.plainRate}% 普票总额</dt><dd>${cny(o.plain)}</dd></div>
      <div class="hl"><dt>${P.vatRate}% 含税 + 运费总额</dt><dd>${cny(o.vat)}</dd></div></dl>`;
    // 提醒只给条数和入口，不在看板上铺开
    const items = [];
    const w2 = used.reduce((s, f) => s + f.pack.warnings.length, 0);
    const t2 = used.reduce((s, f) => s + f.hints.length, 0);
    if (w2) items.push(`<button class="alert warn" data-step="2">第 2 步有 <b>${w2}</b> 条排料提醒 →</button>`);
    if (g.warnings.length) items.push(`<button class="alert warn" data-step="4">第 4 步有 <b>${g.warnings.length}</b> 条装箱提醒 →</button>`);
    if (t2) items.push(`<button class="alert tip" data-step="2">有 <b>${t2}</b> 条省料建议，可能降低面料成本 →</button>`);
    $('#asideTips').innerHTML = items.join('');
    $$('#steps button').forEach((b) => b.classList.toggle('warn', (+b.dataset.step === 2 && w2 > 0) || (+b.dataset.step === 4 && g.warnings.length > 0)));
  }

  function setView(v) {
    S.ui.view = v;
    $$('.views button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
    $$('.view').forEach((el) => (el.hidden = el.dataset.view !== v));
    $('#mbar').hidden = v !== 'price';
    if (v === 'work') workshop.render();
    if (v === 'cut') renderCut();
    if (v === 'price') renderPack();
    window.scrollTo({ top: 0 });
  }
  function setStep(n) {
    S.ui.step = n;
    $$('#steps button').forEach((b) => {
      b.classList.toggle('on', +b.dataset.step === n);
      b.classList.toggle('done', +b.dataset.step < n);
    });
    $$('section.step').forEach((el) => (el.hidden = +el.dataset.step !== n));
    if (n === 2) renderPack();
    const cur = $(`#steps button[data-step="${n}"]`);
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  /* ---------------- 下料表 ---------------- */
  let CUT = null;
  const cutQty = () => (pos(S.cut.qty) >= 1 ? Math.round(pos(S.cut.qty)) : R.pkg.qty);
  function cutCompute() {
    const qty = cutQty();
    const P = CP.plan(S, Object.assign({}, S.cut, { qty }));
    const pkg = PG.analyze(S.packaging, R.productG, qty);
    P.pkg = pkg;
    P.req = CP.requisition(S, R.accRows, pkg, P);
    CUT = P;
    return P;
  }
  const m2 = (v) => fmt(v, 2);
  function rollText(f) {
    const r = f.rolls;
    if (!r) return S.cut.rollM > 0 ? '' : '未设卷长，按米采购';
    if (r.n === 1) return `1 卷，拉 ${f.plies} 层，用 ${m2(r.lastUse)} 米，余 ${m2(r.lastLeft)} 米`;
    const full = r.lastPlies === r.perRoll ? r.n : r.n - 1;
    return `第 1~${full} 卷各拉 ${r.perRoll} 层（每卷用 ${m2(r.fullUse)} 米，余 ${m2(r.fullLeft)} 米）` +
      (full < r.n ? `；第 ${r.n} 卷拉 ${r.lastPlies} 层（用 ${m2(r.lastUse)} 米，余 ${m2(r.lastLeft)} 米）` : '');
  }
  /* 层数相同的连续床次合并成一行：第 1~12 床 各 40 层 */
  function layGroups(f) {
    const out = [];
    f.lays.forEach((l, j) => {
      const g = out[out.length - 1];
      if (g && g.plies === l.plies) { g.n++; g.to = j + 1; } else out.push({ plies: l.plies, sets: l.sets, m: l.m, n: 1, from: j + 1, to: j + 1 });
    });
    out.forEach((g) => (g.label = g.n > 1 ? `第 ${g.from}~${g.to} 床` : `第 ${g.from} 床`));
    return out;
  }
  function cutFabricHtml(f, i, opts) {
    const F = f.fabric, sp = S.cut.showPrice && !opts.hidePrice;
    if (f.failed) return `<div class="cutf"><h3>${esc(fabricLabel(F))}</h3>${f.warnings.map((w) => `<div class="alert warn">${esc(w)}</div>`).join('')}</div>`;
    const svg = opts.print ? packSvg(f.pk, { width: 640, fabric: F, codes: CUT.codes, bare: true })
      : packSvg(f.pk, { host: opts.host, fabric: F, codes: CUT.codes });
    return `<div class="cutf" style="--c:${COLORS[i % COLORS.length]}">
      <div class="cutf-h"><h3>${esc(fabricLabel(F))}</h3><span class="muted">门幅 ${pos(F.width)}cm · 一床排 ${f.k} 套 · 每层 ${m2(f.plyCm / 100)} 米${sp ? ` · ${cny(f.price)}/米` : ''}</span></div>
      <div class="stats cut-stats">
        <div><span>面料用量</span><b>${fmt(f.totalM, 1)} 米</b><em>平均 ${fmt(f.perUnitM, 3)} 米/件</em></div>
        <div><span>采购</span><b>${f.rolls ? `${f.rolls.n} 卷` : `${Math.ceil(f.totalM)} 米`}</b><em>${f.rolls ? `${f.rolls.buyM} 米，剩约 ${fmt(f.rolls.leftM, 1)} 米` : '未按卷算'}</em></div>
        <div><span>拉布</span><b>${f.lays.length} 床 · ${f.plies} 层</b><em>实裁 ${f.cutSets} 套${f.extra > 0 ? `，多出 ${f.extra} 套` : ''}</em></div>
        <div><span>裁片</span><b>${f.piecesTotal} 片</b><em>备料占布 ${pct(f.pk.utilization)} · 净片 ${pct(f.pk.netRatio)}</em></div>
        ${sp ? `<div><span>面料金额</span><b>${cny(f.amount)}</b><em>按用量 ${fmt(f.totalM, 1)} 米</em></div>` : ''}
      </div>
      <div class="table-wrap"><table class="grid ct"><thead><tr><th>编号</th><th>裁片</th><th class="r">备料经向 × 纬向 cm</th><th>纹路</th><th class="r">每套</th><th class="r">每床每层</th><th class="r">需要</th><th class="r">实裁</th></tr></thead><tbody>
      ${f.rows.map((r) => `<tr><td><b class="code">${r.code}</b></td><td>${esc(r.name)}${r.split ? ` <span class="badge warn">拆 ${r.split} 片拼接</span>` : ''}${r.shape === 'circle' ? ' <span class="badge">圆片</span>' : ''}</td>
        <td class="r mono">${r.sizes.map(z=>r2(z.a)+' × '+r2(z.b)+(r.sizes.length>1?' · '+z.count+'片/层':'')).join('<br>')}</td><td>${r.grain}</td><td class="r mono">${r.perSet}</td><td class="r mono">${r.perMarker}</td><td class="r mono">${r.need}</td><td class="r mono"><b>${r.cut}</b></td></tr>`).join('')}
      </tbody><tfoot><tr><td colspan="6">合计</td><td class="r mono">${f.rows.reduce((s, r) => s + r.need, 0)}</td><td class="r mono"><b>${f.piecesTotal}</b></td></tr></tfoot></table></div>
      <h4>唛架图 <span class="muted small">一层 ${f.k} 套，唛架长 ${m2(f.pk.markerLen / 100)} 米 + 头尾余量 ${pos(S.cut.plyLoss)}cm</span></h4>
      ${patternGuide(f.pk)}<div class="svg-wrap">${svg}</div>
      <h4>分床计划</h4>
      <div class="table-wrap"><table class="grid ct lays"><thead><tr><th>床次</th><th class="r">每床层数</th><th class="r">出套数</th><th class="r">用布</th></tr></thead><tbody>
      ${layGroups(f).map((g) => `<tr><td>${g.label}</td><td class="r mono">${g.plies} 层${g.n > 1 ? ' × ' + g.n : ''}</td><td class="r mono">${g.sets * g.n} 套</td><td class="r mono">${fmt(g.m * g.n, 1)} 米</td></tr>`).join('')}
      </tbody><tfoot><tr><td>合计</td><td class="r mono">${f.plies} 层</td><td class="r mono">${f.cutSets} 套</td><td class="r mono">${fmt(f.totalM, 1)} 米</td></tr></tfoot></table></div>
      <p class="small roll">${rollText(f)}${f.rolls ? '。一层布不跨卷接，卷尾不够一层的布留作补片。' : ''}</p>
      ${f.warnings.map((w) => `<div class="alert warn">${esc(w)}</div>`).join('')}
    </div>`;
  }
  function reqHtml(sp = S.cut.showPrice, rows = CUT.req) {
    return `<div class="table-wrap"><table class="grid ct"><thead><tr><th>类别</th><th>名称</th><th>规格</th><th class="r">单件用量</th><th class="r">领料数量</th>${sp ? '<th class="r">单价</th><th class="r">金额</th>' : ''}<th>备注</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${r.kind}</td><td>${esc(r.name)}</td><td>${esc(r.spec || '')}</td><td class="r mono">${r.kind === '包材' && r.name === '外箱' ? '—' : fmt(r.per, 3).replace(/\.?0+$/, '')} ${r.kind === '包材' && r.name === '外箱' ? '' : esc(r.unit)}</td>
        <td class="r mono"><b>${r.unit === '米' ? fmt(r.qty, 1) : r.qty}</b> ${esc(r.unit)}</td>${sp ? `<td class="r mono">${cny(r.price)}</td><td class="r mono">${cny(r.amount)}</td>` : ''}<td class="muted small">${esc(r.note || (r.kind === '辅料' ? `按 ${CUT.sets} 套` : ''))}</td></tr>`).join('')}
      </tbody></table></div>`;
  }
  function renderCut() {
    if (S.ui.view !== 'cut') return;
    const P = cutCompute();
    const q = $('#cutQty');
    if (q) q.placeholder = String(R.pkg.qty);
    out('cutTitle', '· ' + esc(S.product.type === 'irregular' ? outlineSpec() : productionName()));
    out('cutQtyNote', `生产 ${P.qty} 件${pos(S.cut.qty) >= 1 ? '' : '（跟随核价的产品总数量，可在上面改）'}，加 ${P.spare}% 备品共 ${P.sets} 套。`);
    const sp = S.cut.showPrice;
    const fabAmt = P.fabrics.reduce((s, f) => s + (f.amount || 0), 0), reqAmt = P.req.reduce((s, r) => s + r.amount, 0);
    const est = R.fabrics.reduce((s, f) => s + f.perUnitM, 0);
    const byPlan = R.fabrics.some((f) => f.basis);
    const act = P.fabrics.reduce((s, f) => s + (f.cutSets ? f.totalM / f.cutSets : 0), 0);
    let h = `<div class="stats cut-sum">
      <div><span>生产数量</span><b>${P.qty} 件</b><em>含备品 ${P.sets} 套</em></div>
      <div><span>裁片总数</span><b>${P.piecesTotal} 片</b><em>${P.fabrics.length} 种面料</em></div>
      <div><span>面料合计</span><b>${fmt(P.totalM, 1)} 米</b><em>${P.rolls ? `采购 ${P.rolls} 卷` : '按米采购'}</em></div>
      <div><span>拉布</span><b>${P.lays} 床</b><em>裁床 ${pos(S.cut.bedM)} 米 · 最多 ${P.maxPly} 层</em></div>
      ${sp ? `<div><span>物料金额</span><b>${cny(fabAmt + reqAmt)}</b><em>面料 ${cny(fabAmt)} + 辅料包材 ${cny(reqAmt)}</em></div>` : ''}
    </div>`;
    if(byPlan)h+='<div class="alert tip">报价按交付 '+R.order.qty+' 件分摊备品与整床余量，订单用布 '+fmt(R.order.fabricM,3)+' 米。'+(P.qty!==R.order.qty?'当前下料批量不同，不改变报价。':'')+'</div>';
    if (!byPlan && est > 0 && Math.abs(act - est) / est > 0.02) {
      h += `<div class="alert ${act > est ? 'warn' : 'tip'}"><b>和核价对比</b>核价按 ${S.nest} 件同床算单耗 ${fmt(est, 3)} 米/件，下料表按裁床实际排是 ${fmt(act, 3)} 米/套（含每层头尾余量，不含备品），` +
        (act > est ? '比核价多，报价可能偏低，建议回核价第 5 步调高损耗。' : '比核价省，核价偏保守。') + '</div>';
    }
    h += P.fabrics.map((f, i) => cutFabricHtml(f, i, { host: $('#cutOut') })).join('');
    h += `<div class="cutf"><div class="cutf-h"><h3>辅料与包材领料</h3><span class="muted">辅料按 ${P.sets} 套（含备品），包材按 ${P.qty} 件</span></div>${reqHtml()}</div>`;
    $('#cutOut').innerHTML = h;
  }
  const refreshCut = debounce(renderCut, 250);

  const productionName=()=> !S.name||S.name==='户外家具防水罩 180×120×74'?T.TYPES[S.product.type].name:S.name;
  function materialPrintHtml(){
    const P=cutCompute(), type=S.product.type, params=S.product.params[type];
    const fabrics=P.fabrics.filter(f=>!f.failed).map(f=>({
      kind:'面料', name:f.fabric.name, spec:[f.fabric.color,'门幅 '+pos(f.fabric.width)+' cm',pos(f.fabric.gsm)+' g/㎡'].filter(Boolean).join(' · '),
      per:f.perUnitM,qty:Math.ceil(f.totalM*10-1e-8)/10,unit:'米',note:'实裁 '+f.cutSets+' 套，含拉布余量'
    }));
    const problems=P.fabrics.flatMap(f=>f.warnings||[]);
    if(!P.pkg.perCtn) problems.push('未确定装箱数量，请核实外箱用量。');
    return `<div class="doc cutdoc"><h1>配 料 单</h1>
      <table class="kv"><tr><th>产品</th><td>${esc(productionName())}</td><th>编号</th><td>${esc(S.meta.quoteNo||S.id)}</td></tr>
      <tr><th>尺寸</th><td colspan="3">${esc(SC.caption(type,params,T.TYPES[type].name))}</td></tr>
      <tr><th>生产</th><td>${P.qty} 件，备品 ${P.spare}% · 共 ${P.sets} 套</td><th>日期</th><td>${new Date().toLocaleDateString('zh-CN')}</td></tr></table>
      <div class="schemp">${SC.render(type,params)}</div>
      <p>每层拉布余量 ${P.plyLoss} cm。面料按分床计划，辅料含备品，包材按交付数量。</p>
      ${problems.map(s=>'<p>'+esc(s)+'</p>').join('')}
      ${reqHtml(false,[...fabrics,...P.req])}
      <p class="sign">领料人 __________　发料人 __________　日期 __________</p></div>`;
  }

  function cutPrintHtml(combined=false) {
    const P = cutCompute();
    const t = T.TYPES[S.product.type];
    return `<div class="doc cutdoc"><h1>下 料 单</h1>
      <table class="kv"><tr><th>款式</th><td>${esc(productionName())}</td><th>日期</th><td>${new Date().toLocaleDateString('zh-CN')}</td></tr>
      <tr><th>尺寸</th><td>${esc(productionSpec())}</td><th>数量</th><td>${P.qty} 件（含 ${P.spare}% 备品共 ${P.sets} 套）</td></tr>
      <tr><th>裁床</th><td>${pos(S.cut.bedM)} 米，每床最多 ${P.maxPly} 层</td><th>合计</th><td>面料 ${fmt(P.totalM, 1)} 米${P.rolls ? ` / ${P.rolls} 卷` : ''}，裁片 ${P.piecesTotal} 片，${P.lays} 床</td></tr></table>
      ${P.fabrics.map((f, i) => cutFabricHtml(f, i, { print: true, hidePrice:combined })).join('')}

      <p class="sign">裁床：＿＿＿＿＿　　仓库发料：＿＿＿＿＿　　质检：＿＿＿＿＿</p></div>`;
  }

  function cutXlsx() {
    const P = cutCompute(), sp = S.cut.showPrice;
    const H = (v) => ({ v, s: 1 }), M = (v) => ({ v: r2(v), s: 2 });
    const rows = [[{ v: '下料表', s: 5 }], ['款式', productionName()], ['尺寸', productionSpec()],
      ['生产数量', `${P.qty} 件，备品 ${P.spare}%，共 ${P.sets} 套`], ['裁床', `${pos(S.cut.bedM)} 米，每床最多 ${P.maxPly} 层，每层余量 ${pos(S.cut.plyLoss)} cm`],
      ['面料合计', `${r2(P.totalM)} 米${P.rolls ? `，${P.rolls} 卷` : ''}`], []];
    P.fabrics.forEach((f) => {
      if (f.failed) return;
      rows.push([H(fabricLabel(f.fabric)), `门幅 ${pos(f.fabric.width)}cm，一床排 ${f.k} 套，每层 ${r2(f.plyCm / 100)} 米`]);
      rows.push([H('编号'), H('裁片'), H('备料经向 cm'), H('备料纬向 cm'), H('纹路'), H('每套'), H('每床每层'), H('需要'), H('实裁')]);
      f.rows.forEach(r=>rows.push([r.code,r.name+(r.split?`（拆 ${r.split} 片）`:''),
        ...['a','b'].map(key=>r.sizes.length===1?r2(r.sizes[0][key]):r.sizes.map(z=>r2(z[key])+'×'+z.count+'片/层').join(' / ')),
        r.grain,r.perSet,r.perMarker,r.need,r.cut]));
      rows.push(['备料占布率',pct(f.pk.utilization),'净片占布率',pct(f.pk.netRatio)]);
      rows.push(['备料说明','按矩形备料，异形及圆片按净轮廓另留缝份修裁。混排尺寸按每层片数列示。']);
      rows.push([H('床次'), H('每床层数'), H('出套数'), H('用布 米')]);
      layGroups(f).forEach((g) => rows.push([`${g.label}${g.n > 1 ? `（${g.n} 床）` : ''}`, g.n > 1 ? `各 ${g.plies}` : g.plies, g.sets * g.n, r2(g.m * g.n)]));
      rows.push(['合计', f.plies, f.cutSets, r2(f.totalM)]);
      rows.push(['采购', rollText(f)]);
      if (sp) rows.push(['面料金额', M(f.amount)]);
      rows.push([]);
    });
    rows.push([H('辅料与包材'), H('名称'), H('规格'), H('单件用量'), H('领料数量'), H('单位')].concat(sp ? [H('单价'), H('金额')] : []));
    P.req.forEach((r) => rows.push([r.kind, r.name, r.spec || '', r.name === '外箱' ? '' : r2(r.per), r.qty, r.unit].concat(sp ? [M(r.price), M(r.amount)] : [])));
    return { name: '下料表', cols: [14, 38, 38, 38, 22, 8, 12, 10, 10], rows };
  }

  function renderFabricOutputs() {
    R.fabrics.forEach((f) => {
      out('fab-use-' + f.id, f.pieces ? `${fmt(f.perUnitM, 2)} 米/件 · ${cny(f.cost)}` : '<span class="muted">未分配裁片</span>');
    });
  }

  /* ---------------- 排料图 ---------------- */
  function renderPack() {
    const used = R.fabrics.filter((f) => f.pieces);
    if (!used.some((f) => f.id === S.ui.packTab)) S.ui.packTab = used[0] ? used[0].id : '';
    $('#packTabs').innerHTML = used.map((f, i) =>
      `<button data-pack="${f.id}" class="${f.id === S.ui.packTab ? 'on' : ''}"><b style="background:${COLORS[i % COLORS.length]}"></b>${esc(f.name)} <span>${fmt(f.perUnitM, 2)}m</span></button>`).join('');
    const F = used.find((f) => f.id === S.ui.packTab);
    if (!F) { $('#packStats').innerHTML = ''; $('#packSvg').innerHTML = '<p class="muted pad">还没有裁片。</p>'; $('#packNotes').innerHTML = ''; return; }
    const p = F.pack;
    const per = F.basis ? `按下料表：${F.basis.qty} 件，一床排 ${F.basis.k} 套，每层 ${fmt(F.basis.plyCm / 100, 2)} 米 · 实裁 ${F.basis.cutSets} 套 · 不含备品及多裁 ${fmt(F.basis.plyCm/F.basis.k/100,3)} 米/套`
      : S.nest > 1 ? `（${S.nest} 件同床，唛架 ${fmt(p.length / 100, 2)} 米）` : '';
    $('#packStats').innerHTML = [
      ['单件用布', `${fmt(F.perUnitM, 3)} 米`, per],
      ['备料占布率', pct(p.utilization), `净片占布 ${pct(p.netRatio)}（含折边）`],
      ['该面料成本', cny(F.cost), `${cny(F.price)}/米`],
      ['每件下料', `${p.panelsPerSet} 片`, `门幅 ${p.width}cm，可用 ${cm(p.usable)}cm`],
      ['面料净重', `${Math.round(F.weightG)} g`, '估重含折边，不含缝份；异形盖布折边按周长估算'],
    ].map((s) => `<div><span>${s[0]}</span><b>${s[1]}</b><em>${s[2]}</em></div>`).join('');
    $('#packSvg').innerHTML = patternGuide(p)+packSvg(p);
    const warns = p.warnings.map((w) => `<div class="alert warn">${esc(w)}</div>`);
    const notes = [];
    if (!F.basis && S.nest === 1 && p.perUnitM < 1.5 && p.utilization < 0.88)
      notes.push('<div class="alert tip"><b>小件提示</b>单件单独排料会多算用布。大货一般多件同床裁：在下面“更多设置”把单耗口径改成 5~10 件同床，或到“下料表”看按裁床排的实际用布。</div>');
    F.hints.forEach((h, i) => {
      if (h.kind === 'width') {
        notes.push(`<div class="alert tip"><b>换门幅</b>改用门幅 ≥ <b>${h.needW}cm</b> 的布（当前 ${p.width}cm），${esc(h.names.join('、'))}每排可放 ${h.perRow} 片：` +
          `单件省 <b>${fmt(h.savedM, 2)} 米</b>（${pct(h.savedPct, 0)}），利用率升到 ${pct(h.newUtil)}。宽幅布单价通常更高，请按报价复核。</div>`);
        return;
      }
      notes.push(`<div class="alert tip"><b>省料提示</b>${esc(h.names.join('、'))}纬向净尺寸 ${cm(h.net)}cm，减少 <b>${h.reduce}cm</b>` +
        (h.seamTo != null ? `（或缝份 ${h.seam}→${h.seamTo}cm）` : '') +
        ` 后每排可放 ${h.perRow} 片：单件省 <b>${fmt(h.savedM, 2)} 米</b>（${pct(h.savedPct, 0)}，约 ${cny(h.savedM * F.price)}），利用率升到 ${pct(h.newUtil)}。` +
        ` <button class="btn ghost sm" data-hint="${F.id}:${i}">按此修改裁片</button></div>`);
    });
    $('#packNotes').innerHTML = warns.join('') + tipsBox('pack', notes, '条省料建议');
  }

  /* 建议默认收起，只显示条数；展开状态在重算时保留 */
  const tipsOpen = new Set();
  function tipsBox(key, list, label) {
    if (!list.length) return '';
    return `<details class="tips" data-tips="${key}" ${tipsOpen.has(key) ? 'open' : ''}><summary><b>${list.length}</b> ${label}</summary>${list.join('')}</details>`;
  }
  document.addEventListener('toggle', (e) => {
    const k = e.target.dataset && e.target.dataset.tips;
    if (k) { if (e.target.open) tipsOpen.add(k); else tipsOpen.delete(k); }
  }, true);

  // Draw in net centimetres, then project into the placed blank. Seam margins
  // belong to each split panel. A folded bottom replaces its final seam.
  function patternInk(pc,r,x,y,w,h,color){
    const s=pos(pc.seam),L=pos(pc.l),W=pos(pc.w);
    const [index,count]=(r.panel||'1/1').split('/').map(Number);
    const along=r.rot?W:L,across=r.rot?L:W;
    if(pc.flat&&count>1){
      const splice=pos(pc.spliceSeam),blank=(across+2*splice*(count-1))/count;
      const margin=index===1?0:splice;
      const start=index===1?0:(index-1)*(blank-2*splice)+splice;
      const height=blank-margin-(index===count?0:splice);
      const ink=patternInk(pc,{...r,panel:''},0,0,along,across,color);
      return `<svg class="netPattern" x="${x}" y="${y+h*margin/blank}" width="${w}" height="${h*height/blank}" viewBox="0 ${start} ${along} ${height}" preserveAspectRatio="none" overflow="hidden">${ink}</svg>`;
    }
    const span=(across-(pc.hemmed&&!r.rot?s:0))/count;
    const A=along+(pc.hemmed&&r.rot?1:2)*s,B=span+2*s;
    if(!(A>0&&B>0&&L>0&&W>0))return '';
    const pattern=pc.pattern;
    const mirror=pattern?.mirror && r.copy%2;
    const map=([a,b])=>{
      let u=a*L/pattern.l,v=b*W/pattern.w;
      if(mirror)u=L-u;
      return (r.rot?[v,L-u]:[u,v]).map(r2).join(',');
    };
    const style='fill="'+color+'" stroke="#0f766e" stroke-width="1.25" vector-effect="non-scaling-stroke"';
    const ink=pc.shape==='circle'
      ? `<ellipse cx="${along/2}" cy="${across/2}" rx="${along/2}" ry="${across/2}" ${style}/>`
      : pattern?.outline
      ? `<polygon points="${pattern.outline.map(map).join(' ')}" ${style}/>`
      : `<rect width="${along}" height="${across}" fill="${color}" stroke="#64748b" stroke-width=".65" stroke-dasharray="3 2" vector-effect="non-scaling-stroke"/>`;
    return `<svg class="netPattern" x="${x+w*s/A}" y="${y+h*s/B}" width="${w*along/A}" height="${h*(span+(index===count&&pc.hemmed&&!r.rot?s:0))/B}" viewBox="0 ${(index-1)*span} ${along} ${span+(index===count&&pc.hemmed&&!r.rot?s:0)}" preserveAspectRatio="none" overflow="hidden">${ink}</svg>`;
  }
  function patternGuide(p){
    const parts=S.pieces.filter(pc=>pc.fabric===p.fabricId && +pc.qty>0 && +pc.l>0 && +pc.w>0 && (pc.pattern?.outline||pc.shape==='circle'));
    if(!parts.length)return '';
    return `<div class="patternGuide"><strong>单件修裁示意</strong> · 净形示意，外框为备料范围。按矩形排料，盖布四周已含折边，拼接处单独加缝份。示意图不可直接放样。
      <div style="display:flex;flex-wrap:wrap;gap:12px;margin:8px 0">${parts.map(pc=>{
        const k=Math.min(136/pos(pc.l),92/pos(pc.w));
        const w=pos(pc.l)*k,h=pos(pc.w)*k;
        const shape={...pc,pattern:pc.pattern,seam:0};
        const area=PK.netPieceArea(pc);
        return `<div style="font-size:12px;text-align:center;width:155px;break-inside:avoid"><svg width="154" height="104" viewBox="0 0 154 104"><rect x="${77-w/2}" y="${52-h/2}" width="${w}" height="${h}" stroke="#94a3b8" stroke-dasharray="3 3" fill="#f1f5f9"/>${patternInk(shape,{},77-w/2,52-h/2,w,h,'#99e4d5')}</svg>
        ${esc(pc.name.split('（')[0])} × ${pc.qty}${pc.pattern?.mirror?' · 左右对称':''}<br>${pc.l} × ${pc.w} cm<br>每片 ${fmt(area/10000,3)} m² · 缝份 ${pos(pc.seam)} cm</div>`;
      }).join('')}</div></div>`;
  }

  function packSvg(p, o = {}) {
    if (!p.placements.length) return '<p class="muted pad">没有可排的裁片。</p>';
    const host = o.host || $('#packSvg');
    const avail = o.width || Math.max(240, (host.clientWidth || 700) - 26);
    const codes = o.codes || null;
    const Lc = Math.max(p.length, p.markerLen), Wc = p.width, top = pos((o.fabric || getFab(S.ui.packTab)).selvedge) / 2;
    const k = Math.max(avail / (Lc + 40), 0.3);
    const padL = 30, padT = 18;
    const W = Math.ceil((Lc + 10) * k + padL), H = Math.ceil(Wc * k + padT + 8);
    const ids = [...new Set(p.placements.map((x) => x.id))];
    const fill = (id) => PIECE_FILL[ids.indexOf(id) % PIECE_FILL.length];
    const X = (v) => padL + v * k, Y = (v) => padT + (v + top) * k;
    let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="inherit">`;
    s += `<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#cbd5e1" stroke-width="2"/></pattern></defs>`;
    s += `<rect x="${padL}" y="${padT}" width="${Lc * k}" height="${Wc * k}" fill="url(#hatch)" stroke="#94a3b8"/>`;
    const step = Lc > 1200 ? 100 : 50;
    for (let x = 0; x <= Lc + 0.01; x += step) {
      s += `<line x1="${X(x)}" y1="${padT - 5}" x2="${X(x)}" y2="${padT}" stroke="#94a3b8"/>`;
      if (x % 100 === 0) s += `<text x="${X(x)}" y="${padT - 7}" font-size="10" fill="#64748b" text-anchor="middle">${x / 100}m</text>`;
    }
    s += `<text x="${padL - 6}" y="${padT + 10}" font-size="10" fill="#64748b" text-anchor="end">0</text>`;
    s += `<text x="${padL - 6}" y="${padT + Wc * k}" font-size="10" fill="#64748b" text-anchor="end">${Wc}</text>`;
    p.placements.forEach((r) => {
      const x = X(r.x), y = Y(r.y), w = r.a * k, h = r.b * k;
      const pc = S.pieces.find((q) => q.id === r.id);
      const shaped=pc?.shape==='circle'||pc?.pattern?.outline;
      s += `<g><title>${esc(r.name)} ${r.panel ? '拼接 ' + r.panel + ' ' : ''}备料 ${cm(r.a)}×${cm(r.b)}cm${r.rot ? '（旋转 90°）' : ''}</title>`;
      s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${shaped?'#f1f5f9':fill(r.id)}" stroke="#334155" stroke-width="0.8"/>`;
      if(pc)s+=patternInk(pc,r,x,y,w,h,fill(r.id));
      if (w > 46 && h > 22) {
        const fs = Math.max(9, Math.min(13, Math.min(w / 9, h / 3.2)));
        const short=shaped?r.name.split('（')[0]:r.name;
        const label = codes ? `${codes[r.id] || ''} ${short}` : short;
        const name = label.length > Math.floor(w / fs) ? label.slice(0, Math.max(2, Math.floor(w / fs) - 1)) + '…' : label;
        s += `<text x="${x + w / 2}" y="${y + h / 2 - (h > 40 ? 3 : -3)}" font-size="${fs}" fill="#0f172a" text-anchor="middle">${esc(name)}${r.panel ? ' ' + r.panel : ''}</text>`;
        if (h > 40) s += `<text x="${x + w / 2}" y="${y + h / 2 + fs}" font-size="${fs - 2}" fill="#475569" text-anchor="middle">${cm(r.a)}×${cm(r.b)}${r.rot ? ' ↻' : ''}</text>`;
      }
      s += `</g>`;
    });
    s += `<line x1="${X(p.markerLen)}" y1="${padT - 2}" x2="${X(p.markerLen)}" y2="${padT + Wc * k + 2}" stroke="#dc2626" stroke-width="1.5" stroke-dasharray="5 3"/>`;
    s += `</svg>`;
    if (o.bare) return s;
    return s + `<div class="legend muted small">绿线为净轮廓，灰底为修裁及缝份预留，斜线为未排区域（含布边）；↻ = 旋转 90°；红线 = 断布位置。鼠标悬停看裁片详情。</div>`;
  }

  /* ---------------- 跨境面板 ---------------- */
  function renderMarket() {
    const A = R.market, M = S.market, c = R.cost;
    if(R.block){$('#marketOut').textContent=R.block;return;}
    const det = MK.detect(M.url);
    out('urlInfo', M.url ? (det.platform ? `识别为 ${MK.PLATFORMS[det.platform].name}${det.id ? ' · ' + esc(det.id) : ''}` : '未识别平台') +
      '。网页数据无法在浏览器里直接抓取，请把竞品售价、评论数填在下面。' : '');
    out('priceLabel', A.full ? '供货价（给平台）' : '计划售价');
    const tierCls = A.tier[0];
    const lines = A.lines.map(([k, v]) => `<tr><td>${k}</td><td class="r ${v < 0 ? 'neg' : ''}">${usd(v)}</td></tr>`).join('');
    const ring = 2 * Math.PI * 34;
    const html = `
      <div class="mk-head">
        <svg viewBox="0 0 80 80" class="ring ${tierCls}"><circle cx="40" cy="40" r="34" class="bg"/><circle cx="40" cy="40" r="34" class="fg" stroke-dasharray="${(A.score / 100) * ring} ${ring}"/><text x="40" y="46" text-anchor="middle">${A.score}</text></svg>
        <div>
          <div class="tier ${tierCls}">${A.tier[1]}</div>
          <div class="muted small">规则评分（不是 AI 判断）：按下面 5 项打分，每项都写明依据。</div>
        </div>
      </div>
      <ul class="factors">${A.factors.map((f) => `<li><span>${f.k}</span><i><b style="width:${(f.v / f.max) * 100}%"></b></i><em>${Math.round(f.v)}/${f.max}</em><small>${esc(f.why)}</small></li>`).join('')}</ul>

      <h4>单件利润测算 · ${esc(A.platformName)}</h4>
      <div class="kpis">
        <div><span>净利润</span><b class="${A.profit < 0 ? 'neg' : 'pos'}">${A.price > 0 ? usd(A.profit) : '—'}</b><em>${A.price > 0 ? '净利率 ' + pct(A.margin) : '先填售价'}</em></div>
        <div><span>保本售价</span><b>${usd(A.breakEven)}</b><em>净利为 0</em></div>
        <div><span>目标价（${pos(M.targetMargin)}% 净利）</span><b>${usd(A.targetPrice)}</b><em>${A.comps.length ? '竞品 ' + usd(A.compMin) + ' ~ ' + usd(A.compMax) : '未填竞品价'}</em></div>
      </div>
      ${A.price > 0 ? `<table class="wf"><tbody>${lines}<tr class="sum"><td>单件净利润</td><td class="r ${A.profit < 0 ? 'neg' : 'pos'}">${usd(A.profit)}</td></tr></tbody></table>` : ''}
      <p class="muted small">采购价 ${cny(A.buyCny)}（${esc(basisName(M.basis))}）÷ 汇率 ${c.fx}；实重 ${fmt(A.actualKg, 2)}kg、体积重 ${fmt(A.volKg, 2)}kg，计费重 ${fmt(A.chargeKg, 2)}kg；
        尾程 ${usd(A.fulfil)}${M.fulfilOverride === '' || M.fulfilOverride == null ? '（按重量粗估）' : '（手填）'}。</p>

      <h4>改良与行动建议</h4>
      <ul class="sugg">${R.suggest.map((s) => `<li><span class="badge">${s[0]}</span>${esc(s[1])}</li>`).join('') || '<li class="muted">暂无。</li>'}</ul>

      <h4>整体结论</h4>
      <div class="summary ${tierCls}">${summaryText()}</div>

      <div class="ai">
        <div><b>想要 AI 深度分析市场趋势？</b><div class="muted small">本页不会自动联网抓取竞品，也不连接 AI。点击后会复制一段提示词，内含上面的全部核算数字，可以粘贴到 Claude、Gemini 等能联网的 AI 里继续分析。</div></div>
        <button class="btn primary sm" data-act="ai-prompt">复制 AI 分析提示词</button>
      </div>`;
    $('#marketOut').innerHTML = html;
  }

  const basisName = (b) => ({ plain: '普票价', vat: '含税含运价', untaxed: '未税利润价', cost: '出厂总成本' }[b] || b);

  function summaryText() {
    const A = R.market, c = R.cost, M = S.market;
    const parts = [];
    parts.push(`出厂总成本 ${cny(c.cost)}（${usd(c.usd.cost)}），${S.pricing.plainRate}% 普票报价 ${cny(c.plain)}（${usd(c.usd.plain)}）。`);
    if (A.price > 0) {
      parts.push(A.profit >= 0
        ? `按 ${usd(A.price)} 在 ${A.platformName} 销售，单件净利 ${usd(A.profit)}，净利率 ${pct(A.margin)}。`
        : `按 ${usd(A.price)} 销售每件亏 ${usd(-A.profit)}，不建议按现价备货。`);
    }
    if (Number.isFinite(A.breakEven)) parts.push(`保本价 ${usd(A.breakEven)}，${pos(M.targetMargin)}% 目标净利需定价 ${usd(A.targetPrice)}。`);
    if (A.comps.length && Number.isFinite(A.targetPrice)) {
      parts.push(A.targetPrice <= A.compMed
        ? `目标价低于竞品中位价 ${usd(A.compMed)}，有价格空间。`
        : `目标价高于竞品中位价 ${usd(A.compMed)}，要么降本，要么靠差异化卖点支撑溢价。`);
    }
    const act = A.tier[0] === 'high' ? '建议小批量（如 200~300 件）试单上架，同时测广告转化。'
      : A.tier[0] === 'mid' ? '建议先落实上面的省料和改良建议，再小单测款。' : '建议暂缓：先解决利润或价格竞争力问题再评估。';
    parts.push('<b>行动：</b>' + act);
    return parts.join('');
  }

  function aiPrompt() {
    const A = R.market, c = R.cost, M = S.market, t = T.TYPES[S.product.type];
    const p = S.product.params[S.product.type];
    const dims = S.product.type === 'irregular' ? outlineSpec() : (t.fields || []).filter((f) => p[f[0]] != null).map((f) => `${f[1]} ${p[f[0]]}cm`).join('，');
    return [
      '你是跨境电商选品与定价顾问。请根据下面的产品和核算数据，联网查看竞品链接和同类热销商品，给出分析。',
      '',
      `【产品】${productionName()}（${t.name}）；尺寸：${dims}`,
      `【面料】${S.fabrics.map((f) => `${fabricLabel(f)}（门幅 ${f.width}cm，${f.gsm}g/㎡，¥${f.price}/米）`).join('；')}`,
      `【辅料】${S.accessories.filter((a) => a.on).map((a) => a.name).join('、') || '无'}`,
      `【成本】出厂总成本 ¥${c.cost.toFixed(2)}，${S.pricing.plainRate}% 普票价 ¥${c.plain.toFixed(2)}（$${c.usd.plain.toFixed(2)}），含税含运价 ¥${c.vat.toFixed(2)}（$${c.usd.vat.toFixed(2)}），汇率 ${c.fx}`,
      `【物流】单件净重约 ${Math.round(R.productG)}g，单品包装 ${S.packaging.unit.L}×${S.packaging.unit.W}×${S.packaging.unit.H}cm，计费重 ${A.chargeKg.toFixed(2)}kg；外箱外径 ${R.pkg.outer.join('×')}cm 装 ${R.pkg.perCtn} 件，毛重 ${R.pkg.grossKg.toFixed(1)}kg`,
      `【订单】产品总数量 ${R.pkg.qty} 件`,
      `【平台】${A.platformName}；计划售价 $${pos(M.price)}；竞品价格 ${M.competitors || '未填'}；头部竞品评论数 ${M.topReviews || '未填'}`,
      `【测算】单件净利 $${Number.isFinite(A.profit) ? A.profit.toFixed(2) : '—'}，保本价 $${Number.isFinite(A.breakEven) ? A.breakEven.toFixed(2) : '—'}，${M.targetMargin}% 净利目标价 $${Number.isFinite(A.targetPrice) ? A.targetPrice.toFixed(2) : '—'}`,
      M.url ? `【竞品链接】${M.url}` : '',
      '',
      '请输出：',
      '1. 爆款潜力评分（0~100）和判断理由；',
      '2. 该平台同类商品的价格带、月销量级和主要卖点，我的定价是否合理；',
      '3. 竞品差评里的主要痛点，以及我可以在面料、辅料、结构、尺寸或套装上做的改良；',
      '4. 我上面的费率和物流假设有没有明显偏差（如佣金、尾程费）；',
      '5. 一段 100 字以内的选品行动建议。',
      '注明哪些结论来自你实际查到的数据，哪些是推测。',
    ].filter((x) => x !== null).join('\n');
  }

  /* ---------------- 结构渲染（表格、卡片） ---------------- */
  const getFab = (id) => S.fabrics.find((f) => f.id === id) || S.fabrics[0];
  const inp = (k, v, type = 'number', extra = '') =>
    `<input data-k="${k}" type="${type}" value="${esc(v)}" ${type === 'number' ? 'step="any" min="0"' : ''} ${extra}>`;

  const family = k=>['profile','chair','custom'].includes(k)?'irregular':k;
  const modes={profile:'分段轮廓',chair:'斜背椅罩',irregular:'T 型',custom:'自定义轮廓'};
  const categories=Object.entries(T.TYPES).filter(([k])=>k===family(k));
  function renderTypes() {
    $('#types').innerHTML = categories.map(([k, t]) =>
      `<button class="type ${family(S.product.type) === k ? 'on' : ''}" data-type="${k}">
        <svg viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">${T.ICON[k]}</svg>
        <b>${t.name}</b><span>${t.hint}</span></button>`).join('');
  }

  let drawing;
  function renderParams() {
    drawing?.destroy();drawing=null;
    const type = S.product.type, t = T.TYPES[type], p = S.product.params[type];
    const show = (cond) => {
      if (!cond) return true;
      const [k, v] = cond.split(':');
      return v ? p[k] === v : !!p[k];
    };
    let h = '';
    if(family(type)==='irregular'){
      h+='<div class="f wide"><span>异形罩结构</span><span class="seg structureTabs">'+Object.entries(modes).map(([key,name])=>
        `<button data-mode-key="${key}" class="${key===(type==='irregular'&&p.mode==='custom'?'custom':type)?'on':''}">${name}</button>`).join('')+'</span></div>';
    }
    (type==='irregular'?[]:t.switches || []).forEach(([k, label, opts]) => {
      h += `<div class="f"><span>${label}</span><span class="seg" data-seg="product.params.${type}.${k}">${opts.map(([v, l]) => `<button data-v="${v}" class="${p[k] === v ? 'on' : ''}">${l}</button>`).join('')}</span></div>`;
    });
    if (t.toggles) h += `<div class="f wide"><span>结构开关</span><div class="toggles">${t.toggles.map(([k, l]) =>
      `<label class="check"><input type="checkbox" data-k="product.params.${type}.${k}" ${p[k] ? 'checked' : ''}> ${l}</label>`).join('')}</div></div>`;
    const tee = type === 'irregular' && p.mode === 'tee';
    const fieldsHtml = fields => '<div class="dims">' + fields.map(([k, label]) =>
      `<label class="f"><span>${label}</span><span class="in">${inp(`product.params.${type}.${k}`, p[k])}<i>cm</i></span></label>`).join('') + '</div>';
    const visible = t.fields.filter(f => show(f[2]));
    if (tee) {
      h += fieldsHtml(visible.slice(-2));
      h += `<div class="f wide">在平面图拖动绿色编号点调整 T 型，边长单位为厘米。
        <button type="button" class="btn sm" id="teeToCurve">复制 T 型到自定义曲线</button>
        <button type="button" class="btn sm" id="undoT" disabled>撤销上一步</button></div>
        <details style="grid-column:1/-1"><summary>详细调整参数</summary>${fieldsHtml(visible.slice(0,-2))}</details>`;
    } else h += fieldsHtml(visible);
    if(type==='profile'){
      h+=`<div class="f wide"><b>由前向后设置截面 · cm</b>
        <p class="note">按中心线左右对称，宽高随截面变化。首点位置为 0，末点为总长。修改后自动更新，按各段分别拼接备料，分段越多，接缝越多。未核实的轮廓只用于估价。</p>
        <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr)) 50px;gap:6px" id="stations">
        <span>位置</span><span>宽度</span><span>高度</span><span></span></div>
        <div><button class="btn sm" id="addSection">＋ 插入截面</button> <button class="btn primary sm" id="applySections">刷新截面</button></div>
        <small id="sectionStatus"></small></div>`;
    }
    if(type==='chair') h+='<p class="note wide">前高填 0 时暂按后高的 65% 估算。按直斜面打样，侧幅按矩形备料后对称修裁。请在正式报价前实测前高和靠背弧度。</p>';
    if (type === 'irregular') {
      if(p.mode==='custom')h+=`<div class="f wide">
        <small id="unitAlert" style="color:#b45309"></small>
        <details><summary>高级编辑 · 坐标与曲线</summary>
        <strong>选择顶点 · 与图中编号对应</strong>
        <div id="pointList"></div>
        <div class="curveGrid">
          <label>横坐标 X（向右为正，cm）<input id="pointX" type="number" step="any"></label>
          <label>纵坐标 Y（向下为正，cm）<input id="pointY" type="number" step="any"></label>
          <label><span id="edgeTitle"></span><input id="pointLength" type="number" step="any"></label>
          <div style="align-self:end"><button class="btn sm" id="deletePoint"></button> <button class="btn sm" id="undoShape" disabled>撤销上一步</button></div>
        </div>
        <small id="curveError" role="alert" style="color:#b42318"></small>
        <p class="note">点编号选点，拖绿色点移动，点直边上的 ＋ 加点。改边长时固定起点，移动下一点。删除后相邻两点用直线连接。</p>
        <details><summary>批量编辑坐标</summary>
        <p class="note">每行一个点，按编号从 1 开始填写 X, Y（cm）。增减行数会重置曲线。</p>
        <textarea id="coords" rows="5">${esc(p.coords.replaceAll(';','\n'))}</textarea>
        <div><button class="btn sm" id="applyCoords">应用坐标</button> <button class="btn sm" id="restoreCoords">恢复有效坐标</button></div></details>
        <div class="curveGrid">
          <label>选择边<select class="sel" id="curveEdge"></select></label>
          <label>形状<select class="sel" id="curveKind"><option value="line">直线</option><option value="arc">圆弧</option><option value="bezier">贝塞尔曲线</option></select></label>
          <label>弧高 ± cm<input type="number" step="any" id="sag"></label>
          <label>半径 cm<input type="number" step="any" min="0" id="radius"></label>
          <label>控制点沿边偏移 cm<input type="number" step="any" id="shift"></label>
        </div>
        <small id="curveLength"></small>
        <p class="note">拖橙色控制点调整曲线，弧高正负切换方向。圆弧最大为半圆，贝塞尔可左右偏移。</p></details></div>`;
      h += '<p class="note wide" id="shapeNote"></p><p class="note wide">顶面按外接矩形备料，沿轮廓修裁。侧围按相邻编号逐边生成，罩高填 0 可做平面盖布，四周各加一道折边。</p>';
    }
    $('#params').innerHTML = h;
    if(type==='profile'){
      const grid=$('#stations');
      const read=()=>Array.from(grid.querySelectorAll('input'),el=>el.value===''?NaN:+el.value).reduce((a,n,i)=>{
        if(i%3===0)a.push([]);a.at(-1).push(n);return a;
      },[]);
      function draw(rows){
        grid.querySelectorAll('input,button').forEach(el=>el.remove());
        rows.forEach((row,i)=>{
          row.forEach((n,j)=>{
            const el=document.createElement('input');el.type='number';el.step='any';el.min='0';el.value=r2(n);
            el.style.minWidth='0';el.readOnly=!j&&(i===0||i===rows.length-1);
            el.oninput=()=>applyRows(false);grid.append(el);
          });
          const del=document.createElement('button');del.className='btn sm';del.textContent='删除';del.disabled=!i||i===rows.length-1;
          del.onclick=()=>{const a=read();a.splice(i,1);draw(a);applyRows(false);};grid.append(del);
        });
      }

      draw(Sections.stations(p));
      $('#addSection').onclick=()=>{
        const a=read();if(a.length>=40)return toast('最多 40 个截面');
        let j=1;for(let i=2;i<a.length;i++)if(a[i][0]-a[i-1][0]>a[j][0]-a[j-1][0])j=i;
        a.splice(j,0,a[j].map((v,k)=>(v+a[j-1][k])/2));draw(a);applyRows(false);
      };
      $('#applySections').onclick=()=>applyRows(true);
      function applyRows(redraw){
        const a=read(),max=j=>Math.max(...a.map(r=>r[j]));
        const L=a.at(-1)[0],W=max(1),H=max(2);
        const rows=a.map(([x,w,h])=>[x/L*100,w/W*100,h/H*100]);
        if(!Sections.valid(rows)||!(L>0&&W>0&&H>0)){
          $('#sectionStatus').textContent='位置须递增，宽高须大于 0，暂保留上次有效图形';return;
        }
        Object.assign(p,{L,W,H,sections:rows});syncTemplate(S,false);
        for(const key of ['L','W','H'])$('[data-k="product.params.profile.'+key+'"]').value=p[key];
        if(redraw)renderParams();
        $('#sectionStatus').textContent='已同步图形与用量';
        renderPieces();recompute(true);
      };
    }
    if (tee) {
      const steps = [];
      const update = values => {
        Object.assign(p, values);
        $('#undoT').disabled = !steps.length;
        syncTemplate(S, false);
        $$('#params [data-k]').forEach(el => { el.value = getPath(S, el.dataset.k); });
        renderPieces();
        recompute(true);
      };
      $('#teeToCurve').onclick=()=>{
        if((p.curves?.some(Boolean)||p.coords!==T.DEFAULT_PARAMS.irregular.coords)&&!confirm('用当前 T 型替换已有自定义轮廓？'))return;
        const pts=Outline.measure(p).points;
        Object.assign(p,{mode:'custom',coords:pts.join(';'),curves:[]});
        syncTemplate(S,false);renderParams();renderPieces();recompute(true);
      };
      $('#undoT').onclick = () => update(steps.pop());
      window.Outline.edit($('#schemSvg'), p, values => {
        steps.push(Object.fromEntries(Object.keys(values).map(key => [key,p[key]])));
        update(values);
      }, toast,values=>{
        const state={...p,...values};
        $$('#params [data-k]').forEach(el=>el.value=state[el.dataset.k.split('.').at(-1)]);
        window.CoverView(state);
      });
      return;
    }
    if(!$('#coords'))return;
    const redo=[],history=[], coords=$('#coords'), picker=$('#curveEdge'), kind=$('#curveKind');
    const sag=$('#sag'), radius=$('#radius'), shift=$('#shift'), error=$('#curveError');
    const format=pts=>pts.map(pt=>pt.join(', ')).join('\n');
    const list=$('#pointList'), remove=$('#deletePoint');
    function selectPoint(i){
      picker.value=i;
      error.textContent='';
      controls(p);
    }
    list.onclick=e=>{if(e.target.dataset.index!=null)selectPoint(+e.target.dataset.index);};
    remove.onclick=()=>{
      const pts=Outline.parse(p.coords),n=pts.length,i=+picker.value;
      if(n<=3)return;
      const curves=pts.map((_,k)=>p.curves?.[k]||null);
      curves[(i+n-1)%n]=null;
      curves.splice(i,1);
      pts.splice(i,1);
      changeOutline({coords:pts.join(';'),curves});
    };
    for(const id of ['pointX','pointY','pointLength']){
      const input=$('#'+id);
      input.onkeydown=e=>{
        if(e.key==='Enter'){e.preventDefault();input.blur();}
        if(e.key==='Escape'){controls(p);input.blur();}
      };
      input.onchange=()=>{
        const i=+picker.value,v=input.valueAsNumber,m=Outline.measure(p);
        try{
          if(!Number.isFinite(v))throw Error('请填写数字');
          if(id==='pointLength'){
            if(v<=0)throw Error('边长必须大于 0');
            const q=clone(p);
            CoverDimensions('irregular',p,{...m,H:p.H},pt=>pt)[i].set(q,v);
            changeOutline({coords:q.coords,curves:q.curves});
          }else{
            m.handles[i][id==='pointX'?0:1]=v;
            const value=m.handles.join(';');
            if(Outline.parse(value).length!==m.handles.length)throw Error('顶点不能重合');
            changeOutline({coords:value});
          }
        }catch(e){error.textContent=e.message;}
        controls(p);
      };
    }
    function controls(state){
      const m=Outline.measure(state),n=m.edges.length;
      const selected=Math.min(+picker.value,n-1);
      if(picker.options.length!==n){
        list.innerHTML=m.handles.map((_,i)=>`<button class="btn sm" data-index="${i}">${i+1}</button>`).join('');
        picker.innerHTML=m.edges.map((_,i)=>`<option value="${i}">边 ${i+1} → ${(i+1)%n+1}</option>`).join('');
        picker.value=selected;
      }
      highlightPoint();
      $('#pointX').value=r2(m.handles[selected][0]);
      $('#pointY').value=r2(m.handles[selected][1]);
      $('#pointLength').value=r2(m.edges[selected]);
      $('#edgeTitle').textContent=`边长 ${selected+1} → ${(selected+1)%n+1}（cm）`;
      remove.disabled=n<=3;
      remove.textContent='删除第 '+(selected+1)+' 点';
      $('#unitAlert').textContent=Math.max(m.width,m.height)>1000?`轮廓约 ${r2(m.width/100)} × ${r2(m.height/100)} 米，请核对坐标单位是否为厘米。`:'';
      const i=+picker.value,curve=state.curves?.[i],seg=m.segments[i];
      kind.value=curve?.kind||'line';
      sag.parentElement.hidden=kind.value==='line';
      radius.parentElement.hidden=kind.value!=='arc';
      shift.parentElement.hidden=kind.value!=='bezier';
      for(const [el,v] of [[sag,curve?.h],[radius,seg.radius],[shift,curve?.shift]]){
        if(el!==document.activeElement)el.value=v==null?'':r2(v);
      }
      $('#curveLength').textContent='边长 '+r2(seg.length)+' cm · 顶面积 '+r2(m.area)+' cm²';
    }
    function live(changes){
      const state={...p,...changes};
      coords.value=format(Outline.parse(state.coords));
      controls(state);
      window.CoverView(state);
    }
    const snapshot=()=>({coords:p.coords,curves:clone(p.curves||[]),H:p.H});
    function changeOutline(changes,undo=false){
      try{
        const next={...p,...changes};
        const m=Outline.measure(next);
        if(!undo){history.push(snapshot());redo.length=0;}
        Object.assign(p,changes);
        if(document.activeElement!==coords || undo)coords.value=format(m.handles);
        error.textContent='';
        $('#undoShape').disabled=!history.length;
        const height=$('[data-k="product.params.irregular.H"]');
        if(height)height.value=p.H;
        controls(p);syncTemplate(S,false);renderPieces();recompute(true);
        return true;
      }catch(e){error.textContent=e.message;toast(e.message);return false;}
    }
    $('#applyCoords').onclick=()=>{
      try{
        const pts=Outline.parse(coords.value);
        const curves=pts.length===Outline.parse(p.coords).length?p.curves:[];
        changeOutline({coords:pts.join(';'),curves});
      }catch(e){error.textContent=e.message+'，暂保留上次有效图形';}
    };
    picker.onchange=()=>controls(p);
    function changeCurve(event){
      const i=+picker.value,curves=clone(p.curves||[]),pts=Outline.parse(p.coords);
      const a=pts[i],b=pts[(i+1)%pts.length],d=Math.hypot(a[0]-b[0],a[1]-b[1]);
      let h=event.target===kind?(curves[i]?.h||-r2(d/8)):+sag.value;
      if(event.target===radius){
        const r=+radius.value;
        if(r<d/2){error.textContent='半径至少为弦长的一半';return;}
        h=(h<0?-1:1)*(d*d/4)/(r+Math.sqrt(r*r-d*d/4));
      }
      curves[i]=kind.value==='line'?null:{kind:kind.value,h,shift:kind.value==='bezier'?+shift.value:0};
      changeOutline({curves});
    }
    kind.onchange=changeCurve;
    for(const el of [sag,radius,shift]){
      el.oninput=e=>{if(el.value!=='')changeCurve(e);};
      el.onblur=()=>controls(p);
    }
    function travel(from,to){
      if(!from.length)return;
      to.push(snapshot());changeOutline(from.pop(),true);
    }
    $('#undoShape').onclick=()=>travel(history,redo);
    drawing=DrawingEditor(p,changeOutline,selectPoint,history,redo,travel);
    $('#restoreCoords').onclick=()=>{live(p);error.textContent='';};
    Outline.edit($('#schemSvg'),p,changeOutline,toast,live,selectPoint);
    controls(p);

  }

  function fabricLabel(f) {
    return f.color ? f.name + ' · ' + f.color : f.name;
  }

  function fabricOptions(sel) {
    return S.fabrics.map((f) => `<option value="${f.id}" ${f.id === sel ? 'selected' : ''}>${esc(fabricLabel(f))}</option>`).join('');
  }

  function renderFabrics() {
    $('#fabrics').innerHTML = S.fabrics.map((f, i) => `
      <div class="fabric" style="--c:${COLORS[i % COLORS.length]}">
        <div class="fabric-h">
          <input data-k="fabrics.${i}.name" type="text" value="${esc(f.name)}" class="fname">
          <span class="use" data-o="fab-use-${f.id}"></span>
          <button class="btn ghost sm" data-save-fabric="${i}" title="把这组面料（名称、颜色、门幅、单价、克重）存进面料库，下次直接选">存入库</button>
          ${S.fabrics.length > 1 ? `<button class="icon" data-del-fabric="${f.id}" title="删除面料组（裁片改到第一组）">×</button>` : ''}
        </div>
        <label class="f"><span>颜色 / 色号</span><input type="text" data-k="fabrics.${i}.color" value="${esc(f.color || '')}" placeholder="例如 藏青 08"></label>
        <div class="fabric-b">
          <label class="f"><span>门幅</span><span class="in">${inp(`fabrics.${i}.width`, f.width)}<i>cm</i></span></label>
          <label class="f"><span>单价${f.estimate ? "（估算）" : ""}</span><span class="in">${inp(`fabrics.${i}.price`, f.price)}<i>元/米</i></span></label>
          <label class="f"><span>克重</span><span class="in">${inp(`fabrics.${i}.gsm`, f.gsm)}<i>g/㎡</i></span></label>
        </div>
        <details class="fmore" data-tips="fab-${f.id}" ${tipsOpen.has('fab-' + f.id) ? 'open' : ''}>
          <summary>更多：布边、缩水、断布损耗</summary>
          <div class="fabric-b">
            <label class="f"><span>布边（两侧合计）</span><span class="in">${inp(`fabrics.${i}.selvedge`, f.selvedge)}<i>cm</i></span></label>
            <label class="f"><span>缩水 经/纬</span><span class="in two">${inp(`fabrics.${i}.shrinkL`, f.shrinkL)}${inp(`fabrics.${i}.shrinkW`, f.shrinkW)}<i>%</i></span></label>
            <label class="f"><span>断布头尾损耗</span><span class="in">${inp(`fabrics.${i}.endLoss`, f.endLoss)}<i>cm/床</i></span></label>
          </div>
        </details>
      </div>`).join('');
    renderFabricChoices();
  }

  function renderFabricChoices() {
    const sel = $('#fabricLib');
    sel.innerHTML = '<option value="">+ 从面料参考库添加…</option>' +
      fabricLibrary.map((f, i) => `<option value="${i}">${esc(fabricLabel(f))}（${pos(f.width)}cm · ${f.estimate ? "估" : ""}¥${pos(f.price)}/米 · ${pos(f.gsm)}g）</option>`).join('');
  }

  function renderPieces() {
    $('#pieces tbody').innerHTML = S.pieces.map((p, i) => `
      <tr class="${p.tpl ? (p.locked ? 'locked' : 'tpl') : 'custom'}">
        <td><div class="nm">${inp(`pieces.${i}.name`, p.name, 'text')}
          <span class="src">${p.tpl ? (p.locked ? `已手改 <button class="link" data-unlock="${p.id}">恢复模板</button>` : '模板') : '自定义'}</span></div></td>
        <td><select data-k="pieces.${i}.fabric" class="sel sm">${fabricOptions(p.fabric)}</select></td>
        <td class="r">${inp(`pieces.${i}.l`, p.l)}</td>
        <td class="r">${inp(`pieces.${i}.w`, p.w)}</td>
        <td class="r">${p.flat?'仅拼接 '+pos(p.spliceSeam):inp(`pieces.${i}.seam`, p.seam)}</td>
        <td class="r">${inp(`pieces.${i}.qty`, p.qty, 'number', 'step="1"')}</td>
        <td class="c"><input type="checkbox" data-k="pieces.${i}.rotate" ${p.rotate ? 'checked' : ''}></td>
        <td class="r out" data-o="cut-${p.id}"></td>
        <td class="ops"><button class="icon" data-dup-piece="${p.id}" title="复制">⧉</button><button class="icon" data-del-piece="${p.id}" title="删除">×</button></td>
      </tr>`).join('') || '<tr><td colspan="9" class="muted pad">没有裁片。</td></tr>';
  }

  function saveFabrics() {
    if (!store.set('cbp2.fabricLibrary', fabricLibrary)) toast('面料库保存失败，请检查浏览器存储');
    renderFabricChoices();
  }
  function renderLibrary() {
    $('#fabricRows').innerHTML = fabricLibrary.map((f,i) => {
      const cells = ['name','color','width','price','gsm'].map(key => {
        const type = ['name','color'].includes(key) ? 'text' : 'number';
        return `<td><input style="min-width:${type === 'text' ? 115 : 72}px" type="${type}" step="any" min="0" data-library="${i}" data-field="${key}" value="${esc(f[key] ?? '')}"></td>`;
      });
      return `<tr>${cells.join('')}<td><button class="btn sm" data-remove-fabric="${i}">删除</button></td></tr>`;
    }).join('');
  }
  $('#fabricRows').oninput = event => {
    const field = event.target;
    const row = fabricLibrary[field.dataset.library];
    if (field.dataset.field === 'price') row.estimate = false;
    row[field.dataset.field] = field.type === 'number' ? pos(field.value) : field.value;
    saveFabrics();
  };
  function renderSavedAcc() {
    $('#savedAcc').innerHTML = customAcc.map((a,i) =>
      `<span><button class="chip" data-use-acc="${i}">＋ ${esc(a.name)} ${esc(a.spec)} · ${cny(a.price)}/${esc(a.unit)}</button>
      <button class="icon" data-remove-acc="${i}" title="从辅料库移除">×</button></span>`).join('') || '添加自定义辅料后可在这里复用。';
  }
  function saveAcc() {
    if (!store.set('cbp2.customAcc',customAcc)) toast('辅料保存失败，请检查浏览器存储');
    renderSavedAcc();
  }
  function rememberAcc(a) {
    const record = {id:a.catalogId,name:a.name,spec:a.spec,price:a.price,unit:a.unit,usage:a.usage,weight:a.weight};
    const i = customAcc.findIndex(row => row.id === a.catalogId);
    if (i < 0) customAcc.push(record);
    else customAcc[i] = record;
    saveAcc();
  }
  $('#hideAcc').checked = store.get('cbp2.hideAcc',true);
  $('#hideAcc').onchange = () => {
    store.set('cbp2.hideAcc',$('#hideAcc').checked);
    renderAccs();
    recompute(true);
  };
  renderLibrary();
  renderSavedAcc();

  function renderAccs() {
    $('#accs tbody').innerHTML = S.accessories.map((a, i) => !a.on && $('#hideAcc').checked ? '' : `
      <tr class="${a.on ? '' : 'off'}">
        <td class="c"><input type="checkbox" data-k="accessories.${i}.on" ${a.on ? 'checked' : ''}></td>
        <td>${inp(`accessories.${i}.name`, a.name, 'text')}</td>
        <td>${inp(`accessories.${i}.spec`, a.spec, 'text')}</td>
        <td class="r">${inp(`accessories.${i}.price`, a.price)}</td>
        <td><select data-k="accessories.${i}.unit" class="sel sm">${[...new Set([a.unit,'米','条','个','套','对','张','片','组','只'])].map((u) => `<option ${u === a.unit ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select></td>
        <td class="r"><div class="usage">${inp(`accessories.${i}.usage`, a.usage)}
          ${a.auto ? `<label class="mini" title="用量随成品尺寸自动计算"><input type="checkbox" data-k="accessories.${i}.autoOn" ${a.autoOn ? 'checked' : ''}>随尺寸</label><span class="muted tiny" data-o="accAuto-${a.id}"></span>` : ''}</div></td>
        <td class="r">${inp(`accessories.${i}.weight`, a.weight)}</td>
        <td class="r out" data-o="accSub-${a.id}"></td>
        <td class="ops"><button class="icon" data-del-acc="${a.id}" title="删除">×</button></td>
      </tr>`).join('');
    $('#accLib').innerHTML = T.ACC_LIB.map((a, i) => `<button class="chip" data-acc-lib="${i}">+ ${a.name}</button>`).join('');
  }

  function renderProcs() {
    $('#procs tbody').innerHTML = S.processes.map((p, i) => {
      if (S.ui.hideOff && !p.on) return '';
      const m = PR.PROC_MODES[p.mode] || PR.PROC_MODES.unit;
      const qtyCell = p.mode === 'hourly' || p.mode === 'spot'
        ? `<span class="in sm">${inp(`processes.${i}.qty`, p.qty)}<i>${m.qty}</i></span>`
        : p.mode === 'amort' ? `<span class="muted small">÷ ${pos(S.pricing.orderQty, 1)} 件</span>`
        : p.mode === 'piece' ? `<span class="muted small">× <span data-o="panels">${R ? R.panels : '—'}</span> 片</span>`
        : p.mode === 'seam' ? `<span class="muted small">× <span data-o="seamM">${R ? fmt(R.seamM, 2) : '—'}</span> 米</span>` : '';
      return `
      <tr class="${p.on ? '' : 'off'}">
        <td class="c"><input type="checkbox" data-k="processes.${i}.on" ${p.on ? 'checked' : ''}></td>
        <td>${inp(`processes.${i}.cat`, p.cat, 'text', 'class="short"')}</td>
        <td>${inp(`processes.${i}.name`, p.name, 'text')}</td>
        <td><select data-k="processes.${i}.mode" class="sel sm">${Object.entries(PR.PROC_MODES).map(([k, v]) => `<option value="${k}" ${k === p.mode ? 'selected' : ''}>${v.label}</option>`).join('')}</select></td>
        <td class="r"><span class="in sm">${inp(`processes.${i}.rate`, p.rate)}<i>${m.rate}</i></span></td>
        <td class="r">${qtyCell}</td>
        <td>${inp(`processes.${i}.note`, p.note, 'text')}</td>
        <td class="r out" data-o="procSub-${p.id}"></td>
        <td class="ops"><button class="icon" data-del-proc="${p.id}" title="删除">×</button></td>
      </tr>`;
    }).join('');
  }

  function renderPlatform() {
    $('#platformSel').innerHTML = Object.entries(MK.PLATFORMS).map(([k, p]) => `<option value="${k}" ${k === S.market.platform ? 'selected' : ''}>${p.name}</option>`).join('');
    const base = MK.PLATFORMS[S.market.platform];
    const ov = S.market.params[S.market.platform] || {};
    $('#platformParams').innerHTML = MK.PARAM_KEYS.map(([k, label, unit]) =>
      `<label class="f"><span>${label}</span><span class="in"><input data-k="market.params.${S.market.platform}.${k}" type="number" step="any" min="0" value="${esc(ov[k] != null ? ov[k] : base[k])}"><i>${unit}</i></span></label>`).join('') +
      `<button class="btn ghost sm" data-act="reset-platform">恢复默认</button>`;
  }

  function bindStatic() {
    $$('[data-k]').forEach((el) => {
      if (el.closest('#types,#params,#fabrics,#pieces,#accs,#procs,#platformParams')) return;
      const v = getPath(S, el.dataset.k);
      if (el.type === 'checkbox') el.checked = !!v;
      else el.value = v == null ? '' : v;
    });
  }

  function renderLegacy() {
    const el = $('#legacyNote');
    if (!el) return;
    el.hidden = S.product.ruleVersion !== 1 && !oldFlat(S);
  }
  function renderAll() {
    renderTypes(); renderParams(); renderFabrics(); renderPieces(); renderAccs(); renderProcs(); renderPlatform(); bindStatic();
    recompute(true);
    setStep(S.ui.step || 1);
    setView(S.ui.view || 'price');
  }

  /* ---------------- 重算调度 ---------------- */
  const autosave = debounce(() => {
    S.updated = Date.now();
    store.set(KEY_CUR, S);
  }, 400);
  // 批量识别结果以当前方案为模板，方案改动后稍后重算
  const refreshBatch = debounce(() => { if (B.length) renderBatch(); }, 800);
  let pending=false;
  function recompute(now) {
    pending=!now;
    if (now) { compute(); renderOutputs(); autosave(); refreshBatch(); return; }
    schedule();
  }
  const schedule = debounce(() => { if(pending)recompute(true); }, 120);

  /* ---------------- 事件 ---------------- */
  function readVal(el) {
    if (el.type === 'checkbox') return el.checked;
    if (el.type === 'number') return el.value === '' ? '' : num(el.value);
    return el.value;
  }

  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.dataset || !el.dataset.k) return;
    const k = el.dataset.k;
    setPath(S, k, readVal(el));
    if (k.startsWith('accessories.')) {
      const a = S.accessories[k.split('.')[1]];
      if (a.catalogId && !k.endsWith('.on')) rememberAcc(a);
      if (k.endsWith('.on') && $('#hideAcc').checked) renderAccs();
    }
    if (k.startsWith('fabrics.')) {
      const f = S.fabrics[k.split('.')[1]];
      if (k.endsWith('.price') && f.estimate) {
        f.estimate = false;
        el.closest('label').firstElementChild.textContent = '单价';
      }
    }
    if(/^product[.]params[.]profile[.][LWH]$/.test(k)){
      const fields=$$('#stations input');
      Sections.stations(S.product.params.profile).flat().forEach((v,i)=>fields[i].value=r2(v));
      $('#sectionStatus').textContent='已按外形尺寸同比缩放截面';
    }
    const m = k.match(/^pieces\.(\d+)\.(name|l|w|qty|seam|rotate)$/);
    if (m) {
      const pc = S.pieces[+m[1]];
      if (pc.tpl && !pc.locked) {
        pc.locked = true;
        const src = el.closest('tr').querySelector('.src');
        if (src) src.innerHTML = `已手改 <button class="link" data-unlock="${pc.id}">恢复模板</button>`;
        el.closest('tr').className = 'locked';
      }
    }
    if (k.startsWith('product.')) {
      if (k === 'product.seam' || k === 'product.rotate') {
        S.pieces.forEach((p) => { if (p.tpl && !p.locked) { if (k === 'product.seam') p[p.flat?'spliceSeam':'seam'] = S.product.seam; else p.rotate = S.product.rotate; } });
      }
      const structural = el.type === 'checkbox';
      syncTemplate(S, false);
      if (structural) { renderParams(); renderFabrics(); }
      renderPieces();
    }
    if (k === 'pricing.orderQty') renderProcs();
    if (/^processes\.\d+\.on$/.test(k) && el.closest('tr')) el.closest('tr').classList.toggle('off', !el.checked);
    if (/^accessories\.\d+\.(on)$/.test(k)) el.closest('tr').classList.toggle('off', !el.checked);
    if (k === 'ui.hideOff') renderProcs();
    if (k === 'market.platform') renderPlatform();
    if (k === 'market.url') {
      const d = MK.detect(S.market.url);
      if (d.platform && d.platform !== S.market.platform) {
        S.market.platform = d.platform;
        renderPlatform();
        $('#platformSel').value = d.platform;
      }
    }
    if (/^fabrics\.\d+\.(name|color)$/.test(k)) $$('select[data-k$=".fabric"]').forEach((s) => {
      const i = +k.split('.')[1];
      const opt = s.querySelector(`option[value="${S.fabrics[i].id}"]`);
      if (opt) opt.textContent = fabricLabel(S.fabrics[i]);
    });
    recompute();
  });

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.id === 'fabricLib' && el.value !== '') {
      const f = fabricFrom(fabricLibrary[+el.value]);
      S.fabrics.push(f);
      el.value = '';
      renderFabrics(); renderPieces(); recompute(true);
      toast(`已添加面料「${f.name}」，在裁片清单里把裁片改到这一组即可`);
    }
    if (el.id === 'importFile' && el.files[0]) importBackup(el.files[0]);
    if (el.dataset && el.dataset.k && /^processes\.\d+\.mode$/.test(el.dataset.k)) renderProcs();
  });

  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) {
      if (!e.target.closest('.menu')) $$('.menu-list').forEach((m) => (m.hidden = true));
      return;
    }
    const d = b.dataset;
    if (d.type || d.modeKey) {
      const next=d.modeKey==='custom'?'irregular':d.modeKey || (d.type==='irregular'?'profile':d.type);
      if(!d.modeKey && family(S.product.type)===d.type)return;
      if(next==='irregular'){
        const mode=d.modeKey==='custom'?'custom':'tee';
        if(S.product.type===next && S.product.params.irregular.mode===mode)return;
        S.product.params.irregular.mode=mode;
      }else if(S.product.type===next)return;
      switchType(S.product,next); $('[data-k="product.seam"]').value=S.product.seam; syncTemplate(S, true); renderTypes(); renderParams(); renderFabrics(); renderPieces(); renderAccs(); recompute(true); return; }
    if (b.parentElement && b.parentElement.dataset.seg) {
      setPath(S, b.parentElement.dataset.seg, d.v);
      $$('button', b.parentElement).forEach((x) => x.classList.toggle('on', x === b));
      if (b.parentElement.dataset.seg.startsWith('product.')) { syncTemplate(S, false); renderParams(); renderPieces(); }
      recompute(true);
      return;
    }
    // Flush deferred edits before switching to reports or printing/exporting.
    if(pending && (d.view || d.step || /^(print-|do-print-|cut-xlsx|xlsx)/.test(d.act||'')))recompute(true);
    if(R.block&&['ai-prompt','xlsx','print-quote','do-print-quote','print-cost'].includes(d.act)){toast(R.block);return;}
    if (d.view) { $$('.menu-list').forEach((m) => (m.hidden = true)); setView(d.view); return; }
    if (d.step) {
      if (S.ui.view !== 'price') setView('price');
      setStep(+d.step);
      if (!b.closest('#steps')) window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (d.pack) { S.ui.packTab = d.pack; renderPack(); return; }
    if (d.unlock) { const p = S.pieces.find((x) => x.id === d.unlock); p.locked = false; syncTemplate(S, false); renderPieces(); recompute(true); return; }
    if (d.delPiece) { S.pieces = S.pieces.filter((x) => x.id !== d.delPiece); renderPieces(); recompute(true); return; }
    if (d.dupPiece) {
      const i = S.pieces.findIndex((x) => x.id === d.dupPiece);
      const c = Object.assign(clone(S.pieces[i]), { id: uid('pc'), tpl: null, locked: false, name: S.pieces[i].name + ' 副本' });
      S.pieces.splice(i + 1, 0, c); renderPieces(); recompute(true); return;
    }
    if (d.saveFabric != null) {
      const f = S.fabrics[+d.saveFabric];
      const row = { name: f.name, color: f.color || '', width: f.width, price: f.price, gsm: f.gsm };
      const hit = fabricLibrary.find((x) => x.name === row.name && (x.color || '') === row.color);
      if (hit) { Object.assign(hit, row); delete hit.estimate; } else fabricLibrary.push(row);
      saveFabrics(); renderLibrary();
      toast(hit ? `已更新面料库里的「${fabricLabel(f)}」` : `已把「${fabricLabel(f)}」存入面料库`);
      return;
    }
    if (d.delFabric) {
      const first = S.fabrics.find((f) => f.id !== d.delFabric);
      S.pieces.forEach((p) => { if (p.fabric === d.delFabric) p.fabric = first.id; });
      S.fabrics = S.fabrics.filter((f) => f.id !== d.delFabric);
      renderFabrics(); renderPieces(); recompute(true); return;
    }
    if (d.removeFabric != null) {
      fabricLibrary.splice(+d.removeFabric,1);
      saveFabrics();
      renderLibrary();
      return;
    }
    if (d.removeAcc != null) {
      customAcc.splice(+d.removeAcc,1);
      saveAcc();
      return;
    }
    if (d.useAcc != null) {
      const {id,...fields} = customAcc[+d.useAcc];
      const had = S.accessories.find((a) => a.catalogId === id);
      if (had) { had.on = true; toast(`「${had.name}」已在辅料清单里，已启用`); }
      else S.accessories.push({...fields,id:uid('a'),catalogId:id,on:true});
      renderAccs();
      recompute(true);
      return;
    }
    if (d.delAcc) { S.accessories = S.accessories.filter((a) => a.id !== d.delAcc); renderAccs(); recompute(true); return; }
    if (d.accLib) { const a = T.ACC_LIB[+d.accLib]; S.accessories.push(Object.assign({ id: uid('a'), on: true }, a)); renderAccs(); recompute(true); return; }
    if (d.delProc) { S.processes = S.processes.filter((p) => p.id !== d.delProc); renderProcs(); recompute(true); return; }
    if (d.hint) { applyHint(d.hint); return; }
    if (d.fDel) { bFiles = bFiles.filter((f) => f.id !== d.fDel); renderFiles(); return; }
    if (d.reviewRow != null) {
      const it=B[+d.reviewRow];
      if(missing(it).length)return toast('请先填写完整成品尺寸');
      if(confirm('已核对成品尺寸，按当前数值进行估算？')){it.review=false;saveBatch();renderBatch();}
      return;
    }
    if (d.toChair != null) {
      B[+d.toChair].type='chair';saveBatch();renderBatch();
      toast('已按斜背重新核价，请核对宽、进深和前高');return;
    }
    if (d.bDel != null) { B.splice(+d.bDel, 1); saveBatch(); renderBatch(); return; }
    if (d.bLoad != null) {
      const rc = rowCalc(B[+d.bLoad]);
      if (!rc) { toast('请补全并核对成品尺寸'); return; }
      if (JSON.stringify(S) !== savedSnapshot && !confirm('当前方案有未保存的修改，确定载入这个识别结果？')) return;
      S = normalize(rc.st); S.ui.view = 'price'; S.ui.step = 1; savedSnapshot = ''; renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      toast(`已载入「${S.name}」，确认无误后点“保存”存入方案库`);
      return;
    }
    if (d.lib) { libAction(d.lib, d.id); return; }
    switch (d.act) {
      case 'library-add':
      case 'add-fabric': {
        const entry = {name:'新面料',color:'',width:150,price:10,gsm:200};
        if (d.act === 'library-add') {
          fabricLibrary.push(entry);
          saveFabrics();
          renderLibrary();
          $('#fabricRows tr:last-child input').select();
          break;
        }
        S.fabrics.push(fabricFrom(entry));
      }
        renderFabrics(); renderPieces(); recompute(true); break;
      case 'add-piece':
        S.pieces.push({ id: uid('pc'), tpl: null, name: '自定义裁片', fabric: S.fabrics[0].id, l: 30, w: 20, seam: S.product.seam, qty: 1, rotate: S.product.rotate, shape: 'rect' });
        renderPieces(); recompute(true);
        setTimeout(() => { const el = $$('#pieces tbody tr:last-child input')[0]; el && el.select(); }, 0); break;
      case 'add-acc':
        S.accessories.push({ id: uid('a'), catalogId:uid('lib'), on: true, name: '新辅料', spec: '', price: 0.5, unit: '个', usage: 1, weight: 0 });
        rememberAcc(S.accessories.at(-1));
        renderAccs(); recompute(true); break;
      case 'add-proc':
        S.processes.push({ id: uid('p'), on: true, cat: '其他', name: '新工序', mode: 'unit', rate: 0.5, qty: 1, note: '' });
        renderProcs(); recompute(true); break;
      case 'rule-upgrade': {
        if (!confirm('将按新规则重算未锁定裁片。第一版方案还会把折边 2 改为 4 cm、缝份 1.5 改为默认值，报价可能变化。确定升级？')) return;
        upgradeRules(S); renderAll(); toast('已按新规则重新生成裁片'); return;
      }
      case 'pk-apply': {
        const sg = R.pkg.suggest;
        if (!sg) break;
        const o = sg.inner.map((v) => Math.ceil(v));
        Object.assign(S.packaging.carton, { outerL:'',outerW:'',outerH:'', L: o[0], W: o[1], H: o[2] });
        bindStatic(); recompute(true); toast(`外箱内径改为 ${o.join(' × ')} cm`); break;
      }
      case 'reset-platform': delete S.market.params[S.market.platform]; renderPlatform(); recompute(true); break;
      case 'fx': fetchFx(); break;
      case 'b-run': runBatch(); break;
      case 'b-clear-files': bFiles = bFiles.filter((f) => f.status === 'run'); renderFiles(); out('bStatus', ''); break;
      case 'b-parse': {
        const items = VI.parseText($('#bText').value);
        if (!items.length) { toast('没找到“数字×数字”格式的尺寸'); break; }
        items.forEach((x) => B.push(Object.assign({ id: uid('b') }, x)));
        saveBatch(); renderBatch(); toast(`识别到 ${items.length} 个产品`); break;
      }
      case 'b-xlsx': batchXlsx(); break;
      case 'b-save-all': batchSaveAll(); break;
      case 'b-clear': if (confirm('清空全部识别结果？')) { B = []; saveBatch(); renderBatch(); } break;
      case 'ai-prompt': copy(aiPrompt(), '提示词已复制，粘贴到 Claude、Gemini 等 AI 即可'); break;
      case 'to-aside': setView('price'); $('#aside').scrollIntoView({ behavior: 'smooth', block: 'start' }); break;
      case 'save': saveToLib(); break;
      case 'new': if (confirm('新建方案？当前方案如果没保存到方案库，会被覆盖。')) { S = defaults(); savedSnapshot = JSON.stringify(S); $('#dlgLib').close(); renderAll(); toast('已新建'); } break;
      case 'library': openLib(); break;
      case 'backup': backup(); break;
      case 'xlsx': exportXlsx(); break;
      case 'menu-print': { const l = b.nextElementSibling; l.hidden = !l.hidden; break; }
      case 'print-quote':
        $$('.menu-list').forEach((m) => (m.hidden = true));
        if (!S.meta.quoteNo) S.meta.quoteNo = 'Q' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + String(Math.floor(Math.random() * 900) + 100);
        bindStatic(); $('#dlgQuote').showModal(); break;
      case 'do-print-quote': setTimeout(() => printDoc('quote'), 50); break;
      case 'print-cost': $$('.menu-list').forEach((m) => (m.hidden = true)); printDoc('cost'); break;
      case 'print-material':
      case 'print-both': $$('.menu-list').forEach(m=>m.hidden=true); printDoc(d.act.slice(6)); break;
      case 'print-cut': $$('.menu-list').forEach((m) => (m.hidden = true)); printDoc('cut'); break;
      case 'cut-xlsx':
        U.download(`${productionName()}-下料表-${new Date().toISOString().slice(0, 10)}.xlsx`, XLSX.build([cutXlsx()]));
        toast('已导出下料表'); break;
    }
  });

  function applyHint(ref) {
    const [fid, idx] = ref.split(':');
    const F = R.fabrics.find((f) => f.id === fid);
    const h = F && F.hints[+idx];
    if (!h) return;
    S.pieces.forEach((p) => {
      if (p.fabric !== fid || pos(p.seam) !== h.seam) return;
      if (!p.hemmed && pos(p.w) === h.net) { p.w = r2(h.net - h.reduce); p.locked = !!p.tpl; }
      else if (p.rotate && pos(p.l) === h.net) { p.l = r2(h.net - h.reduce); p.locked = !!p.tpl; }
    });
    renderPieces(); recompute(true);
    toast(`已把相关裁片纬向尺寸减少 ${h.reduce}cm；如需恢复，点裁片旁的“恢复模板”`);
  }

  /* ---------------- 方案库 ---------------- */
  function lib() { return store.get(KEY_LIB, []); }
  function saveToLib() {
    const L = lib();
    S.updated = Date.now();
    const snap = clone(S);
    const i = L.findIndex((x) => x.id === S.id);
    if (i >= 0) L[i] = snap; else L.unshift(snap);
    if (!store.set(KEY_LIB, L)) { toast('保存失败：浏览器存储已满'); return; }
    savedSnapshot = JSON.stringify(S);
    toast(`已保存「${S.name || '未命名方案'}」到方案库`);
  }
  function openLib() {
    const L = lib();
    $('#libList').innerHTML = L.length ? `<table class="grid lib"><thead><tr><th>方案</th><th>款式</th><th class="r">更新时间</th><th></th></tr></thead><tbody>` +
      L.map((s) => `<tr class="${s.id === S.id ? 'cur' : ''}"><td><b>${esc(s.name || '未命名')}</b></td><td>${esc((T.TYPES[s.product.type] || {}).name || '')}</td>
        <td class="r muted">${new Date(s.updated).toLocaleString('zh-CN', { hour12: false })}</td>
        <td class="ops"><button type="button" class="btn sm" data-lib="open" data-id="${s.id}">打开</button>
        <button type="button" class="btn ghost sm" data-lib="dup" data-id="${s.id}">复制</button>
        <button type="button" class="btn ghost sm danger" data-lib="del" data-id="${s.id}">删除</button></td></tr>`).join('') + '</tbody></table>'
      : '<p class="muted pad">还没有保存过方案。点顶部“保存”即可存入。</p>';
    $('#dlgLib').showModal();
  }
  function libAction(act, id) {
    let L = lib();
    const s = L.find((x) => x.id === id);
    if (!s) return;
    if (act === 'open') {
      if (JSON.stringify(S) !== savedSnapshot && !confirm('当前方案有未保存的修改，确定打开其他方案？')) return;
      S = normalize(clone(s)); savedSnapshot = JSON.stringify(S); $('#dlgLib').close(); renderAll(); toast(`已打开「${S.name}」`);
    } else if (act === 'dup') {
      const c = Object.assign(clone(s), { id: uid('s'), name: (s.name || '方案') + ' 副本', updated: Date.now() });
      L.unshift(c); store.set(KEY_LIB, L); openLib();
    } else if (act === 'del') {
      if (!confirm(`删除方案「${s.name}」？删除后无法恢复。`)) return;
      L = L.filter((x) => x.id !== id); store.set(KEY_LIB, L); openLib();
    }
  }
  function backup() {
    const data = { app: 'cross-border-pricing', v: 2, exported: new Date().toISOString(), schemes: lib(), current: S };
    U.download(`核价方案备份-${new Date().toISOString().slice(0, 10)}.json`, new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  }
  function importBackup(file) {
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const d = JSON.parse(rd.result);
        const incoming = Array.isArray(d.schemes) ? d.schemes : d.product ? [d] : [];
        if (!incoming.length) throw new Error('文件里没有方案');
        const L = lib();
        let n = 0;
        incoming.forEach((s) => {
          if (!s || !s.product) return;
          const i = L.findIndex((x) => x.id === s.id);
          if (i >= 0) L[i] = s; else L.push(s);
          n++;
        });
        store.set(KEY_LIB, L); openLib(); toast(`已导入 ${n} 个方案`);
      } catch (err) { toast('导入失败：' + err.message); }
      $('#importFile').value = '';
    };
    rd.readAsText(file);
  }

  /* ---------------- 汇率、复制、提示 ---------------- */
  async function fetchFx() {
    const pricing = S.pricing, previous = pricing.usdRate;
    out('fxNote', '获取中…');
    try {
      const r = await fetch('https://open.er-api.com/v6/latest/USD', { cache: 'no-store' });
      const j = await r.json();
      const v = j && j.rates && j.rates.CNY;
      if (!r.ok || !Number.isFinite(v) || v <= 0) throw new Error('无数据');
      if (pricing !== S.pricing || pricing.usdRate !== previous) return;
      S.pricing.usdRate = Math.round(v * 10000) / 10000;
      bindStatic(); recompute(true);
      out('fxNote', `已更新为 ${S.pricing.usdRate}（来源 open.er-api.com，${new Date(j.time_last_update_unix * 1000).toLocaleDateString('zh-CN')}）`);
    } catch (e) {
      out('fxNote', '获取失败，请手动填写');
    }
  }
  function copy(text, msg) {
    const done = () => toast(msg);
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, () => fallback());
    else fallback();
    function fallback() {
      const t = document.createElement('textarea');
      t.value = text; document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('复制失败'); }
      t.remove();
    }
  }
  let toastT;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600);
  }

  /* ---------------- 导出 Excel ---------------- */
  function exportXlsx() {
    const c = R.cost, P = S.pricing, A = R.market;
    const t = T.TYPES[S.product.type], p = S.product.params[S.product.type];
    const dims = family(S.product.type)==='irregular' ? productionSpec() : t.fields.filter((f) => p[f[0]] != null).map((f) => `${f[1]} ${p[f[0]]}cm`).join('；');
    const H = (v) => ({ v, s: 1 }), M = (v) => ({ v: r2(v), s: 2 }), MB = (v) => ({ v: r2(v), s: 4 }), PC = (v) => ({ v, s: 3 });
    const today = new Date().toLocaleDateString('zh-CN');

    const cost = [
      [{ v: '成本核算表', s: 5 }], ['方案', productionName()], ['款式', t.name], ['尺寸', dims], ['日期', today], ['用布依据',P.usageBasis==='plan'?'订单总用布 ÷ 交付量（含备品和整床余量）':'按同床件数'], [],
      [H('面料'), H('门幅 cm'), H('单价 元/米'), H('单件用布 米'), H('备料占布率'), H('成本 元')],
      ...R.fabrics.filter((f) => f.pieces).map((f) => [f.name, getFab(f.id).width, M(f.price), { v: Math.round(f.perUnitM * 1000) / 1000 }, PC(f.pack.utilization), M(f.cost)]),
      [], [H('辅料'), H('规格'), H('单价'), H('单位'), H('用量'), H('小计')],
      ...S.accessories.filter((a) => a.on).map((a) => { const r = R.accRows[S.accessories.indexOf(a)]; return [a.name, a.spec, M(a.price), a.unit, r.usage, M(r.sub)]; }),
      [], [H('工序 / 费用'), H('阶段'), H('计价方式'), H('费率'), H('数量'), H('单件')],
      ...S.processes.filter((x) => x.on).map((x) => [x.name, x.cat, PR.PROC_MODES[x.mode].label, M(x.rate), x.mode === 'amort' ? pos(P.orderQty) : x.mode==='seam'?R.seamM:x.mode==='piece'?R.panels:x.mode==='unit'?1:x.qty, M(R.procRows[S.processes.indexOf(x)].sub)]),
      [], [H('包装与装箱'), H('尺寸 cm'), H('重量'), H('单价 元'), H('件/箱'), H('单件 元')],
      [S.packaging.unit.kind || '单品包装', `${pos(S.packaging.unit.L)}×${pos(S.packaging.unit.W)}×${pos(S.packaging.unit.H)}`, `${pos(S.packaging.unit.g)} g`, M(pos(S.packaging.unit.price)), 1, M(pos(S.packaging.unit.price))],
      ['外箱', `外径 ${R.pkg.outer.join('×')}`, `毛重 ${r2(R.pkg.grossKg)} kg`, M(pos(S.packaging.carton.price)), R.pkg.perCtn, M(R.pkg.cartonShare)],
      [`产品总数量 ${R.pkg.qty} 件`, `共 ${R.pkg.cartons} 箱`, `总毛重 ${r2(R.pkg.totalKg)} kg`, `总体积 ${Math.round(R.pkg.totalCbm * 1000) / 1000} m³`, '', S.packaging.include ? M(c.packCost) : '未计入'],
      [], [H('核价'), '', '', '', '', H('金额 元')],
      ['面料合计', '', '', '', '', M(c.fabricCost)], ['辅料合计', '', '', '', '', M(c.accCost)], ['加工人工合计', '', '', '', '', M(c.procCost)], ['包装', '', '', '', '', M(c.packCost)],
      ['基础成本', '', '', '', '', MB(c.base)], [`损耗 ${P.wasteRate}%（${P.wasteScope === 'material' ? '面料+辅料' : '全部'}）`, '', '', '', '', M(c.waste)],
      ['出厂总成本', '', '', '', '', MB(c.cost)], ['利润', '', '', '', '', M(c.profit)], ['未税利润价', '', '', '', '', MB(c.untaxed)],
      [`${P.plainRate}% 普票价`, c.formula.plain, '', '', '', MB(c.plain)],
      [`${P.vatRate}% 含税 + 运费价`, c.formula.vat, '', `运费 ${P.freight}`, '', MB(c.vat)],
      [`汇率 ${c.fx}`, '', '', '', '美元', ''],
      ['普票价 USD', '', '', '', '', M(c.usd.plain)], ['含税含运价 USD', '', '', '', '', M(c.usd.vat)],
      [], [H(`订单合计（${R.order.qty} 件）`), '', '', '', '', H('金额 元')],
      ['出厂总成本', '', '', '', '', M(R.order.cost)], ['利润合计', '', '', '', '', M(R.order.profit)],
      [`${P.plainRate}% 普票总额`, '', '', '', '', MB(R.order.plain)], [`${P.vatRate}% 含税 + 运费总额`, '', '', '', '', MB(R.order.vat)],
    ];
    const pieces = [
      [H('裁片'), H('面料'), H('经向净长'), H('纬向净宽'), H('缝份'), H('数量'), H('缩水前备料长'), H('缩水前备料宽'), H('来源'), H('每片净面积 m²'), H('修裁说明')],
      ...S.pieces.map((x) => [x.name, fabricLabel(getFab(x.fabric)), x.l, x.w, x.seam, x.qty, r2(pos(x.l) + 2 * pos(x.seam)), r2(PK.cutWidth(x)), x.tpl ? (x.locked ? '模板·已手改' : '模板') : '自定义',
        PK.netPieceArea(x)/10000,x.shape==='circle'?'按圆片修裁':x.pattern?.outline?(x.pattern.mirror?'左右对称修裁':'按轮廓修裁'):'矩形']),
    ];
    const quote = quoteRows().map((r) => r.map((v, i) => (i === 0 && r.length > 1 && typeof v === 'string' ? H(v) : v)));
    const mk = [
      [{ v: '跨境利润测算', s: 5 }], ['平台', A.platformName], ['评分', A.score, A.tier[1]], [],
      [H('项目'), H('USD')], ...A.lines.map(([k, v]) => [k, M(v)]), ['单件净利润', MB(A.profit)], ['净利率', PC(A.margin)],
      ['保本售价', M(A.breakEven)], [`目标价（${S.market.targetMargin}% 净利）`, M(A.targetPrice)], [],
      [H('评分项'), H('得分'), H('满分'), H('依据')], ...A.factors.map((f) => [f.k, Math.round(f.v), f.max, f.why]), [],
      [H('建议')], ...R.suggest.map((s) => [s[0], s[1]]),
    ];
    const blob = XLSX.build([
      { name: '成本核算表', cols: [30, 28, 12, 12, 10, 14], rows: cost },
      { name: '对外报价单', cols: [18, 46], rows: quote },
      { name: '裁片明细', cols: [38, 24, 12, 12, 8, 8, 18, 18, 16, 20, 24], rows: pieces },
      cutXlsx(),
      { name: '跨境测算', cols: [28, 14, 10, 60], rows: mk },
    ]);
    U.download(`${productionName()}-${new Date().toISOString().slice(0, 10)}.xlsx`, blob);
    toast('已导出 Excel：成本核算表、对外报价单、裁片明细、下料表、跨境测算');
  }

  function quoteRows() {
    const c = R.cost, P = S.pricing, m = S.meta, t = T.TYPES[S.product.type], p = S.product.params[S.product.type];
    const dims = family(S.product.type)==='irregular' ? productionSpec() : t.fields.filter((f) => ['L', 'W', 'H', 'D'].includes(f[0]) && p[f[0]] != null && !(S.product.type === 'square' && p.mode === 'flat' && f[0] === 'H'))
      .map((f) => `${f[1].replace(/（.*）/, '')} ${p[f[0]]}`).join(' × ') + ' cm';
    const rows = [
      ['报 价 单'], ['报价单号', m.quoteNo || ''], ['客户', m.customer || ''], ['日期', new Date().toLocaleDateString('zh-CN')], [],
      ['品名', productionName()], ['款式', t.name], ['成品尺寸', dims],
      ['面料', S.fabrics.filter((f) => S.pieces.some((x) => x.fabric === f.id)).map(fabricLabel).join(' / ')],
      ['主要辅料', S.accessories.filter((a) => a.on).map((a) => a.name).join('、') || '—'],
      ['数量', `${R.pkg.qty} 件`],
      ['包装', `${S.packaging.unit.kind || ''} ${pos(S.packaging.unit.L)}×${pos(S.packaging.unit.W)}×${pos(S.packaging.unit.H)}cm`.trim()],
      ['装箱', R.pkg.perCtn ? `每箱 ${R.pkg.perCtn} 件，外箱外径 ${R.pkg.outer.join('×')}cm，毛重约 ${R.pkg.grossKg.toFixed(1)}kg，共 ${R.pkg.cartons} 箱` : '—'], [],
      [`单价（含 ${P.plainRate}% 普票）`, `¥${c.plain.toFixed(2)}` + (m.showUsd ? `　≈ US$${c.usd.plain.toFixed(2)}` : '')],
      [`单价（含 ${P.vatRate}% 专票及运费）`, `¥${c.vat.toFixed(2)}` + (m.showUsd ? `　≈ US$${c.usd.vat.toFixed(2)}` : '')],
      [`合计（含 ${P.plainRate}% 普票）`, `¥${R.order.plain.toFixed(2)}` + (m.showUsd ? `　≈ US$${(R.order.plain / c.fx).toFixed(2)}` : '')],
      [`合计（含 ${P.vatRate}% 专票及运费）`, `¥${R.order.vat.toFixed(2)}` + (m.showUsd ? `　≈ US$${(R.order.vat / c.fx).toFixed(2)}` : '')],
      [], ['交期', m.leadTime || ''], ['付款方式', m.payment || ''], ['报价有效期', `${m.validDays} 天`],
    ];
    if (m.showUsd) rows.push(['汇率', `1 USD = ${c.fx} RMB（美元价仅供参考，以人民币结算价为准）`]);
    if (m.notes) rows.push(['备注', m.notes]);
    return rows;
  }

  /* ---------------- 打印 ---------------- */
  function printDoc(kind) {
    recompute(true);
    const c = R.cost, P = S.pricing;
    let h = '';
    if(kind==='material') h=materialPrintHtml();
    else if(kind==='both') h=cutPrintHtml(true)+'<div style="break-before:page">'+materialPrintHtml()+'</div>';
    else if (kind === 'cut') h = cutPrintHtml();
    else if (kind === 'quote') {
      const rows = quoteRows();
      h = `<div class="doc"><h1>${esc(rows[0][0])}</h1><div class="schemp">${SC.render(S.product.type,S.product.params[S.product.type])}<div>${esc(SC.caption(S.product.type, S.product.params[S.product.type], T.TYPES[S.product.type].name))}</div></div><table>${rows.slice(1).map((r) => r.length ? `<tr><th>${esc(r[0])}</th><td>${esc(r[1] || '')}</td></tr>` : '<tr class="gap"><td colspan="2"></td></tr>').join('')}</table>
        <p class="sign">报价方（盖章）：＿＿＿＿＿＿＿　　　客户确认：＿＿＿＿＿＿＿</p></div>`;
    } else {
      const t = T.TYPES[S.product.type];
      h = `<div class="doc"><h1>成本核算表</h1><p>${esc(productionName())} · ${t.name} · ${new Date().toLocaleDateString('zh-CN')} · 数量 ${R.pkg.qty} 件</p>
        <div class="schemp">${SC.render(S.product.type,S.product.params[S.product.type])}<div>${esc(productionSpec())}</div></div>
        <h2>面料</h2><table><tr><th>面料</th><th>门幅</th><th>单价</th><th>单件用布</th><th>备料占布率</th><th>成本</th></tr>
        ${R.fabrics.filter((f) => f.pieces).map((f) => `<tr><td>${esc(f.name)}</td><td>${getFab(f.id).width}cm</td><td>${cny(f.price)}</td><td>${fmt(f.perUnitM, 3)} 米</td><td>${pct(f.pack.utilization)}</td><td>${cny(f.cost)}</td></tr>`).join('')}</table>
        <h2>裁片</h2><table><tr><th>裁片</th><th>面料</th><th>净尺寸</th><th>缝份</th><th>数量</th><th>缩水前备料尺寸</th></tr>
        ${S.pieces.map((x) => `<tr><td>${esc(x.name)}</td><td>${esc(fabricLabel(getFab(x.fabric)))}</td><td>${x.l}×${x.w}</td><td>${x.seam}</td><td>${x.qty}</td><td>${r2(pos(x.l) + 2 * pos(x.seam))}×${r2(PK.cutWidth(x))}</td></tr>`).join('')}</table>
        ${R.fabrics.filter(f=>f.pieces).map(f=>`<div class="svgp">${esc(f.name)}${patternGuide(f.pack)}${packSvg(f.pack,{width:640,fabric:getFab(f.id)})}</div>`).join('')}
        <h2>辅料</h2><table><tr><th>辅料</th><th>规格</th><th>单价</th><th>用量</th><th>小计</th></tr>
        ${S.accessories.filter((a) => a.on).map((a) => { const r = R.accRows[S.accessories.indexOf(a)]; return `<tr><td>${esc(a.name)}</td><td>${esc(a.spec)}</td><td>${cny(a.price)}/${esc(a.unit)}</td><td>${r.usage}</td><td>${cny(r.sub)}</td></tr>`; }).join('')}</table>
        <h2>工序</h2><table><tr><th>工序</th><th>计价</th><th>费率</th><th>单件</th></tr>
        ${S.processes.filter((x) => x.on).map((x) => `<tr><td>${esc(x.name)}</td><td>${PR.PROC_MODES[x.mode].label}${x.mode==='seam'?' × '+fmt(R.seamM,2)+' 米':x.mode==='piece'?' × '+R.panels+' 片':''}</td><td>${x.rate}</td><td>${cny(R.procRows[S.processes.indexOf(x)].sub)}</td></tr>`).join('')}</table>
        <h2>包装与装箱</h2><table><tr><th>单品包装</th><td>${esc(S.packaging.unit.kind || '')} ${pos(S.packaging.unit.L)}×${pos(S.packaging.unit.W)}×${pos(S.packaging.unit.H)}cm · ${pos(S.packaging.unit.g)}g · ${cny(pos(S.packaging.unit.price))}/个</td></tr>
        <tr><th>外箱</th><td>外径 ${R.pkg.outer.join('×')}cm · 每箱 ${R.pkg.perCtn} 件 · 毛重 ${fmt(R.pkg.grossKg, 2)}kg · ${cny(pos(S.packaging.carton.price))}/个</td></tr>
        <tr><th>合计</th><td>${R.pkg.cartons} 箱 · ${fmt(R.pkg.totalKg, 1)}kg · ${fmt(R.pkg.totalCbm, 2)}m³ · 单件包装费 ${cny(R.pkg.perUnitCost)}${S.packaging.include ? '' : '（未计入核价）'}</td></tr></table>
        <h2>核价</h2><table>
        ${[['面料', c.fabricCost], ['辅料', c.accCost], ['加工人工', c.procCost], ['包装', c.packCost], ['基础成本', c.base], [`损耗 ${P.wasteRate}%`, c.waste], ['出厂总成本', c.cost], ['利润', c.profit], ['未税利润价', c.untaxed], [`${P.plainRate}% 普票价（${c.formula.plain}）`, c.plain], [`${P.vatRate}% 含税 + 运费价（${c.formula.vat}）`, c.vat]]
          .map((r) => `<tr><th>${esc(r[0])}</th><td>${cny(r[1])}</td></tr>`).join('')}
        <tr><th>美元（汇率 ${c.fx}）</th><td>普票 ${usd(c.usd.plain)} · 含税含运 ${usd(c.usd.vat)}</td></tr>
        <tr><th>订单合计（${R.order.qty} 件）</th><td>出厂成本 ${cny(R.order.cost)} · 普票总额 ${cny(R.order.plain)} · 含税含运总额 ${cny(R.order.vat)}</td></tr></table></div>`;
    }
    printHTML(h);
  }
  function printHTML(h) {
    $('#print').innerHTML = h;
    document.body.classList.add('printing');
    const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => { window.print(); setTimeout(done, 1500); }, 60);
  }

  /* ---------------- 08 批量识别核价 ---------------- */
  const KEY_AI = 'cbp2.ai', KEY_BATCH = 'cbp2.batch';
  const aiSaved = store.get(KEY_AI, {}) || {};
  let aiProvider = VI.PROVIDERS[aiSaved.provider] ? aiSaved.provider : 'aihubmix';
  const aiProfiles = {};
  for (const [id, provider] of Object.entries(VI.PROVIDERS)) {
    const saved = aiSaved.profiles?.[id] || (id === 'claude' ? aiSaved : {});
    const model = id === "aihubmix" && typeof saved.model === "string" ? saved.model.trim() : provider.models.some(([v]) => v === saved.model) ? saved.model : provider.models[0][0];
    aiProfiles[id] = { provider: id, key: saved.key || '', model, base: saved.base || '', remember: !!saved.key };
  }
  let AI = aiProfiles[aiProvider];
  let bFiles = []; // { id, file, status: wait|run|done|err, msg }
  let B = store.get(KEY_BATCH, []) || [];
  // Flag older box quotes without silently replacing their saved prices.
  let bRunning = false;

  const saveAi = () => store.set(KEY_AI, {
    provider: aiProvider,
    profiles: Object.fromEntries(Object.entries(aiProfiles).map(([id, cfg]) => [
      id, { model: cfg.model, base: cfg.base, key: cfg.remember ? cfg.key : '' },
    ])),
  });
  const saveBatch = () => store.set(KEY_BATCH, B);
  const BFIELDS = { chair:[['W','宽'],['L','深'],['H','后高'],['F','前高']], irregular:[['L','总宽'],['W','深'],['H','高'],['depth','梁深'],['stem','竖宽'],['left','左伸']], round: [['D', '直径'], ['H', '高']], square: [['L', '边长'], ['H', '高']], cushion: [['L', '长'], ['W', '宽'], ['H', '厚']] };
  const bFields = (t) => BFIELDS[t] || [['L', '长'], ['W', '宽'], ['H', '高']];
  const dimText = (it) => bFields(it.type).map(([k]) => k==='F'&&!pos(it.F)?'估'+T.front(it):pos(it[k])).join('×') + 'cm';

  /* 用当前方案做模板，只换款式、尺寸和数量 */
  function variantOf(it, base=S) {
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
  function rowCalc(it) {
    if (!it || it.review || missing(it).length) return null;
    try { const st = variantOf(it), r=calc(st,false); return r.block?null:{st,r}; } catch (e) { console.error(e); return null; }
  }

  function renderApiState() {
    out('bApiState', AI.key ? '已填写 Key' : '未填写');
  }
  function renderFiles() {
    const icon = (f) => (VI.isPdf(f) ? 'PDF' : '图');
    const st = { wait: ['', '待识别'], run: ['run', '识别中…'], done: ['ok', ''], err: ['err', ''] };
    $('#bFileList').innerHTML = bFiles.map((f) => `<li class="${st[f.status][0]}"><span class="ft">${icon(f.file)}</span><span class="fn" title="${esc(f.file.name)}">${esc(f.file.name)}</span>
      <span class="fs muted">${fmt(f.file.size / 1024 / 1024, 1)} MB</span><span class="fm">${esc(f.msg || st[f.status][1])}</span>
      ${f.status === 'run' ? '' : `<button class="icon" data-f-del="${f.id}" title="移除">×</button>`}</li>`).join('');
    const n = bFiles.filter((f) => f.status === 'wait' || f.status === 'err').length;
    const btn = $('[data-act="b-run"]');
    $('#offline').disabled = btn.disabled = bRunning;
    btn.textContent = bRunning ? '识别中…' : n ? `开始 AI 识别（${n} 个文件）` : '开始 AI 识别';
  }
  function addFiles(list) {
    const all = Array.from(list);
    const ok = all.filter((f) => VI.isPdf(f) || VI.isImage(f));
    const bad = all.length - ok.length;
    ok.forEach((file) => bFiles.push({ id: uid('bf'), file, status: 'wait', msg: '' }));
    renderFiles();
    if (bad) toast(`已跳过 ${bad} 个不支持的文件（只支持图片和 PDF）`);
    else if (ok.length) toast(`已添加 ${ok.length} 个文件`);
  }

  function bOutCells(i, rc) {
    const it = B[i];
    if(it.review)return ['<span class="badge warn">待核实</span>','','','','',''];
    if (!rc) {
      const m = missing(it);
      const nm = (k) => (bFields(it.type).find((f) => f[0] === k) || [k, k])[1];
      return [`<span class="badge warn">${m.length?'缺'+m.map(nm).join('、'):'核对装箱或排料'}</span>`, '', '', '', '', ''];
    }
    const c = rc.r.cost, q = rc.r.pkg.qty;
    return [
      fmt(rc.r.fabrics.reduce((s, f) => s + f.perUnitM, 0), 2),
      cny(c.cost), `<b>${cny(c.plain)}</b>`, cny(c.vat), cny(c.plain * q), `${rc.r.pkg.perCtn || '—'} 件/箱 · ${rc.r.pkg.cartons || '—'} 箱`,
    ];
  }
  function batchSums() {
    let q = 0, p = 0, v = 0, n = 0;
    B.forEach((it) => { const x = rowCalc(it); if (x) { n++; q += x.r.pkg.qty; p += x.r.cost.plain * x.r.pkg.qty; v += x.r.cost.vat * x.r.pkg.qty; } });
    return { q, p, v, n };
  }
  function shapePreview(it){
    if(it.type==='profile') return '<div style="width:122px">'+Sections.svg(it)+'</div><small>'+(Sections.valid(it.sections)?'分段估算 · 请逐段核实':'暂按外接尺寸估算 · 请编辑截面')+'</small>';
    if(it.type==='custom')return '<small>按外接矩形初估，载入后请在平面图调整轮廓。</small>';
    if(it.type==='irregular') return '<small>按 T 型核价，请补全横梁和竖身尺寸，左伸留空按 0。</small>';
    if(it.type!=='chair') return '';
    return '<div style="width:122px">'+window.chairSVG(it)+'</div><small>'+(!pos(it.F)?'前高暂估 '+T.front(it)+' cm（后高 × 65%）':'前高已填写')+'</small>';
  }
  function renderBatch() {
    const box = $('#bResult');
    if (!B.length) { box.innerHTML = '<p class="muted pad">还没有识别结果。添加文件后点“开始 AI 识别”，或在右侧粘贴文字识别。</p>'; return; }
    const rows = B.map((it, i) => {
      const cells = bOutCells(i, rowCalc(it));
      const dims = bFields(it.type).map(([k, l]) => `<label class="bd"><i>${l}</i><input data-b="${i}.${k}" type="number" min="0" step="any" value="${esc(it[k] || '')}"></label>`).join('');
      return `<tr>
        <td class="muted">${i + 1}</td>
        <td><input data-b="${i}.name" type="text" value="${esc(it.name)}">
          <div class="tiny muted bsrc" style="white-space:normal;overflow-wrap:anywhere" title="${esc(it.srcText || '')}">${it.type==='rect' && /椅罩|chair cover/i.test(it.name)?`<button class="btn sm" data-to-chair="${i}">改为斜背椅罩</button><br>`:''}${esc(it.src)}${it.note ? ' · ' + esc(it.note) : ''}</div></td>
        <td><select data-b="${i}.type" class="sel sm">${categories.map(([k, t]) => `<option value="${k}" ${k === family(it.type) ? 'selected' : ''}>${t.name}</option>`).join('')}</select>
          ${family(it.type)==='irregular'?`<select class="sel sm" aria-label="异形结构" data-b="${i}.modeKey">${Object.entries(modes).map(([k,v])=>`<option value="${k}" ${k===it.type?'selected':''}>${v}</option>`).join('')}</select>`:''}</td>
        <td><div class="bdims" style="flex-wrap:wrap;min-width:190px">${dims}</div>${it.review?`<button class="btn sm" data-review-row="${i}">核对成品尺寸后估价</button>`:''}${it.review&&it.srcText?`<div class="tiny muted">依据 · ${esc(it.srcText)}</div>`:''}<div id="shapeRow${i}">${shapePreview(it)}</div></td>
        <td class="r"><input data-b="${i}.qty" type="number" min="0" step="1" value="${esc(it.qty || '')}" placeholder="${pos(S.pricing.orderQty)}"></td>
        ${cells.map((c, j) => `<td class="r out" id="bo-${i}-${j}">${c}</td>`).join('')}
        <td class="ops"><button class="btn sm" data-b-load="${i}">${family(it.type)==='irregular'?'查看 3D / 编辑':'载入编辑'}</button><button class="icon" data-b-del="${i}" title="删除">×</button></td>
      </tr>`;
    }).join('');
    const t = batchSums();
    box.innerHTML = `
      <div class="table-wrap"><table class="grid btable">
        <thead><tr><th>#</th><th>品名 / 来源</th><th>款式</th><th>成品尺寸 cm</th><th class="r">数量</th><th class="r">单件用布 m</th><th class="r">出厂成本</th>
          <th class="r">${S.pricing.plainRate}% 普票单价</th><th class="r">${S.pricing.vatRate}% 含税含运单价</th><th class="r">普票总额</th><th class="r">装箱</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr><td></td><td colspan="3"><b>合计</b> <span class="muted small" id="bSumN">${t.n}/${B.length} 个可核价</span></td><td class="r out" id="bSumQ">${t.q}</td><td colspan="4"></td>
          <td class="r out" id="bSumP"><b>${cny(t.p)}</b></td><td class="r out muted small" id="bSumV">含税含运 ${cny(t.v)}</td><td></td></tr></tfoot>
      </table></div>
      <div class="row-inline">
        <button class="btn primary sm" data-act="b-xlsx">导出批量报价 Excel</button>
        <button class="btn sm" data-act="b-save-all">全部存入方案库</button>
        <button class="btn ghost sm danger" data-act="b-clear">清空结果</button>
        <span class="muted small">按当前方案「${esc(S.name || '未命名')}」的面料、辅料、工序、包装和税点核价，裁片按模板重新生成（自定义和手改过的裁片不带入）；数量留空时用 ${pos(S.pricing.orderQty)} 件。点“载入编辑”可逐个细调。</span>
      </div>`;
  }
  /* 改了某一行：只更新该行和合计，不打断输入 */
  const updateBatchRow = debounce((i) => {
    if(!B[i]) return;
    const preview=$('#shapeRow'+i);if(preview) preview.innerHTML=shapePreview(B[i]);
    bOutCells(i, rowCalc(B[i])).forEach((c, j) => { const el = $(`#bo-${i}-${j}`); if (el) el.innerHTML = c; });
    const t = batchSums();
    if ($('#bSumQ')) { $('#bSumQ').textContent = t.q; $('#bSumN').textContent = `${t.n}/${B.length} 个可核价`; $('#bSumP').innerHTML = `<b>${cny(t.p)}</b>`; $('#bSumV').textContent = '含税含运 ' + cny(t.v); }
    saveBatch();
  }, 250);

  async function runBatch(local = false) {
    if (bRunning) return;
    if (!local && !AI.key) { $('#bApi').open = true; $('#aiKey').focus(); toast('请先在“AI 接口设置”里填写所选服务商的 API Key'); return; }
    const todo = bFiles.filter((f) => f.status === 'wait' || f.status === 'err');
    if (!todo.length) { toast('请先添加图片或 PDF'); return; }
    if (!local && !AI.model) { $('#bApi').open = true; $('#hubModel').focus(); toast('请填写 AiHubMix 模型 ID'); return; }
    const config = { ...AI };
    bRunning = true;
    let next = 0, done = 0, found = 0, failed = 0;
    out('bStatus', `0 / ${todo.length}`);
    const worker = async () => {
      while (next < todo.length) {
        const f = todo[next++];
        f.status = 'run'; f.msg = ''; renderFiles();
        try {
          const res = local ? await VI.readDimensions(f.file) : await VI.recognizeFile(f.file, config);
          f.status = res.items.length ? 'done' : 'err';
          f.msg = res.items.length ? `识别到 ${res.items.length} 个产品` : '没有找到尺寸' + (res.note ? '：' + res.note : '');
          res.items.forEach((x) => B.push(Object.assign({ id: uid('b') }, x)));
          found += res.items.length;
          saveBatch(); renderBatch();
        } catch (e) {
          f.status = 'err'; f.msg = e.message; failed++;
        }
        done++;
        out('bStatus', `${done} / ${todo.length}`);
        renderFiles();
      }
    };
    try { await Promise.all([worker(), worker()]); } finally { bRunning = false; renderFiles(); }
    out('bStatus', `完成：识别到 ${found} 个产品${failed ? `，${failed} 个文件失败（可再点一次重试）` : ''}`);
  }

  function batchXlsx() {
    const H = (v) => ({ v, s: 1 }), M = (v) => ({ v: r2(v), s: 2 }), MB = (v) => ({ v: r2(v), s: 4 });
    const P = S.pricing;
    const rows = [[{ v: '批量核价表', s: 5 }], ['模板方案', productionName()], ['日期', new Date().toLocaleDateString('zh-CN')], ['汇率', `1 USD = ${P.usdRate} RMB`], [],
      [H('#'), H('品名'), H('款式'), H('成品尺寸 cm'), H('数量'), H('单件用布 m'), H('出厂成本'), H(`${P.plainRate}% 普票单价`), H(`${P.vatRate}% 含税含运单价`), H('普票单价 USD'), H('普票总额'), H('含税含运总额'), H('每箱件数'), H('箱数'), H('来源'), H('备注')]];
    B.forEach((it, i) => {
      const rc = rowCalc(it);
      const base = [i + 1, it.name, modes[it.type] || (T.TYPES[it.type] || {}).name || it.type, dimText(it)];
      if (!rc) { rows.push(base.concat(['', '', '', '', '', '', '', '', '', '', it.src, (it.review?'成品尺寸待核实':'缺尺寸')+'，未核价 '+(it.note||'')])); return; }
      const c = rc.r.cost, q = rc.r.pkg.qty;
      rows.push(base.concat([q, { v: Math.round(rc.r.fabrics.reduce((s, f) => s + f.perUnitM, 0) * 1000) / 1000 }, M(c.cost), MB(c.plain), MB(c.vat), M(c.usd.plain), M(c.plain * q), M(c.vat * q), rc.r.pkg.perCtn, rc.r.pkg.cartons, it.src, it.note || '']));
    });
    const blob = XLSX.build([{ name: '批量核价', cols: [5, 26, 12, 18, 8, 11, 11, 13, 15, 12, 13, 14, 9, 7, 24, 40], rows }]);
    U.download(`批量核价-${new Date().toISOString().slice(0, 10)}.xlsx`, blob);
    toast('已导出批量核价表');
  }

  function batchSaveAll() {
    const L = lib();
    let n = 0;
    B.forEach((it) => { const rc = rowCalc(it); if (rc) { L.unshift(rc.st); n++; } });
    if (!n) { toast('没有可核价的结果'); return; }
    if (!store.set(KEY_LIB, L)) { toast('保存失败：浏览器存储已满'); return; }
    toast(`已把 ${n} 个产品存入方案库`);
  }

  function renderAiConfig() {
    const provider = VI.PROVIDERS[aiProvider];
    $('#aiProvider').value = aiProvider;
    $('#aiModel').innerHTML = provider.models.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
    const hub = aiProvider === 'aihubmix';
    $('#aiModel').hidden = hub;
    $('#hubModels').hidden = $('#hubModel').hidden = $('#hubHelp').hidden = !hub;
    if (hub) {
      $('#hubModels').innerHTML = '<option value="">全部预设 · Gemini / GPT</option>'+$('#aiModel').innerHTML;
      $('#hubModel').value = AI.model;
    } else $('#aiModel').value = AI.model;
    $('#aiKey').value = AI.key;
    $('#aiKey').placeholder = provider.keyPlaceholder;
    $('#aiBase').readOnly = aiProvider === 'aihubmix';
    $('#aiBase').value = aiProvider === 'aihubmix' ? provider.base : AI.base;
    $('#aiBase').placeholder = provider.base;
    $('#aiRemember').checked = AI.remember;
    out('aiProviderHelp', provider.help);
    renderApiState();
  }

  function initBatch() {
    renderAiConfig(); renderFiles(); renderBatch();
    $('#aiProvider').addEventListener('change', (e) => {
      aiProvider = e.target.value;
      AI = aiProfiles[aiProvider];
      saveAi();
      renderAiConfig();
    });
    $('#aiKey').addEventListener('input', (e) => { AI.key = e.target.value.trim(); saveAi(); renderApiState(); });
    $('#aiBase').addEventListener('input', (e) => { AI.base = e.target.value.trim(); saveAi(); });
    $('#hubModels').onchange=e=>{
      if(!e.target.value) return;
      AI.model=$('#hubModel').value=e.target.value;
      e.target.value='';saveAi();
    };
    $('#hubModel').addEventListener('input', e => { aiProfiles.aihubmix.model = e.target.value.trim(); saveAi(); });
    $('#aiModel').addEventListener('change', (e) => { AI.model = e.target.value; saveAi(); });
    $('#aiRemember').addEventListener('change', (e) => { AI.remember = e.target.checked; saveAi(); });
    $('#pictureQuote').onclick = () => { setView('batch'); $('#bFiles').click(); };
    $('#offline').onclick = () => runBatch(true);
    $('#bFiles').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
    const drop = $('#drop');
    ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, () => drop.classList.remove('over')));
    drop.addEventListener('drop', (e) => { e.preventDefault(); addFiles(e.dataTransfer.files); });
    document.addEventListener('paste', (e) => {
      if (e.target.closest && e.target.closest('input, textarea')) return;
      const files = Array.from(e.clipboardData ? e.clipboardData.files : []).filter((f) => VI.isImage(f));
      if (!files.length) return;
      const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '');
      addFiles(files.map((f, i) => new File([f], `粘贴截图-${stamp}${i ? '-' + i : ''}.png`, { type: f.type })));
      if (S.ui.view !== 'batch') setView('batch');
    });
    $('#bResult').addEventListener('input', (e) => {
      const k = e.target.dataset.b;
      if (!k || e.target.tagName === 'SELECT') return;
      const [i, f] = k.split('.');
      B[+i][f] = e.target.type === 'number' ? (e.target.value === '' ? 0 : num(e.target.value)) : e.target.value;
      updateBatchRow(+i);
    });
    $('#bResult').addEventListener('change', (e) => {
      const k = e.target.dataset.b;
      if (!k || e.target.tagName !== 'SELECT') return;
      const [i, f] = k.split('.');
      B[+i].type=f==='type' && e.target.value==='irregular'?'profile':e.target.value;
      saveBatch(); renderBatch();
    });
  }

  /* 窗口变化时重画排料图 */
  window.addEventListener('resize', debounce(() => R && renderPack(), 200));
  window.addEventListener('beforeunload', () => store.set(KEY_CUR, S));

  const workshop = window.Workshop?.({
    state:()=>S, library:lib, types:T.TYPES, defaults, variantOf, printHTML, toast,
    identify:fileConfig=>VI.recognizeFile(fileConfig.file,{...AI,...fileConfig.options}),
    provider:()=>AI.model, settings(){setView('batch');$('#bApi').open=true;},
    adapt, front:T.front, normalize:st=>autoAcc(normalize(clone(st))),
    fabric:name=>fabricLibrary.find(f=>f.name===name||fabricLabel(f)===name),
    patch(fn){fn(S);renderTypes();renderParams();renderFabrics();renderPieces();renderAccs();renderProcs();bindStatic();recompute(true);},
    load(st,step){S=autoAcc(normalize(clone(st)));S.ui.view='price';S.ui.step=step;renderAll();},
    inspect(st,doc){
      const prev=[S,R,CUT];
      try {
        S=clone(st); R=calc(S,false);
        const plan=cutCompute();
        return {result:R,plan,html:doc==='cut'?cutPrintHtml(true):doc==='materials'?materialPrintHtml():''};
      } finally { [S,R,CUT]=prev; }
    }
  });

  // 首次打开时让随尺寸辅料默认自动
  autoAcc(S);
  renderAll();
  initBatch();
  fetchFx();
})();

// Inspect flat patterns without altering the production layout or print data.
(()=>{
  const dialog=document.createElement('dialog');
  dialog.className='planViewer';
  dialog.innerHTML='<nav></nav><section></section>';
  document.body.append(dialog);
  const stage=dialog.querySelector('section');
  let angle=0,zoom=1,svg,start,pan=false,x=0,y=0;
  function fit(){
    if(!dialog.open)return;
    const {width:w,height:h}=svg.viewBox.baseVal;
    const c=Math.abs(Math.cos(angle)),s=Math.abs(Math.sin(angle));
    const scale=zoom*Math.min(stage.clientWidth/(w*c+h*s),stage.clientHeight/(w*s+h*c));
    Object.assign(svg.style,{width:w*scale+'px',height:h*scale+'px',transform:'translate(-50%,-50%) translate('+x+'px,'+y+'px) rotate('+angle+'rad)'});
  }
  function reset(){angle=x=y=0;zoom=1;pan=false;mode.textContent='当前旋转 · 切换移动';fit();}
  function button(label,action){
    const b=document.createElement('button');
    b.className='btn sm';b.textContent=label;b.onclick=()=>{action();fit();};
    dialog.querySelector('nav').append(b);return b;
  }
  const mode=button('',()=>{pan=!pan;mode.textContent=pan?'当前移动 · 切换旋转':'当前旋转 · 切换移动';});
  button('↶ 90°',()=>angle-=Math.PI/2);button('↷ 90°',()=>angle+=Math.PI/2);
  button('−',()=>zoom=Math.max(.5,zoom/1.5));button('＋',()=>zoom=Math.min(30,zoom*1.5));
  button('复位',reset);button('关闭',()=>dialog.close());
  stage.onpointerdown=e=>{
    if(!e.isPrimary)return;
    stage.setPointerCapture(e.pointerId);start={id:e.pointerId,u:e.clientX,v:e.clientY,angle,x,y};
  };
  stage.onpointermove=e=>{
    if(start?.id!==e.pointerId)return;
    const dx=e.clientX-start.u;
    if(pan){x=start.x+dx;y=start.y+e.clientY-start.v;}
    else angle=start.angle+dx*.013;
    fit();
  };
  stage.onlostpointercapture=()=>start=null;
  new ResizeObserver(fit).observe(stage);
  for(const host of document.querySelectorAll('#packSvg,#cutOut,#schemSvg')){
    function attach(){
      for(const source of host.querySelectorAll('svg[viewBox]:not([data-scale])')){
        if(source.parentElement.closest('svg')||source.nextElementSibling?.matches('.openPlan'))continue;
        const b=document.createElement('button');
        b.type='button';b.className='btn sm openPlan';b.textContent='放大旋转';
        b.onclick=()=>{
          svg=source.cloneNode(true);
          stage.replaceChildren(svg);dialog.showModal();reset();
        };
        source.after(b);
      }
    }
    attach();new MutationObserver(attach).observe(host,{childList:true});
  }
})();
