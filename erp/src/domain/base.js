'use strict';
/* 业务层基础：数据、岗位权限、单号、审计、凭证、库存。
 * domain/ 下的代码不访问页面，浏览器演示版和正式服务器运行同一份。
 * 约定：每个业务动作先 guard() 校验岗位和数据范围；失败返回 undefined 或 false 并用 say() 说明原因。 */
const { fmt, cny, pct, esc, r2, clone } = U;

let DB, ME = 'boss', SEEDING = false;
let NOW = 0;                       // 只用于生成演示数据：相对今天的天数
let say = () => {};                // 提示用户，由宿主替换：浏览器弹提示，服务器收集后返回

const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const D = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const today = () => D(NOW);
const plus = (day, n) => { const x = new Date(day + 'T00:00'); x.setDate(x.getDate() + n); return ymd(x); };
const days = (a, b) => Math.round((new Date(b + 'T00:00') - new Date(a + 'T00:00')) / 864e5);
const isDay = (s) => /^\d{4}-\d\d-\d\d$/.test(s || '') && !Number.isNaN(+new Date(s + 'T00:00'));
const sum = (a, f) => a.reduce((s, x) => s + (f ? f(x) : x), 0);
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const EPS = 0.005;
let idSeq = 0;
const newId = (p) => p + Date.now().toString(36) + (idSeq++ % 1296).toString(36).padStart(2, '0') + Math.random().toString(36).slice(2, 8);
const clean = (s) => String(s ?? '').replace(/[<>&"'`|]/g, '').trim();

/* ============ 数据集合 ============ 服务器按「集合 + id」逐条存库，新增集合要登记在这里 */
const COLLECTIONS = ['entities', 'stores', 'users', 'staff', 'suppliers', 'customers', 'mats', 'prods', 'listings', 'designs', 'quotes', 'orders', 'pos', 'wos', 'outs', 'lots', 'ships',
  'receipts', 'payments', 'invoices', 'bills', 'vouchers', 'moves', 'audit', 'counts', 'holds', 'afters', 'claims', 'payrolls', 'bank', 'fixes', 'docs', 'locs', 'whTasks', 'handovers', 'contracts', 'recycle', 'templates', 'inbox', 'kv'];
const DATA_VERSION = 4;

/* ============ 岗位与权限 ============ */
const ROLE = { boss: '老板', ops: '运营', sales: '业务员', mer: '跟单', buyer: '采购', pricer: '核价员', wh: '仓库', prod: '生产主管', qc: '质检', express: '快递对接', fin: '财务', ext: '外部会计' };
const ACCESS = {
  boss: '*',
  ops: ['home', 'ai', 'diag', 'customers', 'designs', 'pricing', 'quotes', 'orders', 'listings', 'purchase', 'outs', 'sched', 'production', 'inventory', 'items', 'shipping', 'report', 'org', 'people', 'docs', 'guide'],
  sales: ['home', 'ai', 'customers', 'designs', 'pricing', 'quotes', 'orders', 'listings', 'sched', 'inventory', 'items', 'shipping', 'docs', 'guide'],
  pricer: ['home', 'ai', 'designs', 'pricing', 'quotes', 'items', 'docs', 'guide'],
  mer: ['home', 'ai', 'orders', 'outs', 'sched', 'production', 'inventory', 'shipping', 'docs', 'guide'],
  buyer: ['home', 'ai', 'orders', 'purchase', 'outs', 'sched', 'inventory', 'items', 'production', 'docs', 'guide'],
  wh: ['home', 'ai', 'orders', 'purchase', 'outs', 'production', 'inventory', 'shipping', 'docs', 'guide'],
  prod: ['home', 'orders', 'sched', 'production', 'inventory', 'docs', 'guide'],
  qc: ['home', 'orders', 'production', 'docs', 'guide'],
  express: ['home', 'shipping', 'docs', 'guide'],
  fin: ['home', 'ai', 'diag', 'customers', 'orders', 'purchase', 'outs', 'inventory', 'finance', 'pay', 'report', 'org', 'people', 'docs', 'audit', 'guide'],
  ext: ['finance', 'guide'],
};
/* 动作 → [名称, 可操作岗位]。经手和确认分开：收款只由财务确认，收货只由仓库，质检只由质检。 */
const PERMS = {
  'cust': ['维护客户与跟进', 'boss,ops,sales'], 'design': ['保存核价方案', 'boss,ops,sales,pricer'], 'design.lock': ['锁定、解锁生产版本', 'boss,ops'], 'quote': ['报价、转订单', 'boss,ops,sales'],
  'ct.edit': ['提交、变更合同', 'boss,ops,sales'], 'ct.ok': ['审批合同', 'boss,ops'], 'asg': ['指派订单负责人', 'boss,ops,mer'], 'sample': ['打样寄样', 'mer,ops'], 'sample.ok': ['登记客户确认样品', 'sales'],
  'cash.in': ['确认收款', 'fin'], 'credit.pass': ['信用放行', 'boss'], 'void': ['作废订单', 'boss'], 'hold': ['预留现货', 'sales'], 'sku': ['认领货号、上架下架', 'boss,ops,sales'],
  'po.new': ['手工新建采购单', 'buyer'], 'po.submit': ['提交采购单', 'buyer'], 'po.approve': ['审批采购单', 'boss,fin'], 'po.receive': ['采购收货', 'wh'], 'lot.qc': ['验布', 'qc'], 'lot.return': ['不合格布退货', 'buyer'], 'po.match': ['三单匹配', 'fin'], 'po.pay': ['付款', 'fin'], 'bill': ['登记供应商发票', 'fin'],
  'item': ['维护供应商和物料', 'boss,ops,buyer'], 'prod.edit': ['维护产品和用料配方', 'boss,ops,sales,pricer'],
  'out.new': ['安排委外', 'mer,buyer'], 'out.back': ['委外回货', 'wh'], 'wo.split': ['拆分工单、分批投产', 'mer,prod'], 'wo.issue': ['按单领料、委外发料', 'wh'], 'wo.extra': ['申请补料、退料', 'prod,mer'], 'step': ['工序报工', 'prod'], 'wo.finish': ['报完工 / 返工', 'prod'], 'qc': ['成品质检', 'qc'],
  'pick': ['拣货', 'wh'], 'check': ['发货复核', 'wh,qc'], 'pack': ['打包', 'wh'], 'ship': ['装箱发货', 'wh'], 'track': ['填写运单、运费', 'wh,express'],
  'after.new': ['登记售后', 'sales,mer'], 'after.ok': ['审批售后', 'boss'], 'after.back': ['售后收回货物', 'wh'], 'after.pay': ['支付售后退款', 'fin'],
  'scan': ['扫码出入库', 'wh'], 'move.loc': ['库位调拨', 'wh'], 'loc': ['维护库位', 'boss,ops,wh'], 'count.new': ['盘点录入', 'wh'], 'count.ok': ['审批盘点差异', 'boss,fin'],
  'invoice': ['开票', 'fin'], 'close': ['结案', 'boss,fin'], 'voucher': ['手工凭证、期初余额', 'fin'], 'lock': ['月末结账', 'fin'], 'unlock': ['反结账', 'boss'],
  'claim.ok': ['审批报销', 'boss'], 'claim.pay': ['支付报销', 'fin'], 'pay.run': ['核算工资', 'fin'], 'pay.ok': ['审批工资', 'boss'], 'pay.pay': ['发放工资', 'fin'],
  'fix': ['下发、复核整改', 'boss,ops'], 'org': ['维护主体和店铺', 'boss,ops'], 'user': ['员工账号', 'boss'], 'hand': ['发起工作交接', 'boss,ops'], 'cfg': ['修改系统参数', 'boss'], 'recycle': ['批量移入回收站、恢复', 'boss,ops'], 'backup': ['备份与恢复', 'boss'],
};
const PERM = {}, PERM_NAME = {};
for (const [k, [name, roles]] of Object.entries(PERMS)) { PERM[k] = roles.split(','); PERM_NAME[k] = name; }
/* 金额可见范围：销售价、采购价、成本 */
const SEE = { sale: ['boss', 'ops', 'sales', 'fin'], buy: ['boss', 'ops', 'buyer', 'fin'], cost: ['boss', 'ops', 'sales', 'pricer', 'fin'] };

const byId = (coll, id) => DB[coll].find((x) => x.id === id);
const user = (id) => byId('users', id);
const me = () => user(ME), role = () => me().role;
const nameOf = (id) => (user(id) ? user(id).name : id || '—');
const can = (p) => PERM[p].includes(role());
const sees = (k) => SEE[k].includes(role());
const allowed = (view) => ACCESS[role()] === '*' || ACCESS[role()].includes(view);

const mat = (id) => byId('mats', id);
const cust = (id) => byId('customers', id);
const order = (id) => byId('orders', id);
const store = (id) => byId('stores', id);
const entity = (id) => byId('entities', id);
const supplier = (n) => DB.suppliers.find((s) => s.name === n) || { name: n, lead: 7, rate: 0, terms: '月结 30 天', type: '供应商' };
const taxIn = (sup) => supplier(sup).rate || 0;
const netIn = (v, rate) => r2(v / (1 + rate / 100));

function no(p) {
  DB.seq[p] = (DB.seq[p] || 0) + 1;
  const d = new Date();
  return p + String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(DB.seq[p]).padStart(3, '0');
}
function log(act, text, ok = true) { DB.audit.unshift({ id: newId('g'), t: today(), at: new Date().toISOString(), who: ME, act, text, ok }); }
function deny(p, why) { log(p, '越权或违规被拦截：' + why, false); say(why); return false; }

/* ============ 数据范围 ============ */
/* 店铺范围：账号可限定只看指定店铺，不填表示全部 */
const storeOk = (id) => { const s = me().stores; return !s || !s.length || !id || s.includes(id); };
const ASG = { mer: '跟单', buyer: '采购', qc: '质检', wh: '仓库' };
const whoOf = (o, r) => (r === 'sales' ? o.owner : (o.asg || {})[r]);
const checking = (o) => DB.ships.some((s) => s.orderId === o.id && s.status === '待复核');
/* 业务员只看自己的单；跟单、采购、质检、仓库只看分给自己的单；待复核的发货单对仓库和质检开放，因为复核必须换人 */
const canSee = (o) => { if (!storeOk(o.storeId)) return false; const r = role(), w = whoOf(o, r); return !w || w === ME || (['wh', 'qc'].includes(r) && checking(o)); };
const seeRef = (id) => !id || !!order(id) && canSee(order(id));
const myOrders = () => DB.orders.filter(canSee);
const myCusts = () => DB.customers.filter((c) => role() !== 'sales' || c.owner === ME);
/* 任意单据找到所属订单 */
function ordOf(id) {
  const o = order(id); if (o) return o;
  for (const k of ['wos', 'pos', 'outs', 'afters', 'ships']) { const x = byId(k, id); if (x) return x.orderId ? order(x.orderId) : null; }
  const l = byId('lots', id); return l ? ordOf(l.poId) : null;
}
function guard(p, id) {
  if (!can(p)) return deny(p, `「${ROLE[role()]}」无权执行「${PERM_NAME[p]}」，已记入审计日志`);
  const o = id && ordOf(id); if (!o) return true;
  if (!storeOk(o.storeId)) return deny(p, `${o.no} 不在你的店铺范围内`);
  const w = whoOf(o, role());
  return !w || w === ME || deny(p, `${o.no} 由 ${nameOf(w)} 负责，不能代为操作`);
}

/* ============ 凭证 ============ lines = [[科目, 借, 贷]…]，借贷不平直接报错，不允许落账 */
const ACCOUNTS = {
  银行存款: '资产', 应收账款: '资产', 原材料: '资产', 生产成本: '资产', 库存商品: '资产', 待认证进项税: '资产', 固定资产: '资产', 其他应收款: '资产',
  应付账款: '负债', 预收账款: '负债', 应付职工薪酬: '负债', 应交税费: '负债', 其他应付款: '负债', 短期借款: '负债',
  实收资本: '权益', 未分配利润: '权益', 主营业务收入: '收入', 其他业务收入: '收入', 主营业务成本: '费用', 销售费用: '费用', 管理费用: '费用', 财务费用: '费用', 所得税费用: '费用',
};
const bal = (a, upto) => r2(sum(DB.vouchers, (v) => (upto && v.date > upto ? 0 : sum(v.lines.filter((l) => l[0] === a), (l) => l[1] - l[2]))));
const monthLocked = (day) => !!DB.cfg.locked && day.slice(0, 7) <= DB.cfg.locked;
function post(desc, lines, ref, opt = {}) {
  lines = lines.map(([a, d, c]) => [a, r2(d || 0), r2(c || 0)]).filter((l) => l[1] || l[2]);
  if (!lines.length) return;
  for (const [a] of lines) if (!ACCOUNTS[a]) throw new Error('没有这个会计科目：' + a);
  const gap = r2(sum(lines, (l) => l[1]) - sum(lines, (l) => l[2]));
  if (Math.abs(gap) > 0.001) throw new Error('凭证借贷不平：' + desc + ' ' + gap);
  const date = opt.date || today();
  if (monthLocked(date)) throw new Error(date.slice(0, 7) + ' 已结账，不能再记账');
  const v = { id: newId('v'), no: no('记'), date, desc, lines, amt: r2(sum(lines, (l) => l[1])), ref, by: ME, ...(opt.manual ? { manual: true } : {}), ...(opt.entity ? { entity: opt.entity } : {}) };
  DB.vouchers.unshift(v); return v;
}
const voucher = (desc, dr, cr, amt, ref) => post(desc, [[dr, amt, 0], [cr, 0, amt]], ref);
const paid = (text, amt, ref) => DB.payments.unshift({ id: newId('pv'), no: no('PV'), date: today(), text, amt: r2(amt), by: ME, ref });

/* ============ 库存 ============ 同时记数量和金额；出入库只走这两个函数，账和实物才对得上 */
const free = (m) => r2(m.stock - m.reserved - (m.hold || 0));
const acct = (m) => (m.kind === '成品' ? '库存商品' : '原材料');
function move(type, m, qty, ref, lots) { DB.moves.unshift({ id: newId('mv'), date: today(), type, mat: m, qty: r2(qty), ref, who: ME, ...(lots && lots.length ? { lots } : {}) }); }
function stockIn(m, qty, amt, type, ref, loc = '收货区', lot) {
  m.stock = r2(m.stock + qty); m.value = r2(m.value + amt); if (m.stock > 0) m.price = m.value / m.stock;
  m.locs[loc] = r2((m.locs[loc] || 0) + qty); move(type, m.id, qty, ref, lot ? [lot] : []);
}
/* 出库：库位先清零散的；批次先进先出。amt 传入时按指定金额出（退货冲回原价） */
function stockOut(m, qty, type, ref, fix) {
  const amt = fix ?? (qty >= m.stock - EPS ? m.value : r2(qty * m.value / m.stock));
  m.stock = r2(m.stock - qty); m.value = r2(m.value - amt);
  let left = qty;
  Object.keys(m.locs).sort((a, b) => m.locs[a] - m.locs[b]).forEach((k) => { const t = Math.min(left, m.locs[k]); m.locs[k] = r2(m.locs[k] - t); left = r2(left - t); if (m.locs[k] <= 0) delete m.locs[k]; });
  const used = []; left = qty;
  DB.lots.filter((l) => l.mat === m.id && l.left > 0 && l.status !== '待验' && l.status !== '不合格').sort((a, b) => a.date.localeCompare(b.date)).forEach((l) => { if (left <= 0) return; const t = Math.min(left, l.left); l.left = r2(l.left - t); left = r2(left - t); used.push(l.no); });
  move(type, m.id, -qty, ref, used); return amt;
}
