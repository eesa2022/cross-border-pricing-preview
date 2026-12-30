'use strict';
/* 使用指南：按岗位给出上手步骤，完成情况由数据判断 */
const STARTS = {
  boss: [['完善主体、店铺', 'org', () => DB.stores.length > 0], ['给员工开账号', 'people', () => DB.users.length > 1], ['确认审批额度、提成、税率', 'system', () => true], ['看经营诊断，把问题下发整改', 'diag', () => DB.fixes.length > 0]],
  ops: [['审批合同', 'orders', () => DB.audit.some((a) => a.who === ME && a.act === '合同')], ['维护产品和货号归属', 'listings', () => DB.prods.some((p) => p.owner)], ['复核整改', 'people', () => DB.fixes.some((f) => f.status === '已解决')]],
  sales: [['新建一个客户', 'customers', () => DB.customers.some((c) => c.owner === ME)], ['做一张报价', 'quotes', () => DB.quotes.some((q) => q.owner === ME)], ['把报价转成订单', 'orders', () => DB.orders.some((o) => o.owner === ME)], ['登记一次跟进', 'customers', () => DB.customers.some((c) => c.follows.some((f) => f.by === ME))]],
  pricer: [['打开专业核价做一个方案', 'pricing', () => DB.designs.some((d) => d.versions.some((v) => v.by === ME))], ['在方案库看版本对比', 'designs', () => DB.designs.some((d) => d.versions.length > 1)]],
  mer: [['看分给自己的订单', 'orders', () => true], ['看排单，找赶不上交期的', 'sched', () => true], ['把来不及的转委外', 'outs', () => DB.outs.length > 0]],
  buyer: [['给待指定供应商的物料补供应商', 'items', () => !DB.mats.some((m) => m.supplier === '待指定供应商')], ['提交采购草稿', 'purchase', () => DB.pos.some((p) => p.by === ME && p.status !== '草稿')]],
  wh: [['收货入库', 'purchase', () => DB.moves.some((m) => m.who === ME)], ['处理库内任务', 'inventory', () => DB.whTasks.some((t) => t.status === '已完成')], ['拣货、打包、发货', 'shipping', () => DB.ships.length > 0]],
  prod: [['按工序报工', 'production', () => DB.wos.some((w) => w.steps.some((s) => s.done))], ['看排单', 'sched', () => true]], qc: [['验布', 'production', () => DB.lots.some((l) => l.by === ME)], ['成品质检', 'production', () => DB.orders.some((o) => o.qcLog.length)]], express: [['补运单号和运费', 'shipping', () => DB.ships.some((s) => s.track)]],
  fin: [['录期初余额', 'finance', () => DB.kv.some((k) => k.id === 'opening')], ['确认收款', 'finance', () => DB.receipts.length > 0], ['登记供应商发票并付款', 'finance', () => DB.bills.length > 0], ['月末核对并结账', 'finance', () => !!DB.cfg.locked]], ext: [['查看凭证、报表和税额', 'finance', () => true]],
};
function GUIDE() {
  const flow = [['1 报价', '业务员或核价员', '快速报价填尺寸就出价；复杂款在专业核价里做，保存后有版本。'], ['2 合同', '业务员提交，老板或运营审批', '价格、用料、税率从报价原样带过来。提交人不能自己审批。'], ['3 打样、定金', '跟单寄样，业务员登记反馈，财务确认收款', '样品可以多轮。只有财务能确认到账。'], ['4 备料', '系统自动', '到账后自动算料、占库存、缺料生成采购草稿。'], ['5 采购收货', '采购提交，财务或老板批，仓库收，质检验布', '面料验布合格才能领用。'], ['6 生产或委外', '仓库发料，生产报工', '可以拆单，一部分自产一部分委外。'], ['7 质检发货', '质检、仓库', '合格的先发，可以分批。货款不满足条件系统拦截。'], ['8 收款开票结案', '财务', '收齐货款、处理完开票才能结案，之后看利润复盘。']];
  const st = STARTS[role()] || [];
  return head('使用指南', '先完成你岗位的几步，再看整体流程。') + `<div class="grid g2"><div class="card"><h3>${ROLE[role()]}上手清单</h3>${tbl(['步骤', '状态', ''], st.map(([t, v, ok]) => { let y = false; try { y = ok(); } catch (e) { /* 数据还没有 */ } return `<tr><td>${t}</td><td>${chip(y ? '已完成' : '待完成', y ? 'ok' : 'warn')}</td><td class="r">${allowed(v) ? b('去做', 'go', v, 'sm') : ''}</td></tr>`; }))}</div>
  <div class="card"><h3>常用操作</h3><ul class="clean"><li>按 <b>/</b> 搜索任何单号、客户、物料、运单号，按 <b>Esc</b> 关闭弹窗。</li><li>右下角圆形按钮：快捷操作和待办，手机上最方便。</li><li>手机扫码：仓储页点「扫码出入库」，扫码枪或摄像头都可以。</li><li>重要单据不能删，只能作废或红冲；基础资料删除后 30 天内可恢复。</li><li>灰色文字或橙色虚线按钮表示这一步归别的岗位。</li></ul></div></div>
  <div class="card"><h3>一张订单怎么走完</h3>${tbl(['环节', '谁来做', '规则'], flow.map((r) => `<tr><td><b>${r[0]}</b></td><td>${r[1]}</td><td>${r[2]}</td></tr>`))}</div>
  <div class="card"><h3>需要知道的边界</h3><ul class="clean">${SERVER ? '' : '<li>这是演示模式：数据是模拟的，只存在这台设备的浏览器里。切换岗位只为演示，不是登录。</li>'}<li>工资的社保个税、税额、财务报表是按参数简算的，正式申报以会计核定为准。</li><li>没有接电商平台、快递、税务、银行和企业微信，上架、开票、付款要在各自平台实际操作，再回来登记。</li><li>图片和 PDF 识别要配置多模态模型接口；文字识别不用。</li></ul></div>`;
}
