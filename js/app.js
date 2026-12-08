/* 主程序：状态、渲染、事件、存储、导出 */
(function () {
  'use strict';
  const { num, pos, r2, fmt, cny, usd, pct, cm, uid, esc, $, $$, debounce, clone, getPath, setPath, store } = window.U;
  const T = window.Templates, PK = window.Packer, PR = window.Pricing, MK = window.Market;

  const KEY_CUR = 'cbp2.current', KEY_LIB = 'cbp2.schemes';
  const COLORS = ['#0f766e', '#7c3aed', '#c2410c', '#0369a1', '#be185d', '#4d7c0f', '#a16207', '#475569'];
  const PIECE_FILL = ['#ccfbf1', '#ede9fe', '#ffedd5', '#e0f2fe', '#fce7f3', '#ecfccb', '#fef9c3', '#e2e8f0', '#d1fae5', '#fae8ff'];

  /* ---------------- 默认方案 ---------------- */
  function fabricFrom(lib, id) {
    return { id: id || uid('f'), name: lib.name, width: lib.width, price: lib.price, gsm: lib.gsm, selvedge: 2, shrinkL: 0, shrinkW: 0, endLoss: 0 };
  }
  function defaults() {
    const st = {
      v: 2, id: uid('s'), name: '户外家具防水罩 180×120×74', updated: Date.now(),
      product: { type: 'rect', params: {}, seam: 1.5, rotate: true },
      fabrics: [fabricFrom(T.FABRIC_LIB[0], 'main')],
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
        { id: uid('p'), on: true, cat: '裁剪', name: '下料 / 裁剪费', mode: 'unit', rate: 1.5, qty: 0, note: '电剪、激光、冲床' },
        { id: uid('p'), on: true, cat: '车缝', name: '车缝人工', mode: 'unit', rate: 6.8, qty: 0, note: '平车、同步车、包边车' },
        { id: uid('p'), on: true, cat: '特种工艺', name: '锁边 / 打枣 / 加固', mode: 'spot', rate: 0.15, qty: 6, note: '提手、四角加固' },
        { id: uid('p'), on: false, cat: '特种工艺', name: '印花 / 刺绣 / Logo', mode: 'unit', rate: 1.5, qty: 0, note: '丝印、热转印、烫标' },
        { id: uid('p'), on: true, cat: '后道', name: '剪线 / 质检 / 整烫', mode: 'unit', rate: 0.8, qty: 0, note: '' },
        { id: uid('p'), on: true, cat: '后道', name: '折叠包装 / 贴标', mode: 'unit', rate: 0.6, qty: 0, note: '贴 FNSKU / 条码' },
        { id: uid('p'), on: true, cat: '包材', name: '包装材料', mode: 'unit', rate: 1.2, qty: 0, note: 'OPP 袋、外箱分摊' },
        { id: uid('p'), on: false, cat: '前期', name: '开版 / 模具', mode: 'amort', rate: 600, qty: 0, note: '刀模、制版，按订单量分摊' },
      ],
      pricing: {
        orderQty: 500, wasteRate: 3, wasteScope: 'material', profitMode: 'markup', profitValue: 18, freight: 1.5,
        taxMode: 'multiply', freightInVat: true, plainRate: 1, vatRate: 10, usdRate: 7.1,
      },
      market: {
        url: '', platform: 'amazon_us', price: 39.99, competitors: '32.99, 36.99, 45.99', topReviews: '',
        targetMargin: 20, adsRate: 12, basis: 'plain', packL: 38, packW: 28, packH: 10, packG: 150,
        fulfilOverride: '', diff: {}, params: {},
      },
      meta: { customer: '', quoteNo: '', validDays: 30, leadTime: '确认订单后 25 天', payment: '30% 定金，70% 出货前付清', notes: '', showUsd: true },
      ui: { hideOff: false, packTab: 'main', tab: 'price' },
    };
    Object.keys(T.DEFAULT_PARAMS).forEach((k) => (st.product.params[k] = clone(T.DEFAULT_PARAMS[k])));
    syncTemplate(st, true);
    return st;
  }

  /* 旧数据补齐字段 */
  function normalize(s) {
    const d = defaults();
    const st = Object.assign({}, d, s);
    ['product', 'pricing', 'market', 'meta', 'ui'].forEach((k) => (st[k] = Object.assign({}, d[k], s[k] || {})));
    st.product.params = Object.assign({}, d.product.params, (s.product && s.product.params) || {});
    Object.keys(T.DEFAULT_PARAMS).forEach((k) => (st.product.params[k] = Object.assign({}, T.DEFAULT_PARAMS[k], st.product.params[k] || {})));
    st.market.diff = Object.assign({}, (s.market && s.market.diff) || {});
    st.market.params = Object.assign({}, (s.market && s.market.params) || {});
    if (!Array.isArray(st.fabrics) || !st.fabrics.length) st.fabrics = d.fabrics;
    return st;
  }

  let S = normalize(store.get(KEY_CUR, null) || defaults());
  let R = null; // 计算结果
  let savedSnapshot = JSON.stringify(S);

  /* ---------------- 模板同步 ---------------- */
  function syncTemplate(st, typeChanged) {
    const type = st.product.type;
    const gen = T.generate(type, st.product.params[type]);
    if (gen.needLining && !st.fabrics.some((f) => f.id === 'lining')) {
      st.fabrics.push(Object.assign(fabricFrom(T.FABRIC_LIB[2], 'lining'), { name: '里布 · 210D 涤纶' }));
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
        l: r2(g.l), w: r2(g.w), seam: st.product.seam, qty: g.qty, rotate: st.product.rotate, shape: g.shape,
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
  function compute() {
    const gen = T.generate(S.product.type, S.product.params[S.product.type]);
    S.hints = gen.hints;
    const fabrics = S.fabrics.map((f) => {
      const pcs = S.pieces.filter((p) => p.fabric === f.id);
      const pack = PK.packFabric(f, pcs, S.nest);
      const hints = PK.widthHints(f, pcs, S.nest, pack);
      const weightG = (pack.netArea / 10000) * pos(f.gsm);
      return { id: f.id, name: f.name, price: pos(f.price), pack, hints, cost: pack.perUnitM * pos(f.price), weightG, pieces: pcs.length };
    });
    const fabricCost = fabrics.reduce((s, f) => s + f.cost, 0);
    const accRows = PR.accessoryRows(S.accessories, S.hints);
    const accCost = accRows.reduce((s, a) => s + a.sub, 0);
    const accWeight = accRows.reduce((s, a) => s + a.weight * a.usage, 0);
    const panels = fabrics.reduce((s, f) => s + f.pack.panelsPerSet, 0);
    const procRows = PR.processRows(S.processes, { panels, orderQty: S.pricing.orderQty });
    const procCost = procRows.reduce((s, p) => s + p.sub, 0);
    const cost = PR.price(fabricCost, accCost, procCost, S.pricing);
    const productG = fabrics.reduce((s, f) => s + f.weightG, 0) + accWeight;
    R = { fabrics, accRows, procRows, cost, productG, panels };
    R.market = MK.analyze(S.market, cost, { productG });
    R.suggest = MK.suggestions(S, R, R.market);
  }

  /* ---------------- 输出渲染 ---------------- */
  function out(key, html) {
    $$(`[data-o="${key}"]`).forEach((el) => (el.innerHTML = html));
  }

  function renderOutputs() {
    const c = R.cost, P = S.pricing;
    out('pieceCount', `· ${S.pieces.length} 种，每件下料 ${R.panels} 片`);
    out('panels', String(R.panels));
    out('accTotal', '合计 ' + cny(c.accCost));
    out('procTotal', '合计 ' + cny(c.procCost));

    // 裁片下料尺寸
    S.pieces.forEach((p) => {
      const f = S.fabrics.find((x) => x.id === p.fabric);
      const s = pos(p.seam);
      let txt = `${cm(pos(p.l) + 2 * s)} × ${cm(pos(p.w) + 2 * s)}`;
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

    // 核价看板
    out('cost', cny(c.cost));
    out('cost2', cny(c.cost));
    out('costUsd', '≈ ' + usd(c.usd.cost));
    out('weight', `${Math.round(R.productG)} g`);
    out('accCost', cny(c.accCost));
    out('procCost', cny(c.procCost));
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
    out('plainUsd', usd(c.usd.plain) + ' USD');
    out('vatUsd', usd(c.usd.vat) + ' USD');
    out('plainF', `${c.formula.plain} · 税点 ${cny(c.plainTax)}`);
    out('vatF', `${c.formula.vat} · 运费 ${cny(pos(P.freight))}`);
    $$('[data-seg="pricing.profitMode"] button').forEach((b) => b.classList.toggle('on', b.dataset.v === P.profitMode));

    $('#fabricLines').innerHTML = R.fabrics.filter((f) => f.pieces).map((f) =>
      `<div><dt>面料 · ${esc(f.name)} <em class="muted">${fmt(f.pack.perUnitM, 2)} 米 × ${cny(f.price)}</em></dt><dd>${cny(f.cost)}</dd></div>`).join('') ||
      '<div><dt>面料</dt><dd>¥0.00</dd></div>';

    const parts = [['面料', c.fabricCost, '#0f766e'], ['辅料', c.accCost, '#7c3aed'], ['工序', c.procCost, '#c2410c'], ['损耗', c.waste, '#94a3b8']];
    const tot = c.cost || 1;
    $('#shareBar').innerHTML = `<div class="bar">${parts.map((p) => `<i style="width:${(p[1] / tot) * 100}%;background:${p[2]}"></i>`).join('')}</div>` +
      `<ul>${parts.map((p) => `<li><b style="background:${p[2]}"></b>${p[0]} ${pct(p[1] / tot, 0)}</li>`).join('')}</ul>`;

    renderMarket();
    document.title = (S.name ? S.name + ' · ' : '') + '布艺算料核价';
  }

  function renderFabricOutputs() {
    R.fabrics.forEach((f) => {
      out('fab-use-' + f.id, f.pieces ? `${fmt(f.pack.perUnitM, 2)} 米/件 · ${cny(f.cost)}` : '<span class="muted">未分配裁片</span>');
    });
  }

  /* ---------------- 排料图 ---------------- */
  function renderPack() {
    const used = R.fabrics.filter((f) => f.pieces);
    if (!used.some((f) => f.id === S.ui.packTab)) S.ui.packTab = used[0] ? used[0].id : '';
    $('#packTabs').innerHTML = used.map((f, i) =>
      `<button data-pack="${f.id}" class="${f.id === S.ui.packTab ? 'on' : ''}"><b style="background:${COLORS[i % COLORS.length]}"></b>${esc(f.name)} <span>${fmt(f.pack.perUnitM, 2)}m</span></button>`).join('');
    const F = used.find((f) => f.id === S.ui.packTab);
    if (!F) { $('#packStats').innerHTML = ''; $('#packSvg').innerHTML = '<p class="muted pad">还没有裁片。</p>'; $('#packNotes').innerHTML = ''; return; }
    const p = F.pack;
    const per = S.nest > 1 ? `（${S.nest} 件同床，唛架 ${fmt(p.length / 100, 2)} 米）` : '';
    $('#packStats').innerHTML = [
      ['单件用布', `${fmt(p.perUnitM, 3)} 米`, per],
      ['门幅利用率', pct(p.utilization), `边角损耗 ${pct(1 - p.utilization)}`],
      ['该面料成本', cny(F.cost), `${cny(F.price)}/米`],
      ['每件下料', `${p.panelsPerSet} 片`, `门幅 ${p.width}cm，可用 ${cm(p.usable)}cm`],
      ['面料净重', `${Math.round(F.weightG)} g`, '按净面积 × 克重'],
    ].map((s) => `<div><span>${s[0]}</span><b>${s[1]}</b><em>${s[2]}</em></div>`).join('');
    $('#packSvg').innerHTML = packSvg(p);
    const notes = [];
    p.warnings.forEach((w) => notes.push(`<div class="alert warn">${esc(w)}</div>`));
    if (S.nest === 1 && p.perUnitM < 1.5 && p.utilization < 0.88)
      notes.push('<div class="alert tip"><b>小件提示</b>单件单独排料会多算用布。大货一般多件同床裁，把上面的“同床件数”改成 5~10，就能看到批量平均单耗。</div>');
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
    $('#packNotes').innerHTML = notes.join('');
  }

  function packSvg(p) {
    if (!p.placements.length) return '<p class="muted pad">没有可排的裁片。</p>';
    const host = $('#packSvg');
    const avail = Math.max(240, (host.clientWidth || 700) - 26);
    const Lc = p.length, Wc = p.width, top = pos(getFab(S.ui.packTab).selvedge) / 2;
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
      const seam = pc ? pos(pc.seam) * k : 0;
      s += `<g><title>${esc(r.name)} ${r.panel ? '拼接 ' + r.panel + ' ' : ''}下料 ${cm(r.a)}×${cm(r.b)}cm${r.rot ? '（旋转 90°）' : ''}</title>`;
      s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill(r.id)}" stroke="#334155" stroke-width="0.8"/>`;
      if (r.shape === 'circle' && !r.panel) s += `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2 - seam}" ry="${h / 2 - seam}" fill="none" stroke="#0f766e" stroke-dasharray="3 2"/>`;
      else if (seam > 1.5 && w > 2 * seam && h > 2 * seam) s += `<rect x="${x + seam}" y="${y + seam}" width="${w - 2 * seam}" height="${h - 2 * seam}" fill="none" stroke="#64748b" stroke-width="0.6" stroke-dasharray="3 2"/>`;
      if (w > 46 && h > 22) {
        const fs = Math.max(9, Math.min(13, Math.min(w / 9, h / 3.2)));
        const name = r.name.length > Math.floor(w / fs) ? r.name.slice(0, Math.max(2, Math.floor(w / fs) - 1)) + '…' : r.name;
        s += `<text x="${x + w / 2}" y="${y + h / 2 - (h > 40 ? 3 : -3)}" font-size="${fs}" fill="#0f172a" text-anchor="middle">${esc(name)}${r.panel ? ' ' + r.panel : ''}</text>`;
        if (h > 40) s += `<text x="${x + w / 2}" y="${y + h / 2 + fs}" font-size="${fs - 2}" fill="#475569" text-anchor="middle">${cm(r.a)}×${cm(r.b)}${r.rot ? ' ↻' : ''}</text>`;
      }
      s += `</g>`;
    });
    s += `<line x1="${X(p.markerLen)}" y1="${padT - 2}" x2="${X(p.markerLen)}" y2="${padT + Wc * k + 2}" stroke="#dc2626" stroke-width="1.5" stroke-dasharray="5 3"/>`;
    s += `</svg>`;
    return s + `<div class="legend muted small">斜线 = 余料（含布边）；虚线框 = 缝份线；↻ = 旋转 90°；红线 = 断布位置。鼠标悬停看裁片详情。</div>`;
  }

  /* ---------------- 跨境面板 ---------------- */
  function renderMarket() {
    const A = R.market, M = S.market, c = R.cost;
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
    const dims = (t.fields || []).filter((f) => p[f[0]] != null).map((f) => `${f[1]} ${p[f[0]]}cm`).join('，');
    return [
      '你是跨境电商选品与定价顾问。请根据下面的产品和核算数据，联网查看竞品链接和同类热销商品，给出分析。',
      '',
      `【产品】${S.name || t.name}（${t.name}）；尺寸：${dims}`,
      `【面料】${S.fabrics.map((f) => `${f.name}（门幅 ${f.width}cm，${f.gsm}g/㎡，¥${f.price}/米）`).join('；')}`,
      `【辅料】${S.accessories.filter((a) => a.on).map((a) => a.name).join('、') || '无'}`,
      `【成本】出厂总成本 ¥${c.cost.toFixed(2)}，${S.pricing.plainRate}% 普票价 ¥${c.plain.toFixed(2)}（$${c.usd.plain.toFixed(2)}），含税含运价 ¥${c.vat.toFixed(2)}（$${c.usd.vat.toFixed(2)}），汇率 ${c.fx}`,
      `【物流】单件净重约 ${Math.round(R.productG)}g，包装 ${M.packL}×${M.packW}×${M.packH}cm，计费重 ${A.chargeKg.toFixed(2)}kg`,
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

  function renderTypes() {
    $('#types').innerHTML = Object.entries(T.TYPES).map(([k, t]) =>
      `<button class="type ${S.product.type === k ? 'on' : ''}" data-type="${k}">
        <svg viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">${T.ICON[k]}</svg>
        <b>${t.name}</b><span>${t.hint}</span></button>`).join('');
  }

  function renderParams() {
    const type = S.product.type, t = T.TYPES[type], p = S.product.params[type];
    const show = (cond) => {
      if (!cond) return true;
      const [k, v] = cond.split(':');
      return v ? p[k] === v : !!p[k];
    };
    let h = '';
    (t.switches || []).forEach(([k, label, opts]) => {
      h += `<div class="f"><span>${label}</span><span class="seg" data-seg="product.params.${type}.${k}">${opts.map(([v, l]) => `<button data-v="${v}" class="${p[k] === v ? 'on' : ''}">${l}</button>`).join('')}</span></div>`;
    });
    if (t.toggles) h += `<div class="f wide"><span>结构开关</span><div class="toggles">${t.toggles.map(([k, l]) =>
      `<label class="check"><input type="checkbox" data-k="product.params.${type}.${k}" ${p[k] ? 'checked' : ''}> ${l}</label>`).join('')}</div></div>`;
    h += '<div class="dims">' + t.fields.filter((f) => show(f[2])).map(([k, label]) =>
      `<label class="f"><span>${label}</span><span class="in">${inp(`product.params.${type}.${k}`, p[k])}<i>cm</i></span></label>`).join('') + '</div>';
    $('#params').innerHTML = h;
  }

  function fabricOptions(sel) {
    return S.fabrics.map((f) => `<option value="${f.id}" ${f.id === sel ? 'selected' : ''}>${esc(f.name)}</option>`).join('');
  }

  function renderFabrics() {
    $('#fabrics').innerHTML = S.fabrics.map((f, i) => `
      <div class="fabric" style="--c:${COLORS[i % COLORS.length]}">
        <div class="fabric-h">
          <input data-k="fabrics.${i}.name" type="text" value="${esc(f.name)}" class="fname">
          <span class="use" data-o="fab-use-${f.id}"></span>
          ${S.fabrics.length > 1 ? `<button class="icon" data-del-fabric="${f.id}" title="删除面料组（裁片改到第一组）">×</button>` : ''}
        </div>
        <div class="fabric-b">
          <label class="f"><span>门幅</span><span class="in">${inp(`fabrics.${i}.width`, f.width)}<i>cm</i></span></label>
          <label class="f"><span>单价</span><span class="in">${inp(`fabrics.${i}.price`, f.price)}<i>元/米</i></span></label>
          <label class="f"><span>克重</span><span class="in">${inp(`fabrics.${i}.gsm`, f.gsm)}<i>g/㎡</i></span></label>
          <label class="f"><span>布边（两侧合计）</span><span class="in">${inp(`fabrics.${i}.selvedge`, f.selvedge)}<i>cm</i></span></label>
          <label class="f"><span>缩水 经/纬</span><span class="in two">${inp(`fabrics.${i}.shrinkL`, f.shrinkL)}${inp(`fabrics.${i}.shrinkW`, f.shrinkW)}<i>%</i></span></label>
          <label class="f"><span>断布头尾损耗</span><span class="in">${inp(`fabrics.${i}.endLoss`, f.endLoss)}<i>cm/床</i></span></label>
        </div>
      </div>`).join('');
    const sel = $('#fabricLib');
    sel.innerHTML = '<option value="">+ 从面料参考库添加…</option>' +
      T.FABRIC_LIB.map((f, i) => `<option value="${i}">${f.name}（${f.width}cm · ¥${f.price}/米 · ${f.gsm}g）</option>`).join('');
  }

  function renderPieces() {
    $('#pieces tbody').innerHTML = S.pieces.map((p, i) => `
      <tr class="${p.tpl ? (p.locked ? 'locked' : 'tpl') : 'custom'}">
        <td><div class="nm">${inp(`pieces.${i}.name`, p.name, 'text')}
          <span class="src">${p.tpl ? (p.locked ? `已手改 <button class="link" data-unlock="${p.id}">恢复模板</button>` : '模板') : '自定义'}</span></div></td>
        <td><select data-k="pieces.${i}.fabric" class="sel sm">${fabricOptions(p.fabric)}</select></td>
        <td class="r">${inp(`pieces.${i}.l`, p.l)}</td>
        <td class="r">${inp(`pieces.${i}.w`, p.w)}</td>
        <td class="r">${inp(`pieces.${i}.seam`, p.seam)}</td>
        <td class="r">${inp(`pieces.${i}.qty`, p.qty, 'number', 'step="1"')}</td>
        <td class="c"><input type="checkbox" data-k="pieces.${i}.rotate" ${p.rotate ? 'checked' : ''}></td>
        <td class="r out" data-o="cut-${p.id}"></td>
        <td class="ops"><button class="icon" data-dup-piece="${p.id}" title="复制">⧉</button><button class="icon" data-del-piece="${p.id}" title="删除">×</button></td>
      </tr>`).join('') || '<tr><td colspan="9" class="muted pad">没有裁片。</td></tr>';
  }

  function renderAccs() {
    $('#accs tbody').innerHTML = S.accessories.map((a, i) => `
      <tr class="${a.on ? '' : 'off'}">
        <td class="c"><input type="checkbox" data-k="accessories.${i}.on" ${a.on ? 'checked' : ''}></td>
        <td>${inp(`accessories.${i}.name`, a.name, 'text')}</td>
        <td>${inp(`accessories.${i}.spec`, a.spec, 'text')}</td>
        <td class="r">${inp(`accessories.${i}.price`, a.price)}</td>
        <td><select data-k="accessories.${i}.unit" class="sel sm">${['米', '条', '个', '套', '对', '张'].map((u) => `<option ${u === a.unit ? 'selected' : ''}>${u}</option>`).join('')}</select></td>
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
        : p.mode === 'piece' ? `<span class="muted small">× <span data-o="panels">${R ? R.panels : '—'}</span> 片</span>` : '';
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

  function renderAll() {
    renderTypes(); renderParams(); renderFabrics(); renderPieces(); renderAccs(); renderProcs(); renderPlatform(); bindStatic();
    setTab(S.ui.tab || 'price', false);
    recompute(true);
  }

  /* ---------------- 重算调度 ---------------- */
  const autosave = debounce(() => {
    S.updated = Date.now();
    store.set(KEY_CUR, S);
  }, 400);
  function recompute(now) {
    if (now) { compute(); renderOutputs(); autosave(); return; }
    schedule();
  }
  const schedule = debounce(() => { compute(); renderOutputs(); autosave(); }, 120);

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
        S.pieces.forEach((p) => { if (p.tpl && !p.locked) { if (k === 'product.seam') p.seam = S.product.seam; else p.rotate = S.product.rotate; } });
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
    if (/^fabrics\.\d+\.name$/.test(k)) $$('select[data-k$=".fabric"]').forEach((s) => {
      const i = +k.split('.')[1];
      const opt = s.querySelector(`option[value="${S.fabrics[i].id}"]`);
      if (opt) opt.textContent = S.fabrics[i].name;
    });
    recompute();
  });

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.id === 'fabricLib' && el.value !== '') {
      const f = fabricFrom(T.FABRIC_LIB[+el.value]);
      S.fabrics.push(f);
      el.value = '';
      renderFabrics(); renderPieces(); recompute(true);
      toast(`已添加面料「${f.name}」，在裁片清单里把裁片改到这一组即可`);
    }
    if (el.id === 'importFile' && el.files[0]) importBackup(el.files[0]);
    if (el.dataset && el.dataset.k && /^processes\.\d+\.mode$/.test(el.dataset.k)) renderProcs();
  });

  document.addEventListener('click', (e) => {
    const b = e.target.closest('button, a[data-tab]');
    if (!b) {
      if (!e.target.closest('.menu')) $$('.menu-list').forEach((m) => (m.hidden = true));
      return;
    }
    const d = b.dataset;
    if (d.type) { S.product.type = d.type; syncTemplate(S, true); renderTypes(); renderParams(); renderFabrics(); renderPieces(); renderAccs(); recompute(true); return; }
    if (b.parentElement && b.parentElement.dataset.seg) {
      setPath(S, b.parentElement.dataset.seg, d.v);
      $$('button', b.parentElement).forEach((x) => x.classList.toggle('on', x === b));
      if (b.parentElement.dataset.seg.startsWith('product.')) { syncTemplate(S, false); renderParams(); renderPieces(); }
      recompute(true);
      return;
    }
    if (d.tab) { e.preventDefault(); setTab(d.tab, true); return; }
    if (d.pack) { S.ui.packTab = d.pack; renderPack(); return; }
    if (d.unlock) { const p = S.pieces.find((x) => x.id === d.unlock); p.locked = false; syncTemplate(S, false); renderPieces(); recompute(true); return; }
    if (d.delPiece) { S.pieces = S.pieces.filter((x) => x.id !== d.delPiece); renderPieces(); recompute(true); return; }
    if (d.dupPiece) {
      const i = S.pieces.findIndex((x) => x.id === d.dupPiece);
      const c = Object.assign(clone(S.pieces[i]), { id: uid('pc'), tpl: null, locked: false, name: S.pieces[i].name + ' 副本' });
      S.pieces.splice(i + 1, 0, c); renderPieces(); recompute(true); return;
    }
    if (d.delFabric) {
      const first = S.fabrics.find((f) => f.id !== d.delFabric);
      S.pieces.forEach((p) => { if (p.fabric === d.delFabric) p.fabric = first.id; });
      S.fabrics = S.fabrics.filter((f) => f.id !== d.delFabric);
      renderFabrics(); renderPieces(); recompute(true); return;
    }
    if (d.delAcc) { S.accessories = S.accessories.filter((a) => a.id !== d.delAcc); renderAccs(); recompute(true); return; }
    if (d.accLib) { const a = T.ACC_LIB[+d.accLib]; S.accessories.push(Object.assign({ id: uid('a'), on: true }, a)); renderAccs(); recompute(true); return; }
    if (d.delProc) { S.processes = S.processes.filter((p) => p.id !== d.delProc); renderProcs(); recompute(true); return; }
    if (d.hint) { applyHint(d.hint); return; }
    if (d.lib) { libAction(d.lib, d.id); return; }
    switch (d.act) {
      case 'add-fabric':
        S.fabrics.push({ id: uid('f'), name: '新面料', width: 150, price: 10, gsm: 200, selvedge: 2, shrinkL: 0, shrinkW: 0, endLoss: 0 });
        renderFabrics(); renderPieces(); recompute(true); break;
      case 'add-piece':
        S.pieces.push({ id: uid('pc'), tpl: null, name: '自定义裁片', fabric: S.fabrics[0].id, l: 30, w: 20, seam: S.product.seam, qty: 1, rotate: S.product.rotate, shape: 'rect' });
        renderPieces(); recompute(true);
        setTimeout(() => { const el = $$('#pieces tbody tr:last-child input')[0]; el && el.select(); }, 0); break;
      case 'add-acc':
        S.accessories.push({ id: uid('a'), on: true, name: '新辅料', spec: '', price: 0.5, unit: '个', usage: 1, weight: 0 });
        renderAccs(); recompute(true); break;
      case 'add-proc':
        S.processes.push({ id: uid('p'), on: true, cat: '其他', name: '新工序', mode: 'unit', rate: 0.5, qty: 1, note: '' });
        renderProcs(); recompute(true); break;
      case 'reset-platform': delete S.market.params[S.market.platform]; renderPlatform(); recompute(true); break;
      case 'fx': fetchFx(); break;
      case 'ai-prompt': copy(aiPrompt(), '提示词已复制，粘贴到 Claude、Gemini 等 AI 即可'); break;
      case 'to-aside': setTab(S.ui.tab, true); break;
      case 'save': saveToLib(); break;
      case 'new': if (confirm('新建方案？当前方案如果没保存到方案库，会被覆盖。')) { S = defaults(); savedSnapshot = JSON.stringify(S); renderAll(); toast('已新建'); } break;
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
    }
  });

  function setTab(tab, scroll) {
    S.ui.tab = tab;
    $$('.aside-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    $$('.pane').forEach((p) => (p.hidden = p.dataset.pane !== tab));
    if (scroll) {
      const a = $('#aside');
      if (window.matchMedia('(max-width: 1080px)').matches) a.scrollIntoView({ behavior: 'smooth', block: 'start' });
      else a.scrollTop = 0;
    }
  }

  function applyHint(ref) {
    const [fid, idx] = ref.split(':');
    const F = R.fabrics.find((f) => f.id === fid);
    const h = F && F.hints[+idx];
    if (!h) return;
    S.pieces.forEach((p) => {
      if (p.fabric !== fid || pos(p.seam) !== h.seam) return;
      if (pos(p.w) === h.net) { p.w = r2(h.net - h.reduce); p.locked = !!p.tpl; }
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
    out('fxNote', '获取中…');
    try {
      const r = await fetch('https://open.er-api.com/v6/latest/USD', { cache: 'no-store' });
      const j = await r.json();
      const v = j && j.rates && j.rates.CNY;
      if (!v) throw new Error('无数据');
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
    const dims = t.fields.filter((f) => p[f[0]] != null).map((f) => `${f[1]} ${p[f[0]]}cm`).join('；');
    const H = (v) => ({ v, s: 1 }), M = (v) => ({ v: r2(v), s: 2 }), MB = (v) => ({ v: r2(v), s: 4 }), PC = (v) => ({ v, s: 3 });
    const today = new Date().toLocaleDateString('zh-CN');

    const cost = [
      [{ v: '成本核算表', s: 5 }], ['方案', S.name], ['款式', t.name], ['尺寸', dims], ['日期', today], [],
      [H('面料'), H('门幅 cm'), H('单价 元/米'), H('单件用布 米'), H('利用率'), H('成本 元')],
      ...R.fabrics.filter((f) => f.pieces).map((f) => [f.name, getFab(f.id).width, M(f.price), { v: Math.round(f.pack.perUnitM * 1000) / 1000 }, PC(f.pack.utilization), M(f.cost)]),
      [], [H('辅料'), H('规格'), H('单价'), H('单位'), H('用量'), H('小计')],
      ...S.accessories.filter((a) => a.on).map((a) => { const r = R.accRows[S.accessories.indexOf(a)]; return [a.name, a.spec, M(a.price), a.unit, r.usage, M(r.sub)]; }),
      [], [H('工序 / 费用'), H('阶段'), H('计价方式'), H('费率'), H('数量'), H('单件')],
      ...S.processes.filter((x) => x.on).map((x) => [x.name, x.cat, PR.PROC_MODES[x.mode].label, M(x.rate), x.mode === 'amort' ? pos(P.orderQty) : x.qty, M(R.procRows[S.processes.indexOf(x)].sub)]),
      [], [H('核价'), '', '', '', '', H('金额 元')],
      ['面料合计', '', '', '', '', M(c.fabricCost)], ['辅料合计', '', '', '', '', M(c.accCost)], ['加工人工合计', '', '', '', '', M(c.procCost)],
      ['基础成本', '', '', '', '', MB(c.base)], [`损耗 ${P.wasteRate}%（${P.wasteScope === 'material' ? '面料+辅料' : '全部'}）`, '', '', '', '', M(c.waste)],
      ['出厂总成本', '', '', '', '', MB(c.cost)], ['利润', '', '', '', '', M(c.profit)], ['未税利润价', '', '', '', '', MB(c.untaxed)],
      [`${P.plainRate}% 普票价`, c.formula.plain, '', '', '', MB(c.plain)],
      [`${P.vatRate}% 含税 + 运费价`, c.formula.vat, '', `运费 ${P.freight}`, '', MB(c.vat)],
      [`汇率 ${c.fx}`, '', '', '', '美元', ''],
      ['普票价 USD', '', '', '', '', M(c.usd.plain)], ['含税含运价 USD', '', '', '', '', M(c.usd.vat)],
    ];
    const pieces = [
      [H('裁片'), H('面料'), H('经向净长'), H('纬向净宽'), H('缝份'), H('数量'), H('下料长'), H('下料宽'), H('来源')],
      ...S.pieces.map((x) => [x.name, getFab(x.fabric).name, x.l, x.w, x.seam, x.qty, r2(pos(x.l) + 2 * pos(x.seam)), r2(pos(x.w) + 2 * pos(x.seam)), x.tpl ? (x.locked ? '模板·已手改' : '模板') : '自定义']),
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
      { name: '裁片明细', cols: [22, 22, 10, 10, 8, 8, 10, 10, 12], rows: pieces },
      { name: '跨境测算', cols: [28, 14, 10, 60], rows: mk },
    ]);
    U.download(`${S.name || '核价方案'}-${new Date().toISOString().slice(0, 10)}.xlsx`, blob);
    toast('已导出 Excel：成本核算表、对外报价单、裁片明细、跨境测算');
  }

  function quoteRows() {
    const c = R.cost, P = S.pricing, m = S.meta, t = T.TYPES[S.product.type], p = S.product.params[S.product.type];
    const dims = t.fields.filter((f) => ['L', 'W', 'H', 'D'].includes(f[0]) && p[f[0]] != null && !(S.product.type === 'square' && p.mode === 'flat' && f[0] === 'H'))
      .map((f) => `${f[1].replace(/（.*）/, '')} ${p[f[0]]}`).join(' × ') + ' cm';
    const rows = [
      ['报 价 单'], ['报价单号', m.quoteNo || ''], ['客户', m.customer || ''], ['日期', new Date().toLocaleDateString('zh-CN')], [],
      ['品名', S.name || t.name], ['款式', t.name], ['成品尺寸', dims],
      ['面料', S.fabrics.filter((f) => S.pieces.some((x) => x.fabric === f.id)).map((f) => f.name).join(' / ')],
      ['主要辅料', S.accessories.filter((a) => a.on).map((a) => a.name).join('、') || '—'],
      ['起订量', `${pos(P.orderQty)} 件`], [],
      [`单价（含 ${P.plainRate}% 普票）`, `¥${c.plain.toFixed(2)}` + (m.showUsd ? `　≈ US$${c.usd.plain.toFixed(2)}` : '')],
      [`单价（含 ${P.vatRate}% 专票及运费）`, `¥${c.vat.toFixed(2)}` + (m.showUsd ? `　≈ US$${c.usd.vat.toFixed(2)}` : '')],
      [], ['交期', m.leadTime || ''], ['付款方式', m.payment || ''], ['报价有效期', `${m.validDays} 天`],
    ];
    if (m.showUsd) rows.push(['汇率', `1 USD = ${c.fx} RMB（美元价仅供参考，以人民币结算价为准）`]);
    if (m.notes) rows.push(['备注', m.notes]);
    return rows;
  }

  /* ---------------- 打印 ---------------- */
  function printDoc(kind) {
    const c = R.cost, P = S.pricing;
    let h = '';
    if (kind === 'quote') {
      const rows = quoteRows();
      h = `<div class="doc"><h1>${esc(rows[0][0])}</h1><table>${rows.slice(1).map((r) => r.length ? `<tr><th>${esc(r[0])}</th><td>${esc(r[1] || '')}</td></tr>` : '<tr class="gap"><td colspan="2"></td></tr>').join('')}</table>
        <p class="sign">报价方（盖章）：＿＿＿＿＿＿＿　　　客户确认：＿＿＿＿＿＿＿</p></div>`;
    } else {
      const t = T.TYPES[S.product.type];
      h = `<div class="doc"><h1>成本核算表</h1><p>${esc(S.name)} · ${t.name} · ${new Date().toLocaleDateString('zh-CN')}</p>
        <h2>面料</h2><table><tr><th>面料</th><th>门幅</th><th>单价</th><th>单件用布</th><th>利用率</th><th>成本</th></tr>
        ${R.fabrics.filter((f) => f.pieces).map((f) => `<tr><td>${esc(f.name)}</td><td>${getFab(f.id).width}cm</td><td>${cny(f.price)}</td><td>${fmt(f.pack.perUnitM, 3)} 米</td><td>${pct(f.pack.utilization)}</td><td>${cny(f.cost)}</td></tr>`).join('')}</table>
        <h2>裁片</h2><table><tr><th>裁片</th><th>面料</th><th>净尺寸</th><th>缝份</th><th>数量</th><th>下料尺寸</th></tr>
        ${S.pieces.map((x) => `<tr><td>${esc(x.name)}</td><td>${esc(getFab(x.fabric).name)}</td><td>${x.l}×${x.w}</td><td>${x.seam}</td><td>${x.qty}</td><td>${cm(pos(x.l) + 2 * pos(x.seam))}×${cm(pos(x.w) + 2 * pos(x.seam))}</td></tr>`).join('')}</table>
        <div class="svgp">${$('#packSvg').innerHTML}</div>
        <h2>辅料</h2><table><tr><th>辅料</th><th>规格</th><th>单价</th><th>用量</th><th>小计</th></tr>
        ${S.accessories.filter((a) => a.on).map((a) => { const r = R.accRows[S.accessories.indexOf(a)]; return `<tr><td>${esc(a.name)}</td><td>${esc(a.spec)}</td><td>${cny(a.price)}/${a.unit}</td><td>${r.usage}</td><td>${cny(r.sub)}</td></tr>`; }).join('')}</table>
        <h2>工序</h2><table><tr><th>工序</th><th>计价</th><th>费率</th><th>单件</th></tr>
        ${S.processes.filter((x) => x.on).map((x) => `<tr><td>${esc(x.name)}</td><td>${PR.PROC_MODES[x.mode].label}</td><td>${x.rate}</td><td>${cny(R.procRows[S.processes.indexOf(x)].sub)}</td></tr>`).join('')}</table>
        <h2>核价</h2><table>
        ${[['面料', c.fabricCost], ['辅料', c.accCost], ['加工人工', c.procCost], ['基础成本', c.base], [`损耗 ${P.wasteRate}%`, c.waste], ['出厂总成本', c.cost], ['利润', c.profit], ['未税利润价', c.untaxed], [`${P.plainRate}% 普票价（${c.formula.plain}）`, c.plain], [`${P.vatRate}% 含税 + 运费价（${c.formula.vat}）`, c.vat]]
          .map((r) => `<tr><th>${esc(r[0])}</th><td>${cny(r[1])}</td></tr>`).join('')}
        <tr><th>美元（汇率 ${c.fx}）</th><td>普票 ${usd(c.usd.plain)} · 含税含运 ${usd(c.usd.vat)}</td></tr></table></div>`;
    }
    $('#print').innerHTML = h;
    document.body.classList.add('printing');
    const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => { window.print(); setTimeout(done, 1500); }, 60);
  }

  /* 窗口变化时重画排料图 */
  window.addEventListener('resize', debounce(() => R && renderPack(), 200));
  window.addEventListener('beforeunload', () => store.set(KEY_CUR, S));

  // 首次打开时让随尺寸辅料默认自动
  S.accessories.forEach((a) => { if (a.auto && a.autoOn == null) a.autoOn = true; });
  renderAll();
})();
