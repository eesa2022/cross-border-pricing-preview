'use strict';
/* 专业核价：和独立核价网址用同一份界面和计算代码，直接挂在 ERP 页面里，不用 iframe。
 * 方案存进 ERP 方案库（带版本），面料、辅料单价取自仓储档案。 */
const PricingHost = {
  api: null, cur: null, custId: '', storeId: '', kind: '',
  mount() {
    if (this.api) return this.api;
    this.api = window.startPricing({
      root: $q('#pricingHost'), store: U.store, autoFx: false, active: () => VIEW === 'pricing',
      save: async (S) => { await this.save(S); }, saveMany: async (list) => { await cmd('designSaveMany', list); render(); }, openLibrary: () => ACT.go('designs'),
      ...(SERVER ? { ai: () => ({ provider: SERVER.ai && SERVER.ai.provider, model: SERVER.ai && SERVER.ai.model, key: SERVER.ai ? 'sk-server' : '', base: SERVER.ai && SERVER.ai.base }) } : {}),
    });
    this.lists(); const S = this.api.state(); if (!S.workflowId && !this.api.dirty() && !DB.designs.some((d) => d.sid === S.id) && S.name === Scheme.defaults(Templates.FABRIC_LIB[0]).name) this.api.load(newScheme());
    return this.api;
  },
  /* 面料和辅料档案同步给核价页的选择列表；已经在方案里的单价不动，要刷新点「按现价刷新」 */
  lists() { this.api.setFabrics(DB.mats.filter((m) => m.kind === '面料').map(fabricOf)); this.api.setAccessories(DB.mats.filter((m) => m.kind === '辅料').map((m) => ({ name: m.name, unit: m.unit, price: r4(m.price), spec: '' }))); },
  linked() { const S = this.api.state(); return DB.designs.find((d) => d.sid === S.id); },
  show() { this.mount(); if (this.seen !== DB.mats.map((m) => m.name + r4(m.price)).join()) { this.seen = DB.mats.map((m) => m.name + r4(m.price)).join(); this.lists(); } this.bar(); },
  bar() {
    const d = this.linked(), cs = custOpts(), ss = storeOpts(), dirty = this.api.dirty(); if (d && d.custId && this.for !== d.id) { this.for = d.id; this.custId = d.custId; } if (!cs.some((c) => c[0] === this.custId)) this.custId = (cs[0] || [''])[0]; if (!ss.some((s) => s[0] === this.storeId)) this.storeId = (ss[0] || [''])[0];
    const v = d && this.cur && this.cur.id === d.id ? verOf(d, this.cur.ver) : d && verOf(d);
    $q('#pricingBar').innerHTML = `${b('方案库', 'go', 'designs', 'sm')}${b('新建', 'newDesign', '', 'sm')}<span class="small">${d ? `<b>${d.no}</b> 第 ${v.ver} 版${v.locked ? ' ' + chip('生产版本，修改会存成新版本', 'ok') : ''}` : '还没存入方案库'}</span>${d ? b('版本与返单', 'designCard', d.id, 'sm') : ''}${b('按仓储现价刷新', 'askRefresh', '', 'sm')}${b('核价提示', 'pricingHints', '', 'sm')}<span style="flex:1"></span>
    ${can('quote') ? `${sel('pb_c', cs, this.custId, 'aria-label="客户"')}${sel('pb_s', ss, this.storeId, 'aria-label="店铺"')}${sel('pb_k', [['', '按主体开票'], ['vat', '专票含税含运'], ['plain', '普票'], ['none', '不开票']], this.kind, 'aria-label="开票口径"')}` : ''}${can('design') ? b(dirty || !d ? '保存方案' : '已保存', 'pricingSave', '', 'sm') : ''}${can('quote') ? b('生成报价', 'pricingQuote', '', 'pri sm') : ''}`;
  },
  async save(S, info = {}) { const d = await cmd('designSave', S || this.api.state(), { custId: can('quote') ? this.custId : '', ...info }); if (d) { this.cur = null; const x = DB.designs.find((y) => y.id === d.id); if (x) this.api.load(verOf(x).S, this.api.state().ui.view, this.api.state().ui.step); } if (VIEW === 'pricing') this.bar(); return d; },
  /* 从方案库、报价、订单、产品打开某个版本，恢复完整参数接着改 */
  open(id, ver) { const d = design(id), v = d && verOf(d, +ver || d.ver); if (!v || !v.S) return toast('找不到这个方案版本'); this.mount(); const go = () => { this.cur = { id, ver: v.ver }; this.for = ''; this.api.load(v.S); VIEW = 'pricing'; OPEN = null; MODAL = null; QUIET = false; render(); scrollTo(0, 0); }; this.leave(go); },
  leave(go) { if (this.api && this.api.dirty() && !(this.fresh && this.fresh === this.api.state().id)) confirmBox('当前核价还没保存', '<p>打开别的方案会丢掉没保存的修改。</p>', () => { go(); return true; }, '不保存，继续'); else go(); },
  loadNew(S) { this.mount(); this.leave(() => { this.cur = null; this.api.load(S); VIEW = 'pricing'; OPEN = null; MODAL = null; render(); }); },
};
let QUIET = false;
