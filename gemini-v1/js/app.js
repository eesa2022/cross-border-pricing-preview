(function () {
  'use strict';

  const bootNotice = document.getElementById('jsBootNotice');
  if (bootNotice) bootNotice.style.display = 'none';

  const STORAGE_DRAFT_KEY = 'fabric_calc_cb_draft_v1';
  const STORAGE_SCHEMES_KEY = 'fabric_calc_cb_schemes_v1';
  const STORAGE_LLM_KEY = 'fabric_calc_cb_llm_cfg_v1';

  const TPL = window.FabricTemplates;
  const Packer = window.Packer2D;
  const Pricing = window.PricingEngine;
  const CB = window.CrossBorderEngine;
  const Exporter = window.Exporter;

  let uidCounter = Date.now();
  function nextId(prefix) {
    uidCounter += 1;
    return `${prefix}_${uidCounter.toString(36)}`;
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  // ---------------- Application State ----------------
  let state = createInitialState();
  let activeNestingFabricId = 'ALL'; // or specific fabricId
  let nestingZoom = (typeof window !== 'undefined' && window.innerWidth <= 768) ? 1.35 : 2.1;
  let hideDisabledProcesses = false;
  let quoteViewMode = 'external'; // 'external' | 'internal'
  let latestComputed = null;
  let customLlmOverride = null; // holds latest LLM result until parameters change
  let debounceTimer = null;

  function createBlankState() {
    const mainFabId = 'fab_main';
    const defaultParams = {
      L: 60,
      W: 45,
      H: 50,
      D: 80,
      defaultSeam: 1.5,
      defaultRotate: true,
      squareMode: 'box',
      bagBody: true,
      bagBodyMode: 'split',
      bagLining: false,
      bagPocket: false,
      bagHandle: true,
      bagZipperTop: false,
      handleLen: 58,
      handleWidth: 8,
      hemAllowance: 4,
      drawstringChannel: false
    };
    const tplRes = TPL.generateTemplatePieces('rect_cover', defaultParams, mainFabId, null);

    return {
      schemeName: '新建产品核价方案',
      styleId: 'rect_cover',
      params: defaultParams,
      fabrics: [
        { id: mainFabId, name: '600D 防水牛津布', rollWidth: 150, pricePerMeter: 13.5, gsm: 360, color: TPL.FABRIC_COLORS[0] }
      ],
      pieces: tplRes.pieces,
      accessories: TPL.getDefaultAccessories(),
      processes: TPL.getDefaultProcesses(),
      pricingConfig: {
        wastageRate: 3,
        wastageScope: 'all_base',
        profitMode: 'percent',
        profitValue: 18,
        shippingPerUnit: 1.2,
        taxFormulaMode: 'multiply',
        shippingInTaxBase: true,
        plainTaxRate: 1,
        vatTaxRate: 10,
        usdRate: 7.20
      },
      crossBorder: {
        url: '',
        platform: 'amazon_us',
        competitorPriceUsd: 26.99,
        packageWeightG: 0,
        sellingPoints: '防水耐磨牛津布、双针加固车缝、轻便易收纳',
        adRatePercent: 12
      }
    };
  }

  function hydrateDemoToState(demoState) {
    const cloned = deepClone(demoState);
    const mainFab = cloned.fabrics[0] ? cloned.fabrics[0].id : 'fab_main';
    const linFabObj = cloned.fabrics.find(f => f.id === 'fab_lining' || f.name.includes('里布'));
    const tpl = TPL.generateTemplatePieces(cloned.styleId, cloned.params, mainFab, linFabObj ? linFabObj.id : null);
    const customList = Array.isArray(cloned.customPieces) ? cloned.customPieces : [];
    cloned.pieces = Array.isArray(cloned.pieces) && cloned.pieces.length > 0
      ? cloned.pieces
      : tpl.pieces.concat(customList);
    delete cloned.customPieces;
    return cloned;
  }

  function createInitialState() {
    try {
      const savedDraft = localStorage.getItem(STORAGE_DRAFT_KEY);
      if (savedDraft) {
        const parsed = JSON.parse(savedDraft);
        if (parsed && parsed.styleId && Array.isArray(parsed.fabrics) && Array.isArray(parsed.pieces)) {
          return parsed;
        }
      }
    } catch (_) {
      // ignore storage errors
    }
    const demos = TPL.getPresetDemoSchemes();
    return hydrateDemoToState(demos[0].state);
  }

  function saveDraft() {
    try {
      localStorage.setItem(STORAGE_DRAFT_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function loadSavedSchemes() {
    try {
      const raw = localStorage.getItem(STORAGE_SCHEMES_KEY);
      const userSchemes = raw ? JSON.parse(raw) : [];
      return Array.isArray(userSchemes) ? userSchemes : [];
    } catch (_) {
      return [];
    }
  }

  function saveUserSchemesList(list) {
    try {
      localStorage.setItem(STORAGE_SCHEMES_KEY, JSON.stringify(list));
    } catch (_) {}
    updateSchemeCountBadge();
  }

  function updateSchemeCountBadge() {
    const total = loadSavedSchemes().length + TPL.getPresetDemoSchemes().length;
    const badge = document.getElementById('schemeCountBadge');
    if (badge) badge.textContent = String(total);
  }

  function showToast(msg) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 2800);
  }

  // ---------------- Sync Template Pieces from Module 01 ----------------
  function syncTemplatePiecesFromParams() {
    const mainFabId = state.fabrics[0] ? state.fabrics[0].id : 'fab_main';
    let linFab = state.fabrics.find(f => f.id === 'fab_lining' || f.name.includes('里布') || f.name.includes('内衬'));

    // 若勾选了加里布且尚无里布分组，自动创建里布面料分组
    if (state.styleId === 'bag' && state.params.bagLining && !linFab) {
      linFab = {
        id: 'fab_lining',
        name: '210D 加密涤纶里布',
        rollWidth: 150,
        pricePerMeter: 5.8,
        gsm: 115,
        color: TPL.FABRIC_COLORS[1]
      };
      state.fabrics.push(linFab);
      renderFabricList();
      showToast('已自动创建「里布」独立算料分组');
    }

    const { pieces: tplPieces } = TPL.generateTemplatePieces(
      state.styleId,
      state.params,
      mainFabId,
      linFab ? linFab.id : mainFabId
    );

    const customPieces = state.pieces.filter(p => !p.isTemplate);
    state.pieces = tplPieces.concat(customPieces);
  }

  function getDimensionText() {
    const p = state.params;
    const st = state.styleId;
    if (st === 'square_cover') {
      return p.squareMode === 'flat' ? `平面边长 ${p.L}×${p.L}cm` : `边长 ${p.L}×${p.L}×高${p.H}cm`;
    }
    if (st === 'round_cover') {
      return `直径 Ø${p.D}×高${p.H}cm`;
    }
    return `长${p.L}×宽${p.W}×高${p.H}cm`;
  }

  function getStyleName(styleId) {
    const found = TPL.STYLE_DEFS.find(s => s.id === styleId);
    return found ? found.name : '自定义款式';
  }

  // ---------------- Structural Renderers ----------------
  function renderStyleGrid() {
    const grid = document.getElementById('styleGrid');
    grid.innerHTML = TPL.STYLE_DEFS.map(s => `
      <div class="style-card ${state.styleId === s.id ? 'active' : ''}" data-style-id="${s.id}" title="${s.desc}">
        <div class="style-icon">${s.icon}</div>
        <div class="style-name">${s.name}</div>
      </div>
    `).join('');

    grid.querySelectorAll('.style-card').forEach(card => {
      card.addEventListener('click', () => {
        const nextStyle = card.getAttribute('data-style-id');
        if (nextStyle === state.styleId) return;
        state.styleId = nextStyle;
        customLlmOverride = null;
        renderStyleGrid();
        renderTemplateParams();
        syncTemplatePiecesFromParams();
        renderPiecesTable();
        recomputeAndUpdateOutputs();
      });
    });
  }

  function renderTemplateParams() {
    const box = document.getElementById('templateParamsContainer');
    const p = state.params;
    const st = state.styleId;

    let fieldsHtml = '<div class="param-row">';

    if (st === 'square_cover') {
      fieldsHtml += `
        <div class="field">
          <label>罩体模式切换</label>
          <div class="seg-control">
            <button type="button" class="seg-btn ${p.squareMode === 'flat' ? 'active' : ''}" data-sq-mode="flat">平面盖布 (1片)</button>
            <button type="button" class="seg-btn ${p.squareMode !== 'flat' ? 'active' : ''}" data-sq-mode="box">立体方罩 (5片)</button>
          </div>
        </div>
        <div class="field">
          <label>正方形边长 L</label>
          <div class="input-affix"><input type="number" data-param="L" value="${p.L}" min="1" step="1"/><span class="unit">cm</span></div>
        </div>
        ${p.squareMode !== 'flat' ? `
        <div class="field">
          <label>立体高度 H</label>
          <div class="input-affix"><input type="number" data-param="H" value="${p.H}" min="1" step="1"/><span class="unit">cm</span></div>
        </div>` : ''}
      `;
    } else if (st === 'round_cover') {
      fieldsHtml += `
        <div class="field">
          <label>圆形直径 D</label>
          <div class="input-affix"><input type="number" data-param="D" value="${p.D}" min="1" step="1"/><span class="unit">cm</span></div>
        </div>
        <div class="field">
          <label>罩体高度 H</label>
          <div class="input-affix"><input type="number" data-param="H" value="${p.H}" min="1" step="1"/><span class="unit">cm</span></div>
        </div>
      `;
    } else {
      const hLabel = st === 'cushion' ? '厚度 H' : '高度 H';
      fieldsHtml += `
        <div class="field">
          <label>长度 L</label>
          <div class="input-affix"><input type="number" data-param="L" value="${p.L}" min="1" step="1"/><span class="unit">cm</span></div>
        </div>
        <div class="field">
          <label>宽度/底宽 W</label>
          <div class="input-affix"><input type="number" data-param="W" value="${p.W}" min="0" step="1"/><span class="unit">cm</span></div>
        </div>
        <div class="field">
          <label>${hLabel}</label>
          <div class="input-affix"><input type="number" data-param="H" value="${p.H}" min="1" step="1"/><span class="unit">cm</span></div>
        </div>
      `;
    }

    fieldsHtml += `
      <div class="field">
        <label>默认单边缝份</label>
        <div class="input-affix"><input type="number" data-param="defaultSeam" value="${p.defaultSeam}" min="0" max="15" step="0.2"/><span class="unit">cm</span></div>
      </div>
      <div class="field">
        <label>默认允许90°旋转</label>
        <div class="seg-control">
          <button type="button" class="seg-btn ${p.defaultRotate !== false ? 'active' : ''}" data-def-rot="1">纯色省料</button>
          <button type="button" class="seg-btn ${p.defaultRotate === false ? 'active' : ''}" data-def-rot="0">锁经纬向</button>
        </div>
      </div>
    </div>`;

    // 结构开关扩展区（包/手提袋 & 收纳袋）
    if (st === 'bag') {
      fieldsHtml += `
        <div class="switch-grid">
          <label class="check-pill">
            <input type="checkbox" data-bag-chk="bagBody" ${p.bagBody !== false ? 'checked' : ''} />
            <span>主体大身 (${p.bagBodyMode === 'fold' ? '一体折底' : '分片拼接'})</span>
          </label>
          <div style="display:flex;align-items:center;gap:6px;">
            <span style="font-size:11.5px;color:#64748b;">大身结构:</span>
            <div class="seg-control">
              <button type="button" class="seg-btn ${p.bagBodyMode !== 'fold' ? 'active' : ''}" data-bag-mode="split">拼接式</button>
              <button type="button" class="seg-btn ${p.bagBodyMode === 'fold' ? 'active' : ''}" data-bag-mode="fold">一体折底</button>
            </div>
          </div>
          <label class="check-pill">
            <input type="checkbox" data-bag-chk="bagLining" ${p.bagLining ? 'checked' : ''} />
            <span>加里布 / 内衬 (自动建里布组)</span>
          </label>
          <label class="check-pill">
            <input type="checkbox" data-bag-chk="bagPocket" ${p.bagPocket ? 'checked' : ''} />
            <span>外贴袋 + 内插袋</span>
          </label>
          <label class="check-pill">
            <input type="checkbox" data-bag-chk="bagHandle" ${p.bagHandle ? 'checked' : ''} />
            <span>本布提手 + 侧挂耳</span>
          </label>
          <label class="check-pill">
            <input type="checkbox" data-bag-chk="bagZipperTop" ${p.bagZipperTop ? 'checked' : ''} />
            <span>拉链顶盖 / 拉链贴边</span>
          </label>
        </div>
      `;
      if (p.bagHandle) {
        fieldsHtml += `
          <div class="param-row" style="padding-top:4px;">
            <div class="field">
              <label>本布提手净长</label>
              <div class="input-affix"><input type="number" data-param="handleLen" value="${p.handleLen || 58}" min="15" step="1"/><span class="unit">cm</span></div>
            </div>
            <div class="field">
              <label>本布提手展开净宽</label>
              <div class="input-affix"><input type="number" data-param="handleWidth" value="${p.handleWidth || 8}" min="2" step="0.5"/><span class="unit">cm</span></div>
            </div>
          </div>
        `;
      }
    } else if (st === 'storage_bag') {
      fieldsHtml += `
        <div class="switch-grid">
          <div class="field">
            <label>袋口抽绳/折边预留高度</label>
            <div class="input-affix"><input type="number" data-param="hemAllowance" value="${p.hemAllowance ?? 4}" min="0" step="0.5"/><span class="unit">cm</span></div>
          </div>
          <label class="check-pill" style="align-self:end;">
            <input type="checkbox" data-bag-chk="drawstringChannel" ${p.drawstringChannel ? 'checked' : ''} />
            <span>外加独立束口抽绳贴条 (2片)</span>
          </label>
        </div>
      `;
    }

    box.innerHTML = fieldsHtml;

    // 绑定数值输入：不重绘本参数盒，只同步模板裁片表与右侧结果（保持输入框焦点！）
    box.querySelectorAll('input[data-param]').forEach(inp => {
      inp.addEventListener('input', () => {
        const key = inp.getAttribute('data-param');
        state.params[key] = Number(inp.value) || 0;
        customLlmOverride = null;
        updateSchematicPreview();
        syncTemplatePiecesFromParams();
        renderPiecesTable();
        scheduleRecompute();
      });
    });

    box.querySelectorAll('[data-sq-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.params.squareMode = btn.getAttribute('data-sq-mode');
        renderTemplateParams();
        syncTemplatePiecesFromParams();
        renderPiecesTable();
        recomputeAndUpdateOutputs();
      });
    });

    box.querySelectorAll('[data-def-rot]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.params.defaultRotate = btn.getAttribute('data-def-rot') === '1';
        renderTemplateParams();
        syncTemplatePiecesFromParams();
        renderPiecesTable();
        recomputeAndUpdateOutputs();
      });
    });

    box.querySelectorAll('[data-bag-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.params.bagBodyMode = btn.getAttribute('data-bag-mode');
        renderTemplateParams();
        syncTemplatePiecesFromParams();
        renderPiecesTable();
        recomputeAndUpdateOutputs();
      });
    });

    box.querySelectorAll('input[data-bag-chk]').forEach(chk => {
      chk.addEventListener('change', () => {
        const key = chk.getAttribute('data-bag-chk');
        state.params[key] = chk.checked;
        renderTemplateParams();
        syncTemplatePiecesFromParams();
        renderPiecesTable();
        recomputeAndUpdateOutputs();
      });
    });

    updateSchematicPreview();
  }

  function updateSchematicPreview() {
    const svgWrap = document.getElementById('schematicSvgWrap');
    const caption = document.getElementById('schematicCaption');
    if (svgWrap) {
      svgWrap.innerHTML = TPL.renderStyleSchematicSVG(state.styleId, state.params);
    }
    if (caption) {
      caption.textContent = `${getStyleName(state.styleId)} · ${getDimensionText()}`;
    }
  }

  // ---------------- Module 02: Fabrics & Cut Pieces ----------------
  function renderFabricList() {
    const container = document.getElementById('fabricListContainer');
    container.innerHTML = state.fabrics.map((fab, idx) => {
      const color = fab.color || TPL.FABRIC_COLORS[idx % TPL.FABRIC_COLORS.length];
      fab.color = color;
      return `
        <div class="fabric-item" style="border-left-color:${color};" data-fab-id="${fab.id}">
          <div class="fabric-item-top">
            <span class="color-dot" style="background:${color};width:10px;height:10px;flex-shrink:0;"></span>
            <input type="text" class="std-input" data-fab-field="name" value="${escapeAttr(fab.name)}" placeholder="面料名称" style="padding:3px 7px;font-size:12.5px;" />
            ${state.fabrics.length > 1 ? `<button type="button" class="btn btn-danger-ghost btn-sm" data-del-fab="${fab.id}" title="删除该面料组">✕</button>` : ''}
          </div>
          <div class="fabric-fields">
            <div class="field">
              <label>门幅宽度</label>
              <div class="input-affix">
                <input type="number" data-fab-field="rollWidth" value="${fab.rollWidth}" min="20" max="500" step="1" />
                <span class="unit">cm</span>
              </div>
            </div>
            <div class="field">
              <label>面料单价</label>
              <div class="input-affix">
                <input type="number" data-fab-field="pricePerMeter" value="${fab.pricePerMeter}" min="0" step="0.1" />
                <span class="unit">元/米</span>
              </div>
            </div>
            <div class="field">
              <label>克重 (选填)</label>
              <div class="input-affix">
                <input type="number" data-fab-field="gsm" value="${fab.gsm || ''}" min="0" step="5" placeholder="选填" />
                <span class="unit">g/㎡</span>
              </div>
            </div>
          </div>
        </div>
      `;
    }).join('');

    container.querySelectorAll('.fabric-item').forEach(card => {
      const fabId = card.getAttribute('data-fab-id');
      const fabObj = state.fabrics.find(f => f.id === fabId);
      if (!fabObj) return;

      card.querySelectorAll('input[data-fab-field]').forEach(inp => {
        inp.addEventListener('input', () => {
          const field = inp.getAttribute('data-fab-field');
          if (field === 'name') {
            fabObj.name = inp.value;
            // 原地同步裁片表下拉菜单中的面料名称文本，不失焦
            document.querySelectorAll(`#piecesTableBody select option[value="${fabId}"]`).forEach(opt => {
              opt.textContent = fabObj.name || '未命名面料';
            });
          } else {
            fabObj[field] = Number(inp.value) || 0;
          }
          customLlmOverride = null;
          scheduleRecompute();
        });
      });
    });

    container.querySelectorAll('[data-del-fab]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (state.fabrics.length <= 1) return;
        const delId = btn.getAttribute('data-del-fab');
        state.fabrics = state.fabrics.filter(f => f.id !== delId);
        const fallbackId = state.fabrics[0].id;
        state.pieces.forEach(p => {
          if (p.fabricId === delId) p.fabricId = fallbackId;
        });
        if (activeNestingFabricId === delId) activeNestingFabricId = 'ALL';
        renderFabricList();
        renderPiecesTable();
        recomputeAndUpdateOutputs();
      });
    });
  }

  function renderPiecesTable() {
    const tbody = document.getElementById('piecesTableBody');
    const fabricOptionsHtml = (selectedId) => state.fabrics.map(f =>
      `<option value="${f.id}" ${f.id === selectedId ? 'selected' : ''}>${escapeHtml(f.name)}</option>`
    ).join('');

    tbody.innerHTML = state.pieces.map(p => {
      const cutL = round1(Number(p.netL) + 2 * Number(p.seam));
      const cutW = round1(Number(p.netW) + 2 * Number(p.seam));
      return `
        <tr data-piece-id="${p.id}">
          <td class="m-cell-full" data-label="裁片名称">
            <div style="display:flex;align-items:center;gap:4px;width:100%;">
              <input type="text" class="table-input" data-p-field="name" value="${escapeAttr(p.name)}" />
              ${!p.isTemplate ? `<span style="font-size:10px;background:#ede9fe;color:#6d28d9;padding:1px 5px;border-radius:3px;white-space:nowrap;">自定义</span>` : ''}
            </div>
          </td>
          <td class="m-cell-full" data-label="所属面料">
            <select class="std-select" data-p-field="fabricId" style="width:100%;padding:3px 6px;font-size:12px;">
              ${fabricOptionsHtml(p.fabricId)}
            </select>
          </td>
          <td class="m-cell-full" data-label="净尺寸 长×宽 (cm)">
            <div class="dim-pair">
              <input type="number" class="table-num num" data-p-field="netL" value="${p.netL}" min="0.5" step="0.5" style="width:62px;" />
              <span style="color:#94a3b8;">×</span>
              <input type="number" class="table-num num" data-p-field="netW" value="${p.netW}" min="0.5" step="0.5" style="width:62px;" />
            </div>
          </td>
          <td data-label="单边缝份(cm)">
            <input type="number" class="table-num num" data-p-field="seam" value="${p.seam}" min="0" max="20" step="0.1" style="width:64px;" />
          </td>
          <td data-label="下料毛寸(cm)">
            <span class="gross-badge num" data-gross-cell="${p.id}">${cutL} × ${cutW}</span>
          </td>
          <td data-label="数量(片)">
            <input type="number" class="table-num num" data-p-field="qty" value="${p.qty}" min="0" max="500" step="1" style="width:58px;" />
          </td>
          <td data-label="允许90°旋转" style="text-align:center;">
            <input type="checkbox" data-p-field="allowRotate" ${p.allowRotate ? 'checked' : ''} style="width:18px;height:18px;accent-color:#2563eb;cursor:pointer;" />
          </td>
          <td class="m-cell-full m-cell-actions" data-label="裁片操作" style="text-align:center;white-space:nowrap;">
            <button type="button" class="btn btn-danger-ghost btn-sm" data-dup-piece="${p.id}" title="复制此行">⧉</button>
            <button type="button" class="btn btn-danger-ghost btn-sm" data-del-piece="${p.id}" title="删除此裁片">✕</button>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('tr[data-piece-id]').forEach(tr => {
      const pid = tr.getAttribute('data-piece-id');
      const piece = state.pieces.find(x => x.id === pid);
      if (!piece) return;

      tr.querySelectorAll('[data-p-field]').forEach(ctrl => {
        const field = ctrl.getAttribute('data-p-field');
        const evtName = (ctrl.tagName === 'SELECT' || ctrl.type === 'checkbox') ? 'change' : 'input';
        ctrl.addEventListener(evtName, () => {
          if (field === 'allowRotate') {
            piece.allowRotate = ctrl.checked;
          } else if (field === 'name' || field === 'fabricId') {
            piece[field] = ctrl.value;
          } else {
            piece[field] = Number(ctrl.value) || 0;
          }
          // 原地更新下料毛寸标签
          const grossEl = tr.querySelector(`[data-gross-cell="${pid}"]`);
          if (grossEl) {
            const cL = round1(Number(piece.netL) + 2 * Number(piece.seam));
            const cW = round1(Number(piece.netW) + 2 * Number(piece.seam));
            grossEl.textContent = `${cL} × ${cW}`;
          }
          customLlmOverride = null;
          scheduleRecompute();
        });
      });
    });

    tbody.querySelectorAll('[data-del-piece]').forEach(btn => {
      btn.addEventListener('click', () => {
        const pid = btn.getAttribute('data-del-piece');
        state.pieces = state.pieces.filter(p => p.id !== pid);
        renderPiecesTable();
        recomputeAndUpdateOutputs();
      });
    });

    tbody.querySelectorAll('[data-dup-piece]').forEach(btn => {
      btn.addEventListener('click', () => {
        const pid = btn.getAttribute('data-dup-piece');
        const orig = state.pieces.find(p => p.id === pid);
        if (!orig) return;
        const copy = Object.assign({}, orig, {
          id: nextId('cust_p'),
          name: orig.name + ' (副本)',
          isTemplate: false
        });
        state.pieces.push(copy);
        renderPiecesTable();
        recomputeAndUpdateOutputs();
      });
    });
  }

  // ---------------- Module 03: Accessories ----------------
  function renderAccessoriesTable() {
    const tbody = document.getElementById('accessoriesTableBody');
    tbody.innerHTML = state.accessories.map(acc => {
      const sub = acc.enabled ? (Number(acc.price || 0) * Number(acc.usage || 0)).toFixed(2) : '0.00';
      return `
        <tr data-acc-id="${acc.id}" class="${acc.enabled ? '' : 'row-disabled'}">
          <td data-label="启用" style="text-align:center;">
            <input type="checkbox" data-acc-field="enabled" ${acc.enabled ? 'checked' : ''} style="width:16px;height:16px;accent-color:#2563eb;cursor:pointer;" />
          </td>
          <td class="m-cell-title" data-label="辅料名称"><input type="text" class="table-input" data-acc-field="name" value="${escapeAttr(acc.name)}" /></td>
          <td class="m-cell-full" data-label="规格说明"><input type="text" class="table-input" data-acc-field="spec" value="${escapeAttr(acc.spec || '')}" placeholder="规格说明" /></td>
          <td data-label="单价(元)"><input type="number" class="table-num num" data-acc-field="price" value="${acc.price}" min="0" step="0.05" /></td>
          <td data-label="单位">
            <select class="std-select" data-acc-field="unit" style="padding:3px 5px;font-size:12px;">
              ${['米', '条', '个', '套', '张', '片', '对'].map(u => `<option value="${u}" ${acc.unit === u ? 'selected' : ''}>${u}</option>`).join('')}
            </select>
          </td>
          <td data-label="单件用量"><input type="number" class="table-num num" data-acc-field="usage" value="${acc.usage}" min="0" step="0.1" /></td>
          <td data-label="克重(g)"><input type="number" class="table-num num" data-acc-field="weightG" value="${acc.weightG || 0}" min="0" step="1" style="width:58px;" /></td>
          <td data-label="小计" style="text-align:right;font-weight:700;" class="num" data-acc-sub="${acc.id}">¥${sub}</td>
          <td class="m-cell-actions" data-label="删除" style="text-align:center;">
            <button type="button" class="btn btn-danger-ghost btn-sm" data-del-acc="${acc.id}">✕</button>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('tr[data-acc-id]').forEach(tr => {
      const aid = tr.getAttribute('data-acc-id');
      const acc = state.accessories.find(a => a.id === aid);
      if (!acc) return;

      tr.querySelectorAll('[data-acc-field]').forEach(ctrl => {
        const field = ctrl.getAttribute('data-acc-field');
        const evt = (ctrl.tagName === 'SELECT' || ctrl.type === 'checkbox') ? 'change' : 'input';
        ctrl.addEventListener(evt, () => {
          if (field === 'enabled') {
            acc.enabled = ctrl.checked;
            tr.classList.toggle('row-disabled', !acc.enabled);
          } else if (field === 'name' || field === 'spec' || field === 'unit') {
            acc[field] = ctrl.value;
          } else {
            acc[field] = Number(ctrl.value) || 0;
          }
          const subCell = tr.querySelector(`[data-acc-sub="${aid}"]`);
          if (subCell) {
            const val = acc.enabled ? (Number(acc.price || 0) * Number(acc.usage || 0)).toFixed(2) : '0.00';
            subCell.textContent = `¥${val}`;
          }
          customLlmOverride = null;
          scheduleRecompute();
        });
      });
    });

    tbody.querySelectorAll('[data-del-acc]').forEach(btn => {
      btn.addEventListener('click', () => {
        const aid = btn.getAttribute('data-del-acc');
        state.accessories = state.accessories.filter(a => a.id !== aid);
        renderAccessoriesTable();
        recomputeAndUpdateOutputs();
      });
    });
  }

  // ---------------- Module 04: Processes & Labor ----------------
  function renderProcessesTable() {
    const tbody = document.getElementById('processesTableBody');
    const totalPieces = latestComputed ? latestComputed.packingSummary.totalCutPiecesCount : state.pieces.reduce((s, p) => s + (Number(p.qty) || 0), 0);

    const visibleList = hideDisabledProcesses
      ? state.processes.filter(p => p.enabled)
      : state.processes;

    tbody.innerHTML = visibleList.map(proc => {
      let paramInputsHtml = '';
      if (proc.mode === 'per_unit') {
        paramInputsHtml = `<div class="dim-pair"><input type="number" class="table-num num" data-pr-field="rate" value="${proc.rate}" min="0" step="0.1" /><span style="font-size:11.5px;color:#64748b;">元/件</span></div>`;
      } else if (proc.mode === 'per_piece') {
        paramInputsHtml = `<div class="dim-pair"><input type="number" class="table-num num" data-pr-field="rate" value="${proc.rate}" min="0" step="0.05" /><span style="font-size:11.5px;color:#64748b;">元/片 × <b data-live-piece-cnt>${totalPieces}</b>片</span></div>`;
      } else if (proc.mode === 'hourly') {
        paramInputsHtml = `<div class="dim-pair"><input type="number" class="table-num num" data-pr-field="qty" value="${proc.qty || 10}" min="0" step="0.5" style="width:52px;" /><span style="font-size:11px;color:#64748b;">分 × 时薪</span><input type="number" class="table-num num" data-pr-field="rate" value="${proc.rate}" min="0" step="1" style="width:52px;" /></div>`;
      } else if (proc.mode === 'per_spot') {
        paramInputsHtml = `<div class="dim-pair"><input type="number" class="table-num num" data-pr-field="rate" value="${proc.rate}" min="0" step="0.05" style="width:54px;" /><span style="font-size:11px;color:#64748b;">元/处 ×</span><input type="number" class="table-num num" data-pr-field="qty" value="${proc.qty || 1}" min="0" step="1" style="width:48px;" /><span style="font-size:11px;color:#64748b;">处</span></div>`;
      } else if (proc.mode === 'amortized') {
        paramInputsHtml = `<div class="dim-pair"><span style="font-size:11px;color:#64748b;">总¥</span><input type="number" class="table-num num" data-pr-field="rate" value="${proc.rate}" min="0" step="10" style="width:60px;" /><span style="font-size:11px;color:#64748b;">÷</span><input type="number" class="table-num num" data-pr-field="qty" value="${proc.qty || 500}" min="1" step="50" style="width:58px;" /><span style="font-size:11px;color:#64748b;">件</span></div>`;
      }

      return `
        <tr data-proc-id="${proc.id}" class="${proc.enabled ? '' : 'row-disabled'}">
          <td data-label="启用" style="text-align:center;">
            <input type="checkbox" data-pr-field="enabled" ${proc.enabled ? 'checked' : ''} style="width:16px;height:16px;accent-color:#2563eb;cursor:pointer;" />
          </td>
          <td data-label="分类"><input type="text" class="table-input" data-pr-field="category" value="${escapeAttr(proc.category || '自定义')}" style="font-size:11.5px;font-weight:600;color:#475569;" /></td>
          <td data-label="工序名称"><input type="text" class="table-input" data-pr-field="name" value="${escapeAttr(proc.name)}" style="font-weight:600;" /></td>
          <td data-label="计价方式">
            <select class="std-select" data-pr-field="mode" style="width:100%;padding:3px 5px;font-size:11.5px;">
              <option value="per_unit" ${proc.mode === 'per_unit' ? 'selected' : ''}>按件计费 (元/件)</option>
              <option value="per_piece" ${proc.mode === 'per_piece' ? 'selected' : ''}>按裁片计 (元/片)</option>
              <option value="hourly" ${proc.mode === 'hourly' ? 'selected' : ''}>按工时 (分钟×时薪)</option>
              <option value="per_spot" ${proc.mode === 'per_spot' ? 'selected' : ''}>按部位 (元/处×处)</option>
              <option value="amortized" ${proc.mode === 'amortized' ? 'selected' : ''}>总费÷订单量分摊</option>
            </select>
          </td>
          <td class="m-cell-full" data-label="计费参数">${paramInputsHtml}</td>
          <td class="m-cell-full" data-label="备注说明"><input type="text" class="table-input" data-pr-field="note" value="${escapeAttr(proc.note || '')}" placeholder="工序说明" style="color:#64748b;font-size:12px;" /></td>
          <td data-label="单件小计" style="text-align:right;font-weight:700;" class="num" data-proc-sub="${proc.id}">¥0.00</td>
          <td class="m-cell-actions" data-label="删除" style="text-align:center;">
            <button type="button" class="btn btn-danger-ghost btn-sm" data-del-proc="${proc.id}">✕</button>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('tr[data-proc-id]').forEach(tr => {
      const prid = tr.getAttribute('data-proc-id');
      const proc = state.processes.find(p => p.id === prid);
      if (!proc) return;

      tr.querySelectorAll('[data-pr-field]').forEach(ctrl => {
        const field = ctrl.getAttribute('data-pr-field');
        const evt = (ctrl.tagName === 'SELECT' || ctrl.type === 'checkbox') ? 'change' : 'input';
        ctrl.addEventListener(evt, () => {
          if (field === 'enabled') {
            proc.enabled = ctrl.checked;
            if (hideDisabledProcesses) {
              renderProcessesTable();
            } else {
              tr.classList.toggle('row-disabled', !proc.enabled);
            }
          } else if (field === 'mode') {
            proc.mode = ctrl.value;
            if (proc.mode === 'hourly' && (!proc.qty || proc.qty < 2)) {
              proc.qty = 10;
              proc.rate = 26;
            } else if (proc.mode === 'amortized' && (!proc.qty || proc.qty < 10)) {
              proc.rate = 500;
              proc.qty = 1000;
            }
            renderProcessesTable();
          } else if (field === 'name' || field === 'category' || field === 'note') {
            proc[field] = ctrl.value;
          } else {
            proc[field] = Number(ctrl.value) || 0;
          }
          customLlmOverride = null;
          scheduleRecompute();
        });
      });
    });

    tbody.querySelectorAll('[data-del-proc]').forEach(btn => {
      btn.addEventListener('click', () => {
        const prid = btn.getAttribute('data-del-proc');
        state.processes = state.processes.filter(p => p.id !== prid);
        renderProcessesTable();
        recomputeAndUpdateOutputs();
      });
    });
  }

  // ---------------- Core Real-Time Computation & Non-Focus-Stealing Output Sync ----------------
  function scheduleRecompute() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      recomputeAndUpdateOutputs();
    }, 55);
  }

  function recomputeAndUpdateOutputs() {
    // 1. 执行多面料分组 2D 排料
    const packingSummary = Packer.packAllFabrics(state.fabrics, state.pieces);

    // 2. 辅料与细化工序核算
    const accessoriesResult = Pricing.computeAccessories(state.accessories);
    const processesResult = Pricing.computeProcesses(state.processes, packingSummary.totalCutPiecesCount);

    // 3. 模块 05 全链路成本税费与美元换算
    const pricingSummary = Pricing.computePricingSummary(
      packingSummary.totalFabricCost,
      accessoriesResult.totalAccessoryCost,
      processesResult.totalProcessCost,
      state.pricingConfig
    );

    const estimatedProductWeightG = packingSummary.totalFabricNetWeightG + accessoriesResult.totalAccessoryWeightG;

    // 4. 模块 06 跨境核价选品评估
    const cbBaseEval = CB.evaluateCrossBorder({
      styleId: state.styleId,
      styleName: getStyleName(state.styleId),
      params: state.params,
      packingSummary,
      pricingSummary,
      estimatedProductWeightG,
      cbInput: state.crossBorder
    });

    const cbEvaluation = customLlmOverride
      ? Object.assign({}, cbBaseEval, {
          source: 'llm',
          llmModel: customLlmOverride.llmModel,
          totalScore: customLlmOverride.totalScore,
          verdictLabel: customLlmOverride.verdictLabel,
          verdictClass: customLlmOverride.verdictClass,
          suggestions: customLlmOverride.suggestions,
          actionSummary: customLlmOverride.actionSummary
        })
      : cbBaseEval;

    latestComputed = {
      packingSummary,
      accessoriesResult,
      processesResult,
      pricingSummary,
      estimatedProductWeightG,
      cbEvaluation
    };

    // 更新裁片统计与工序每行小计（不重建 input DOM）
    document.getElementById('pieceSummaryText').textContent =
      `共 ${state.pieces.length} 项裁片组，合计下料 ${packingSummary.totalCutPiecesCount} 片`;

    document.querySelectorAll('[data-live-piece-cnt]').forEach(el => {
      el.textContent = String(packingSummary.totalCutPiecesCount);
    });

    processesResult.items.forEach(pr => {
      const cell = document.querySelector(`[data-proc-sub="${pr.id}"]`);
      if (cell) cell.textContent = `¥${pr.subtotal.toFixed(2)}`;
    });

    document.getElementById('accessoryHeaderTotal').textContent =
      `辅料合计：¥${accessoriesResult.totalAccessoryCost.toFixed(2)}`;
    document.getElementById('processHeaderTotal').textContent =
      `加工人工合计：¥${processesResult.totalProcessCost.toFixed(2)}`;

    // 更新 2D 排料面板
    renderNestingOutputs(packingSummary);

    // 更新右侧模块 05 看板
    renderPricingDashboardOutputs(pricingSummary, estimatedProductWeightG);

    // 更新右侧模块 06 跨境分析卡片
    renderCrossBorderOutputs(cbEvaluation);

    // 若报价单预览弹窗正打开，同步刷新预览
    if (document.getElementById('quoteModal').classList.contains('open')) {
      refreshPrintableQuotePreview();
    }

    saveDraft();
  }

  function renderNestingOutputs(packingSummary) {
    const tabsEl = document.getElementById('nestingTabsContainer');
    const kpisEl = document.getElementById('nestingKpisContainer');
    const warnEl = document.getElementById('nestingWarningsContainer');
    const svgContainer = document.getElementById('nestingSvgContainer');
    const totalBanner = document.getElementById('allFabricsTotalBanner');

    const results = packingSummary.orderedResults;
    if (activeNestingFabricId !== 'ALL' && !results.some(r => r.fabricId === activeNestingFabricId)) {
      activeNestingFabricId = results[0] ? results[0].id || results[0].fabricId : 'ALL';
    }
    if (activeNestingFabricId === 'ALL' && results.length === 1) {
      activeNestingFabricId = results[0].fabricId;
    }

    let tabsHtml = '';
    if (results.length > 1) {
      tabsHtml += `<button type="button" class="tab-btn ${activeNestingFabricId === 'ALL' ? 'active' : ''}" data-nest-tab="ALL">全部面料汇总 (${results.length}组)</button>`;
    }
    for (const r of results) {
      const isAct = activeNestingFabricId === r.fabricId;
      tabsHtml += `
        <button type="button" class="tab-btn ${isAct ? 'active' : ''}" data-nest-tab="${r.fabricId}">
          <i class="color-dot" style="background:${r.color};"></i>
          ${escapeHtml(r.fabricName)} (${r.usedLengthM}m / ¥${r.fabricCost.toFixed(2)})
        </button>
      `;
    }
    tabsEl.innerHTML = tabsHtml;

    tabsEl.querySelectorAll('[data-nest-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        activeNestingFabricId = btn.getAttribute('data-nest-tab');
        renderNestingOutputs(latestComputed.packingSummary);
      });
    });

    const current = activeNestingFabricId === 'ALL'
      ? results[0]
      : (results.find(r => r.fabricId === activeNestingFabricId) || results[0]);

    if (activeNestingFabricId === 'ALL' && results.length > 1) {
      const totalLenM = results.reduce((s, r) => s + r.usedLengthM, 0).toFixed(3);
      const avgUtil = (results.reduce((s, r) => s + r.utilizationPercent, 0) / results.length).toFixed(1);
      kpisEl.innerHTML = `
        <div class="kpi-mini highlight">
          <div class="k-label">全部面料总成本</div>
          <div class="k-val num">¥${packingSummary.totalFabricCost.toFixed(2)}</div>
        </div>
        <div class="kpi-mini">
          <div class="k-label">多面料总耗布米数</div>
          <div class="k-val num">${totalLenM} 米</div>
        </div>
        <div class="kpi-mini">
          <div class="k-label">平均门幅利用率</div>
          <div class="k-val num">${avgUtil}%</div>
        </div>
        <div class="kpi-mini">
          <div class="k-label">总下料裁片数</div>
          <div class="k-val num">${packingSummary.totalCutPiecesCount} 片</div>
        </div>
        <div class="kpi-mini">
          <div class="k-label">面料预估总净重</div>
          <div class="k-val num">${packingSummary.totalFabricNetWeightG > 0 ? packingSummary.totalFabricNetWeightG + ' g' : '未设克重'}</div>
        </div>
      `;

      svgContainer.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:14px;width:100%;">
          ${results.map(r => `
            <div>
              <div style="font-size:12px;font-weight:700;color:#1e293b;margin-bottom:4px;display:flex;align-items:center;gap:6px;">
                <i class="color-dot" style="background:${r.color};"></i>
                ${escapeHtml(r.fabricName)} — 门幅 ${r.rollWidthCm}cm | 耗布 ${r.usedLengthM}m | 利用率 ${r.utilizationPercent}% | 成本 ¥${r.fabricCost.toFixed(2)}
              </div>
              ${Packer.renderNestingSVG(r, nestingZoom)}
            </div>
          `).join('')}
        </div>
      `;
    } else if (current) {
      kpisEl.innerHTML = `
        <div class="kpi-mini highlight">
          <div class="k-label">单件实际耗布长度</div>
          <div class="k-val num">${current.usedLengthM} 米 <small style="font-size:11px;font-weight:500;color:#64748b;">(${current.usedLengthCm}cm)</small></div>
        </div>
        <div class="kpi-mini">
          <div class="k-label">门幅利用率 / 边角损耗</div>
          <div class="k-val num">${current.utilizationPercent}% <small style="font-size:11px;color:#d97706;">(损${current.wastePercent}%)</small></div>
        </div>
        <div class="kpi-mini highlight">
          <div class="k-label">该组面料成本</div>
          <div class="k-val num">¥${current.fabricCost.toFixed(2)}</div>
        </div>
        <div class="kpi-mini">
          <div class="k-label">下料片数 & 门幅</div>
          <div class="k-val num">${current.pieceCount}片 / ${current.rollWidthCm}cm</div>
        </div>
        <div class="kpi-mini">
          <div class="k-label">该面料净重估算</div>
          <div class="k-val num">${current.netWeightG > 0 ? current.netWeightG + ' g' : '未填克重'}</div>
        </div>
      `;
      svgContainer.innerHTML = Packer.renderNestingSVG(current, nestingZoom);
    }

    // 超门幅自动拼接拆分告警提示
    if (packingSummary.allWarnings.length > 0) {
      warnEl.innerHTML = packingSummary.allWarnings.map(w => `
        <div class="nesting-alert">
          <span>⚠️</span>
          <div><strong>[${escapeHtml(w.fabricName)}] 「${escapeHtml(w.pieceName)}」：</strong>${escapeHtml(w.reason)}</div>
        </div>
      `).join('');
    } else {
      warnEl.innerHTML = '';
    }

    totalBanner.textContent = `面料总成本合计：¥${packingSummary.totalFabricCost.toFixed(2)}`;
    bindSvgTooltips(svgContainer);
  }

  function bindSvgTooltips(container) {
    const tooltip = document.getElementById('svgTooltip');
    const tapInfo = document.getElementById('mobileTapPieceInfo');
    container.querySelectorAll('.nest-piece').forEach(g => {
      g.addEventListener('mouseenter', (e) => {
        if (window.matchMedia && window.matchMedia('(hover: none)').matches) return;
        tooltip.textContent = g.getAttribute('data-tip') || '';
        tooltip.style.display = 'block';
        positionTooltip(e, tooltip);
      });
      g.addEventListener('mousemove', (e) => {
        if (tooltip.style.display === 'block') positionTooltip(e, tooltip);
      });
      g.addEventListener('mouseleave', () => {
        tooltip.style.display = 'none';
      });
      g.addEventListener('click', () => {
        const info = g.getAttribute('data-tip') || '';
        if (tapInfo && info) {
          tapInfo.style.display = 'block';
          tapInfo.textContent = '📌 选中裁片详情：' + info;
        }
      });
    });
  }

  function positionTooltip(e, tooltip) {
    const pad = 14;
    let x = e.clientX + pad;
    let y = e.clientY + pad;
    if (x + 260 > window.innerWidth) x = e.clientX - 265;
    if (y + 80 > window.innerHeight) y = e.clientY - 80;
    tooltip.style.left = `${x}px`;
    tooltip.style.top = `${y}px`;
  }

  function renderPricingDashboardOutputs(ps, estWeightG) {
    document.getElementById('barSegFabric').style.width = `${ps.shares.fabricPct}%`;
    document.getElementById('barSegAcc').style.width = `${ps.shares.accessoryPct}%`;
    document.getElementById('barSegProc').style.width = `${ps.shares.processPct}%`;
    document.getElementById('barSegWaste').style.width = `${ps.shares.wastagePct}%`;

    document.getElementById('pctFabric').textContent = `${ps.shares.fabricPct}%`;
    document.getElementById('pctAcc').textContent = `${ps.shares.accessoryPct}%`;
    document.getElementById('pctProc').textContent = `${ps.shares.processPct}%`;
    document.getElementById('pctWaste').textContent = `${ps.shares.wastagePct}%`;

    document.getElementById('valFabricCost').textContent = `¥${ps.fabricCost.toFixed(2)}`;
    document.getElementById('valAccCost').textContent = `¥${ps.accessoryCost.toFixed(2)}`;
    document.getElementById('valProcCost').textContent = `¥${ps.processCost.toFixed(2)}`;
    document.getElementById('valBaseCost').textContent = `¥${ps.baseCost.toFixed(2)}`;
    document.getElementById('valWastageAmount').textContent = `+¥${ps.wastageAmount.toFixed(2)}`;

    document.getElementById('valTotalFactoryCost').textContent = `¥${ps.totalFactoryCost.toFixed(2)}`;
    document.getElementById('valFactoryCostUsd').textContent = `≈ $${ps.factoryCostUsd.toFixed(2)} USD`;
    document.getElementById('valWeightSummary').textContent = estWeightG > 0
      ? `预估单件净重: 约 ${estWeightG} g (${(estWeightG / 1000).toFixed(2)} kg)`
      : '填面料克重可自动测算成品净重';

    document.getElementById('valManualProfit').textContent = `+¥${ps.manualProfit.toFixed(2)}`;
    document.getElementById('valUntaxedMarginNote').textContent = `(销售毛利率 ${ps.profitMarginOnUntaxed}%)`;
    document.getElementById('valUntaxedPrice').innerHTML =
      `¥${ps.untaxedPrice.toFixed(2)} <small style="font-weight:500;color:#64748b;">($${ps.untaxedUsd.toFixed(2)})</small>`;

    document.getElementById('lblPlainTaxRate').textContent = String(ps.plainTaxRate);
    document.getElementById('lblVatTaxRate').textContent = String(ps.vatTaxRate);

    document.getElementById('valPlainTaxRmb').textContent = `¥${ps.plainTaxPrice.toFixed(2)}`;
    document.getElementById('valPlainTaxUsd').textContent = `$${ps.plainTaxUsd.toFixed(2)} USD`;
    document.getElementById('valPlainFormula').textContent = ps.plainFormulaDesc;

    document.getElementById('valVatShipRmb').textContent = `¥${ps.vatShippingPrice.toFixed(2)}`;
    document.getElementById('valVatShipUsd').textContent = `$${ps.vatShippingUsd.toFixed(2)} USD`;
    document.getElementById('valVatFormula').textContent = ps.vatFormulaDesc;

    // 同步手机端底部常驻核价悬浮栏
    const mbFactory = document.getElementById('mbFactoryCost');
    if (mbFactory) {
      mbFactory.textContent = `¥${ps.totalFactoryCost.toFixed(2)}`;
      document.getElementById('mbPlainPrice').textContent = `¥${ps.plainTaxPrice.toFixed(2)}`;
      document.getElementById('mbPlainUsd').textContent = `$${ps.plainTaxUsd.toFixed(2)}`;
      document.getElementById('mbVatPrice').textContent = `¥${ps.vatShippingPrice.toFixed(2)}`;
      document.getElementById('mbVatUsd').textContent = `$${ps.vatShippingUsd.toFixed(2)}`;
    }
  }

  function renderCrossBorderOutputs(ev) {
    const container = document.getElementById('cbResultContainer');
    const f = ev.financials;
    const ringColor = ev.verdictClass === 'verdict-high'
      ? '#059669'
      : ev.verdictClass === 'verdict-low' ? '#e11d48' : '#d97706';

    const urlHints = CB.parseCompetitorUrl(state.crossBorder.url);
    const keywordBadgeHtml = urlHints.keywords.length > 0
      ? `<div style="margin-top:6px;font-size:11px;color:#64748b;">🔗 链接识别词：${urlHints.keywords.map(k => `<span style="background:#f1f5f9;padding:1px 5px;border-radius:3px;margin-right:4px;">${escapeHtml(k)}</span>`).join('')}</div>`
      : '';

    container.innerHTML = `
      <div class="score-banner">
        <div class="score-ring num" style="border-color:${ringColor};color:${ringColor};">
          ${ev.totalScore}
          <span>潜力分</span>
        </div>
        <div style="flex:1;min-width:0;">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span class="verdict-badge ${ev.verdictClass}">${escapeHtml(ev.verdictLabel)}</span>
            <span style="font-size:11px;color:#64748b;">${ev.source === 'llm' ? `🤖 AI模型 (${escapeHtml(ev.llmModel)})` : '⚡ 实时财务规则引擎'}</span>
          </div>
          <div style="font-size:12px;color:#334155;font-weight:600;">
            采销倍率 <span class="num">${f.markupRatio}x</span> &nbsp;|&nbsp;
            打包重 <span class="num">${f.finalWeightG}g</span> &nbsp;|&nbsp;
            保本售价 <span class="num">$${f.breakEvenUsd.toFixed(2)}</span>
          </div>
          ${keywordBadgeHtml}
        </div>
      </div>

      <div class="analysis-block">
        <h4>
          <span>💰 跨境定价与单件毛利测算 (${escapeHtml(ev.platformName)})</span>
          <span class="num" style="color:${f.netProfitUsd >= 0 ? '#059669' : '#e11d48'};">
            净利 $${f.netProfitUsd.toFixed(2)} (¥${f.netProfitRmb.toFixed(2)} / ${f.netMarginPct}%)
          </span>
        </h4>
        <table class="waterfall-mini num">
          <tbody>
            <tr><td>目标终端零售价</td><td>$${f.sellPriceUsd.toFixed(2)}</td></tr>
            <tr><td>(-) 工厂 1%普票出厂采购价 (¥${f.supplyCostRmb.toFixed(2)})</td><td style="color:#475569;">-$${f.supplyCostUsd.toFixed(2)}</td></tr>
            ${ev.isFullManaged ? `
              <tr><td>(参考) 全托管 3倍核价供货上限</td><td>$${(f.sellPriceUsd / 3).toFixed(2)}</td></tr>
              <tr><td>(-) 国内进仓运费及退货损耗预留</td><td style="color:#475569;">-$${(f.firstLegUsd + f.returnCostUsd).toFixed(2)}</td></tr>
            ` : `
              <tr><td>(-) 头程跨境海运/干线物流 (${f.weightKg}kg)</td><td style="color:#475569;">-$${f.firstLegUsd.toFixed(2)}</td></tr>
              <tr><td>(-) 尾程 FBA / 海外仓履约配送费</td><td style="color:#475569;">-$${f.lastMileUsd.toFixed(2)}</td></tr>
              <tr><td>(-) 平台佣金及达人抽成</td><td style="color:#475569;">-$${f.commissionUsd.toFixed(2)}</td></tr>
              <tr><td>(-) 广告营销 (${state.crossBorder.adRatePercent}%) + 退货损耗预留</td><td style="color:#475569;">-$${(f.adCostUsd + f.returnCostUsd).toFixed(2)}</td></tr>
            `}
            <tr style="background:#f8fafc;">
              <td><strong>建议黄金爆款定价区间 (15%~25%净利率)</strong></td>
              <td style="color:#2563eb;"><strong>$${f.recommendedMinUsd.toFixed(2)} ~ $${f.recommendedMaxUsd.toFixed(2)}</strong></td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="analysis-block">
        <h4>🛠️ 市场趋势、版房省料与差异化改良建议</h4>
        <ul class="analysis-list">
          ${ev.suggestions.map(s => `<li>${escapeHtml(s)}</li>`).join('')}
        </ul>
      </div>

      <div class="analysis-block" style="background:#f8fafc;">
        <h4>📌 整体核算与选品行动总结</h4>
        <p style="font-size:12px;color:#334155;line-height:1.55;">${escapeHtml(ev.actionSummary)}</p>
      </div>
    `;
  }

  // ---------------- Sync Static Form Controls from State ----------------
  function syncFormControlsFromState() {
    document.getElementById('schemeNameInput').value = state.schemeName || '未命名核价方案';

    const pc = state.pricingConfig;
    document.getElementById('usdRateInput').value = pc.usdRate;
    document.getElementById('wastageRateInput').value = pc.wastageRate;
    document.getElementById('wastageScopeSelect').value = pc.wastageScope;
    document.getElementById('profitValueInput').value = pc.profitValue;
    document.getElementById('profitUnitLabel').textContent = pc.profitMode === 'fixed' ? '元' : '%';
    document.querySelectorAll('#profitModeSeg .seg-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-profit-mode') === pc.profitMode);
    });
    document.getElementById('shippingPerUnitInput').value = pc.shippingPerUnit;
    document.getElementById('taxFormulaModeSelect').value = pc.taxFormulaMode;
    document.getElementById('shippingTaxBaseSelect').value = pc.shippingInTaxBase ? 'in_base' : 'after_tax';
    document.getElementById('plainTaxRateInput').value = pc.plainTaxRate ?? 1;
    document.getElementById('vatTaxRateInput').value = pc.vatTaxRate ?? 10;

    const cb = state.crossBorder;
    document.getElementById('cbUrlInput').value = cb.url || '';
    document.getElementById('cbPlatformSelect').value = cb.platform || 'amazon_us';
    document.getElementById('cbPriceInput').value = cb.competitorPriceUsd ?? 29.99;
    document.getElementById('cbWeightInput').value = cb.packageWeightG || 0;
    document.getElementById('cbAdRateInput').value = cb.adRatePercent ?? 12;
    document.getElementById('cbSellingPointsInput').value = cb.sellingPoints || '';
  }

  function fullRenderAll() {
    syncFormControlsFromState();
    renderStyleGrid();
    renderTemplateParams();
    renderFabricList();
    renderPiecesTable();
    renderAccessoriesTable();
    renderProcessesTable();
    recomputeAndUpdateOutputs();
  }

  // ---------------- History Schemes Modal & Export Actions ----------------
  function renderHistoryModalList() {
    const searchKw = (document.getElementById('historySearchInput').value || '').trim().toLowerCase();
    const userSchemes = loadSavedSchemes();
    const presetSchemes = TPL.getPresetDemoSchemes();
    const all = userSchemes.concat(presetSchemes).filter(item =>
      !searchKw || item.name.toLowerCase().includes(searchKw)
    );

    const container = document.getElementById('historyListContainer');
    if (all.length === 0) {
      container.innerHTML = `<div style="padding:24px;text-align:center;color:#64748b;">未找到匹配的核价方案</div>`;
      return;
    }

    container.innerHTML = all.map(item => `
      <div class="scheme-row">
        <div>
          <div style="font-weight:700;font-size:13.5px;color:#0f172a;display:flex;align-items:center;gap:6px;">
            ${escapeHtml(item.name)}
            ${item.isPreset
              ? `<span style="font-size:10.5px;background:#dbeafe;color:#1d4ed8;padding:1px 6px;border-radius:4px;">内置精选案例</span>`
              : `<span style="font-size:10.5px;background:#ecfdf5;color:#059669;padding:1px 6px;border-radius:4px;">我的保存方案</span>`}
          </div>
          <div style="font-size:11.5px;color:#64748b;margin-top:2px;">
            款式：${getStyleName(item.state.styleId)} &nbsp;|&nbsp;
            尺寸：L=${item.state.params.L} W=${item.state.params.W} H=${item.state.params.H}cm &nbsp;|&nbsp;
            ${escapeHtml(item.updatedAt || '')}
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" data-load-scheme="${item.id}">加载核算</button>
          <button type="button" class="btn btn-sm" data-dup-scheme="${item.id}">复制改尺寸</button>
          ${!item.isPreset ? `<button type="button" class="btn btn-danger-ghost btn-sm" data-del-scheme="${item.id}">删除</button>` : ''}
        </div>
      </div>
    `).join('');

    container.querySelectorAll('[data-load-scheme]').forEach(btn => {
      btn.addEventListener('click', () => {
        const sid = btn.getAttribute('data-load-scheme');
        const target = all.find(s => s.id === sid);
        if (!target) return;
        state = target.isPreset ? hydrateDemoToState(target.state) : deepClone(target.state);
        activeNestingFabricId = 'ALL';
        customLlmOverride = null;
        fullRenderAll();
        closeModal('historyModal');
        showToast(`已加载方案：${state.schemeName}`);
      });
    });

    container.querySelectorAll('[data-dup-scheme]').forEach(btn => {
      btn.addEventListener('click', () => {
        const sid = btn.getAttribute('data-dup-scheme');
        const target = all.find(s => s.id === sid);
        if (!target) return;
        const baseState = target.isPreset ? hydrateDemoToState(target.state) : deepClone(target.state);
        baseState.schemeName = `${baseState.schemeName} (新规格副本)`;
        const list = loadSavedSchemes();
        list.unshift({
          id: nextId('sch'),
          name: baseState.schemeName,
          updatedAt: new Date().toLocaleString('zh-CN'),
          isPreset: false,
          state: baseState
        });
        saveUserSchemesList(list);
        state = deepClone(baseState);
        customLlmOverride = null;
        fullRenderAll();
        renderHistoryModalList();
        showToast('已复制方案并切换为当前编辑方案');
      });
    });

    container.querySelectorAll('[data-del-scheme]').forEach(btn => {
      btn.addEventListener('click', () => {
        const sid = btn.getAttribute('data-del-scheme');
        const list = loadSavedSchemes().filter(s => s.id !== sid);
        saveUserSchemesList(list);
        renderHistoryModalList();
        showToast('已删除该历史方案');
      });
    });
  }

  function buildExportBundle() {
    if (!latestComputed) recomputeAndUpdateOutputs();
    return {
      schemeName: state.schemeName || '产品核价方案',
      styleName: getStyleName(state.styleId),
      dimText: getDimensionText(),
      quoteMeta: {
        companyName: document.getElementById('qmCompanyInput').value.trim(),
        clientName: document.getElementById('qmClientInput').value.trim(),
        moq: document.getElementById('qmMoqInput').value,
        validDays: document.getElementById('qmValidInput').value.trim(),
        remarks: document.getElementById('qmRemarksInput').value.trim()
      },
      packingSummary: latestComputed.packingSummary,
      pieces: state.pieces,
      accessoriesResult: latestComputed.accessoriesResult,
      processesResult: latestComputed.processesResult,
      pricingSummary: latestComputed.pricingSummary,
      estimatedWeightG: latestComputed.estimatedProductWeightG,
      cbEvaluation: latestComputed.cbEvaluation
    };
  }

  function refreshPrintableQuotePreview() {
    const bundle = buildExportBundle();
    document.getElementById('printableQuoteContainer').innerHTML =
      Exporter.renderPrintableQuoteHTML(bundle, quoteViewMode);
  }

  function triggerExcelExport() {
    const bundle = buildExportBundle();
    const xlsxBytes = Exporter.generateQuotationXlsxBytes(bundle);
    const safeName = (bundle.schemeName || '报价核算单').replace(/[\\/:*?"<>|]/g, '_');
    const dateTag = new Date().toISOString().slice(0, 10);
    Exporter.downloadBlob(
      xlsxBytes,
      `${safeName}_成本核算与报价单_${dateTag}.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    showToast('已导出双工作表原生 Excel (.xlsx) 报价与成本核算单');
  }

  function openModal(id) {
    document.getElementById(id).classList.add('open');
  }
  function closeModal(id) {
    document.getElementById(id).classList.remove('open');
  }

  // ---------------- Utilities ----------------
  function round1(n) {
    return Math.round((Number(n) || 0) * 10) / 10;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function escapeAttr(str) {
    return escapeHtml(str).replace(/"/g, '&quot;');
  }

  // ---------------- Event Bindings ----------------
  function initBindings() {
    // 填充常用面料下拉框
    const presetSel = document.getElementById('fabricPresetSelect');
    TPL.FABRIC_PRESETS.forEach((fp, i) => {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = `${fp.name} (门幅${fp.rollWidth}cm / ¥${fp.pricePerMeter}/m / ${fp.gsm}g)`;
      presetSel.appendChild(opt);
    });

    presetSel.addEventListener('change', () => {
      if (presetSel.value === '') return;
      const fp = TPL.FABRIC_PRESETS[Number(presetSel.value)];
      presetSel.value = '';
      if (!fp) return;
      state.fabrics.push({
        id: nextId('fab'),
        name: fp.name,
        rollWidth: fp.rollWidth,
        pricePerMeter: fp.pricePerMeter,
        gsm: fp.gsm,
        color: TPL.FABRIC_COLORS[state.fabrics.length % TPL.FABRIC_COLORS.length]
      });
      renderFabricList();
      renderPiecesTable();
      recomputeAndUpdateOutputs();
      showToast(`已添加面料分组：${fp.name}`);
    });

    // 填充快捷辅料芯片
    const quickAccWrap = document.getElementById('quickAccessoryChips');
    quickAccWrap.innerHTML = `<span style="font-size:11.5px;color:#64748b;">快捷添加：</span>` +
      TPL.QUICK_ACCESSORIES.map((qa, idx) =>
        `<button type="button" class="chip" data-quick-acc="${idx}">+ ${escapeHtml(qa.name)}</button>`
      ).join('');

    quickAccWrap.querySelectorAll('[data-quick-acc]').forEach(btn => {
      btn.addEventListener('click', () => {
        const qa = TPL.QUICK_ACCESSORIES[Number(btn.getAttribute('data-quick-acc'))];
        if (!qa) return;
        state.accessories.push({
          id: nextId('acc'),
          enabled: true,
          ...deepClone(qa)
        });
        renderAccessoriesTable();
        recomputeAndUpdateOutputs();
      });
    });

    // 方案名输入
    document.getElementById('schemeNameInput').addEventListener('input', (e) => {
      state.schemeName = e.target.value;
      saveDraft();
    });

    // 模块 02 按钮事件
    document.getElementById('btnResetTemplatePieces').addEventListener('click', () => {
      syncTemplatePiecesFromParams();
      renderPiecesTable();
      recomputeAndUpdateOutputs();
      showToast('已按模块 01 参数重新同步模板裁片');
    });

    document.getElementById('btnAddFabric').addEventListener('click', () => {
      state.fabrics.push({
        id: nextId('fab'),
        name: `拼色/辅面料 ${state.fabrics.length}`,
        rollWidth: 150,
        pricePerMeter: 10.0,
        gsm: 200,
        color: TPL.FABRIC_COLORS[state.fabrics.length % TPL.FABRIC_COLORS.length]
      });
      renderFabricList();
      renderPiecesTable();
      recomputeAndUpdateOutputs();
    });

    document.getElementById('btnAddCustomPiece').addEventListener('click', () => {
      state.pieces.push({
        id: nextId('cust_p'),
        name: '自定义裁片',
        fabricId: state.fabrics[0].id,
        netL: 30,
        netW: 20,
        seam: state.params.defaultSeam ?? 1.5,
        qty: 1,
        allowRotate: true,
        isTemplate: false
      });
      renderPiecesTable();
      recomputeAndUpdateOutputs();
    });

    document.querySelectorAll('[data-quick-piece]').forEach(btn => {
      btn.addEventListener('click', () => {
        const [name, l, w, qty] = btn.getAttribute('data-quick-piece').split('|');
        state.pieces.push({
          id: nextId('cust_p'),
          name,
          fabricId: state.fabrics[0].id,
          netL: Number(l),
          netW: Number(w),
          seam: 1.2,
          qty: Number(qty),
          allowRotate: true,
          isTemplate: false
        });
        renderPiecesTable();
        recomputeAndUpdateOutputs();
      });
    });

    document.getElementById('nestingZoomRange').addEventListener('input', (e) => {
      nestingZoom = Number(e.target.value) || 2.1;
      if (latestComputed) renderNestingOutputs(latestComputed.packingSummary);
    });

    // 模块 03 / 04 添加按钮
    document.getElementById('btnAddAccessory').addEventListener('click', () => {
      state.accessories.push({
        id: nextId('acc'),
        enabled: true,
        name: '自定义辅料',
        spec: '填写规格型号',
        price: 0.50,
        unit: '个',
        usage: 2,
        weightG: 10
      });
      renderAccessoriesTable();
      recomputeAndUpdateOutputs();
    });

    document.getElementById('btnAddProcess').addEventListener('click', () => {
      state.processes.push({
        id: nextId('proc'),
        enabled: true,
        category: '自定义工序',
        name: '新增特种加工/人工',
        mode: 'per_unit',
        rate: 0.80,
        qty: 1,
        note: '填写工序计费说明'
      });
      renderProcessesTable();
      recomputeAndUpdateOutputs();
    });

    document.getElementById('chkHideDisabledProc').addEventListener('change', (e) => {
      hideDisabledProcesses = e.target.checked;
      renderProcessesTable();
      recomputeAndUpdateOutputs();
    });

    // 模块 05 看板输入绑定
    document.getElementById('usdRateInput').addEventListener('input', (e) => {
      state.pricingConfig.usdRate = Number(e.target.value) || 7.2;
      scheduleRecompute();
    });
    document.getElementById('wastageRateInput').addEventListener('input', (e) => {
      state.pricingConfig.wastageRate = Number(e.target.value) || 0;
      scheduleRecompute();
    });
    document.getElementById('wastageScopeSelect').addEventListener('change', (e) => {
      state.pricingConfig.wastageScope = e.target.value;
      recomputeAndUpdateOutputs();
    });

    document.querySelectorAll('#profitModeSeg .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-profit-mode');
        state.pricingConfig.profitMode = mode;
        document.querySelectorAll('#profitModeSeg .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        document.getElementById('profitUnitLabel').textContent = mode === 'fixed' ? '元' : '%';
        recomputeAndUpdateOutputs();
      });
    });

    document.getElementById('profitValueInput').addEventListener('input', (e) => {
      state.pricingConfig.profitValue = Number(e.target.value) || 0;
      scheduleRecompute();
    });
    document.getElementById('shippingPerUnitInput').addEventListener('input', (e) => {
      state.pricingConfig.shippingPerUnit = Number(e.target.value) || 0;
      scheduleRecompute();
    });
    document.getElementById('taxFormulaModeSelect').addEventListener('change', (e) => {
      state.pricingConfig.taxFormulaMode = e.target.value;
      recomputeAndUpdateOutputs();
    });
    document.getElementById('shippingTaxBaseSelect').addEventListener('change', (e) => {
      state.pricingConfig.shippingInTaxBase = e.target.value === 'in_base';
      recomputeAndUpdateOutputs();
    });
    document.getElementById('plainTaxRateInput').addEventListener('input', (e) => {
      state.pricingConfig.plainTaxRate = Number(e.target.value) || 0;
      scheduleRecompute();
    });
    document.getElementById('vatTaxRateInput').addEventListener('input', (e) => {
      state.pricingConfig.vatTaxRate = Number(e.target.value) || 0;
      scheduleRecompute();
    });

    // 模块 06 跨境输入绑定
    document.getElementById('cbUrlInput').addEventListener('input', (e) => {
      state.crossBorder.url = e.target.value;
      const parsed = CB.parseCompetitorUrl(state.crossBorder.url);
      if (parsed.detectedPlatform && parsed.detectedPlatform !== state.crossBorder.platform) {
        state.crossBorder.platform = parsed.detectedPlatform;
        document.getElementById('cbPlatformSelect').value = parsed.detectedPlatform;
      }
      customLlmOverride = null;
      scheduleRecompute();
    });

    document.getElementById('cbPlatformSelect').addEventListener('change', (e) => {
      state.crossBorder.platform = e.target.value;
      customLlmOverride = null;
      recomputeAndUpdateOutputs();
    });
    document.getElementById('cbPriceInput').addEventListener('input', (e) => {
      state.crossBorder.competitorPriceUsd = Number(e.target.value) || 0;
      customLlmOverride = null;
      scheduleRecompute();
    });
    document.getElementById('cbWeightInput').addEventListener('input', (e) => {
      state.crossBorder.packageWeightG = Number(e.target.value) || 0;
      customLlmOverride = null;
      scheduleRecompute();
    });
    document.getElementById('cbAdRateInput').addEventListener('input', (e) => {
      state.crossBorder.adRatePercent = Number(e.target.value) || 0;
      customLlmOverride = null;
      scheduleRecompute();
    });
    document.getElementById('cbSellingPointsInput').addEventListener('input', (e) => {
      state.crossBorder.sellingPoints = e.target.value;
      customLlmOverride = null;
      scheduleRecompute();
    });

    // LLM 配置本地读取与调用
    try {
      const savedLlm = JSON.parse(localStorage.getItem(STORAGE_LLM_KEY) || '{}');
      document.getElementById('llmEndpointInput').value = savedLlm.endpoint || 'https://api.deepseek.com/v1/chat/completions';
      document.getElementById('llmApiKeyInput').value = savedLlm.apiKey || '';
      document.getElementById('llmModelInput').value = savedLlm.model || 'deepseek-chat';
    } catch (_) {}

    const saveLlmCfg = () => {
      try {
        localStorage.setItem(STORAGE_LLM_KEY, JSON.stringify({
          endpoint: document.getElementById('llmEndpointInput').value.trim(),
          apiKey: document.getElementById('llmApiKeyInput').value.trim(),
          model: document.getElementById('llmModelInput').value.trim()
        }));
      } catch (_) {}
    };
    ['llmEndpointInput', 'llmApiKeyInput', 'llmModelInput'].forEach(id => {
      document.getElementById(id).addEventListener('input', saveLlmCfg);
    });

    document.querySelectorAll('[data-llm-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        const [ep, mdl] = btn.getAttribute('data-llm-preset').split('|');
        document.getElementById('llmEndpointInput').value = ep;
        document.getElementById('llmModelInput').value = mdl;
        saveLlmCfg();
      });
    });

    document.getElementById('btnRunLlmAnalysis').addEventListener('click', async () => {
      const btn = document.getElementById('btnRunLlmAnalysis');
      const llmCfg = {
        endpoint: document.getElementById('llmEndpointInput').value.trim(),
        apiKey: document.getElementById('llmApiKeyInput').value.trim(),
        model: document.getElementById('llmModelInput').value.trim()
      };
      saveLlmCfg();

      if (!latestComputed) recomputeAndUpdateOutputs();
      const origText = btn.textContent;
      btn.disabled = true;
      btn.textContent = '⏳ 正在请求大模型深度分析...';

      try {
        const res = await CB.runLLMDeepAnalysis(latestComputed.cbEvaluation, {
          styleId: state.styleId,
          styleName: getStyleName(state.styleId),
          params: state.params,
          packingSummary: latestComputed.packingSummary,
          pricingSummary: latestComputed.pricingSummary,
          cbInput: state.crossBorder
        }, llmCfg);
        customLlmOverride = res;
        recomputeAndUpdateOutputs();
        showToast('AI 深度选品分析已生成');
      } catch (err) {
        showToast(err.message || '大模型请求失败，已保留内置规则测算结果');
      } finally {
        btn.disabled = false;
        btn.textContent = origText;
      }
    });

    // 顶部栏方案管理与导出按钮
    document.getElementById('btnSaveScheme').addEventListener('click', () => {
      const name = (state.schemeName || '').trim() || '未命名核价方案';
      state.schemeName = name;
      const list = loadSavedSchemes();
      const existIdx = list.findIndex(s => s.name === name);
      const record = {
        id: existIdx >= 0 ? list[existIdx].id : nextId('sch'),
        name,
        updatedAt: new Date().toLocaleString('zh-CN'),
        isPreset: false,
        state: deepClone(state)
      };
      if (existIdx >= 0) {
        list[existIdx] = record;
      } else {
        list.unshift(record);
      }
      saveUserSchemesList(list);
      showToast(`方案「${name}」已保存至本地历史方案库`);
    });

    document.getElementById('btnNewBlank').addEventListener('click', () => {
      state = createBlankState();
      activeNestingFabricId = 'ALL';
      customLlmOverride = null;
      fullRenderAll();
      showToast('已创建空白产品核算方案');
    });

    document.getElementById('btnOpenHistory').addEventListener('click', () => {
      renderHistoryModalList();
      openModal('historyModal');
    });

    document.getElementById('historySearchInput').addEventListener('input', renderHistoryModalList);

    document.getElementById('btnExportSchemesJson').addEventListener('click', () => {
      const payload = JSON.stringify({
        exportedAt: new Date().toISOString(),
        currentDraft: state,
        savedSchemes: loadSavedSchemes()
      }, null, 2);
      Exporter.downloadBlob(payload, `跨境核价方案库备份_${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
      showToast('已导出 JSON 方案库备份文件');
    });

    document.getElementById('fileImportSchemesJson').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(String(reader.result));
          if (Array.isArray(data.savedSchemes)) {
            const merged = data.savedSchemes.concat(loadSavedSchemes());
            saveUserSchemesList(merged);
            renderHistoryModalList();
            showToast(`成功导入 ${data.savedSchemes.length} 个核价方案`);
          } else if (data.styleId && Array.isArray(data.fabrics)) {
            state = data;
            fullRenderAll();
            closeModal('historyModal');
            showToast('已导入并加载核价方案');
          }
        } catch (_) {
          showToast('JSON 文件格式无法识别');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    document.getElementById('btnExportExcel').addEventListener('click', triggerExcelExport);
    document.getElementById('btnModalExportExcel').addEventListener('click', triggerExcelExport);

    document.getElementById('btnOpenQuoteModal').addEventListener('click', () => {
      refreshPrintableQuotePreview();
      openModal('quoteModal');
    });

    document.querySelectorAll('#quoteViewModeSeg .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        quoteViewMode = btn.getAttribute('data-quote-view');
        document.querySelectorAll('#quoteViewModeSeg .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        refreshPrintableQuotePreview();
      });
    });

    ['qmCompanyInput', 'qmClientInput', 'qmMoqInput', 'qmValidInput', 'qmRemarksInput'].forEach(id => {
      document.getElementById(id).addEventListener('input', refreshPrintableQuotePreview);
    });

    document.getElementById('btnPrintPdf').addEventListener('click', () => {
      window.print();
    });

    document.querySelectorAll('[data-close-modal]').forEach(btn => {
      btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
    });

    document.querySelectorAll('.modal-backdrop').forEach(bd => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) bd.classList.remove('open');
      });
    });

    // 同步缩放滑块初始值
    const zoomRangeEl = document.getElementById('nestingZoomRange');
    if (zoomRangeEl) zoomRangeEl.value = String(nestingZoom);

    // 手机端模块快捷导航与底部悬浮栏交互绑定
    const navPills = document.querySelectorAll('#mobileModuleNav .m-nav-pill');
    const scrollToModule = (modId) => {
      const target = document.getElementById(modId);
      if (!target) return;
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    navPills.forEach(pill => {
      pill.addEventListener('click', () => {
        const modId = pill.getAttribute('data-jump-to');
        navPills.forEach(p => p.classList.toggle('active', p === pill));
        scrollToModule(modId);
      });
    });

    const mbJump = document.getElementById('mbJumpToPricing');
    const mbBtn = document.getElementById('mbBtnAction');
    let isModule05Visible = false;

    if (mbJump) {
      mbJump.addEventListener('click', () => scrollToModule('module05'));
    }
    if (mbBtn) {
      mbBtn.addEventListener('click', () => {
        if (isModule05Visible) {
          refreshPrintableQuotePreview();
          openModal('quoteModal');
        } else {
          scrollToModule('module05');
        }
      });
    }

    // 滚动监听：自动高亮手机端当前所在模块标签 & 切换底部悬浮按钮文案
    const moduleIds = ['module01', 'module02', 'module03', 'module04', 'module05', 'module06'];
    let scrollTicking = false;
    window.addEventListener('scroll', () => {
      if (scrollTicking) return;
      scrollTicking = true;
      window.requestAnimationFrame(() => {
        scrollTicking = false;
        let currentId = 'module01';
        const offsetCheck = 155;
        for (const id of moduleIds) {
          const el = document.getElementById(id);
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          if (rect.top <= offsetCheck) {
            currentId = id;
          }
        }
        navPills.forEach(p => {
          p.classList.toggle('active', p.getAttribute('data-jump-to') === currentId);
        });

        const mod5 = document.getElementById('module05');
        if (mod5 && mbBtn) {
          const r5 = mod5.getBoundingClientRect();
          isModule05Visible = (r5.top < window.innerHeight * 0.65 && r5.bottom > 140);
          mbBtn.textContent = isModule05Visible ? '导出报价单' : '核价详情 ▲';
        }
      });
    }, { passive: true });
  }

  // ---------------- Boot ----------------
  initBindings();
  updateSchemeCountBadge();
  fullRenderAll();
})();
