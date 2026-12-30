'use strict';
/* 资料库、回收站、备份、数据检查，以及对外开放的业务动作清单 */
const DOC_TYPES = ['订单图', '生产单', '合同', '发票', '收据', '物流单据', '客户资料', '供应商资料', '证照', '库存盘点', '员工资料', '其他'];
const seeDoc = (d) => d.by === ME || (d.type === '员工资料' ? ['boss', 'ops', 'fin'].includes(role()) : ['发票', '收据', '合同', '证照', '供应商资料'].includes(d.type) && !['boss', 'ops', 'fin', 'buyer', 'sales'].includes(role()) ? false : d.orderId ? !!order(d.orderId) && canSee(order(d.orderId)) : d.custId ? role() !== 'sales' || (cust(d.custId) || {}).owner === ME : role() !== 'sales' || d.type === '证照' || d.type === '其他');
function docAdd(v) { const n = clean(v.name); if (!n) return say('请选择文件'); if (v.orderId && !canSee(order(v.orderId))) return say('没有这张订单的权限'); const d = { id: newId('dc'), name: n.slice(0, 120), type: DOC_TYPES.includes(v.type) ? v.type : '其他', orderId: v.orderId || '', custId: v.custId || '', entityId: v.entityId || '', tags: clean(v.tags).split(/[,，、\s]+/).filter(Boolean), by: ME, date: today(), file: v.file || '', size: +v.size || 0, mime: clean(v.mime) }; DB.docs.unshift(d); log('资料', '上传 ' + n); say('已保存 ' + n); return d; }
function docTag(ids, v) { let n = 0; (ids || []).map((i) => byId('docs', i)).filter((d) => d && seeDoc(d) && (d.by === ME || ['boss', 'ops'].includes(role()))).forEach((d) => { if (DOC_TYPES.includes(v.type)) d.type = v.type; const t = clean(v.tags).split(/[,，、\s]+/).filter(Boolean); if (t.length) d.tags = [...new Set([...(d.tags || []), ...t])]; n++; }); say('已更新 ' + n + ' 份资料'); return n; }

/* ============ 回收站 ============ 只有基础资料能删；订单、凭证等重要单据只能作废或红冲 */
const BIN = { customers: '客户', suppliers: '供应商', prods: '产品', mats: '物料', designs: '核价方案', docs: '资料', quotes: '报价', stores: '店铺', contracts: '合同文本', locs: '库位', entities: '主体' };
/* 删除影响：stop 为真的有关联时不允许删，其余只提示 */
function impactOf(k, id) {
  const x = byId(k, id), L = [], n = (name, list, stop) => { if (list.length) L.push({ name, n: list.length, stop: !!stop }); }; if (!x) return L;
  if (k === 'customers') { n('订单', DB.orders.filter((o) => o.custId === id), 1); n('报价', DB.quotes.filter((o) => o.custId === id)); n('核价方案', DB.designs.filter((o) => o.custId === id)); n('资料', DB.docs.filter((o) => o.custId === id)); }
  if (k === 'suppliers') { n('采购单', DB.pos.filter((p) => p.supplier === x.name), 1); n('委外单', DB.outs.filter((p) => p.factory === x.name), 1); n('发票', DB.bills.filter((p) => p.sup === x.name), 1); n('默认供应的物料', DB.mats.filter((p) => p.supplier === x.name)); }
  if (k === 'prods') { n('在售店铺', listed(id), 1); n('在手订单', DB.orders.filter((o) => o.prodId === id && isLive(o)), 1); n('历史订单', DB.orders.filter((o) => o.prodId === id && !isLive(o))); }
  if (k === 'mats') { if (Math.abs(x.stock) > EPS || Math.abs(x.value) > EPS) L.push({ name: '库存 ' + fmt(x.stock, 1) + x.unit, n: 1, stop: true }); n('订单用料', DB.orders.filter((o) => o.bom.some((b) => b.mat === id)), 1); n('采购单', DB.pos.filter((p) => p.lines.some((l) => l.mat === id)), 1); n('出入库流水', DB.moves.filter((p) => p.mat === id), 1); n('产品配方', DB.prods.filter((p) => p.bom.some((b) => b.mat === id)), 1); n('报价', DB.quotes.filter((q) => (q.res.bom || []).some((b) => b.mat === id)), 1); }
  if (k === 'designs') { n('订单', DB.orders.filter((o) => o.designId === id), 1); n('锁定的生产版本', x.versions.filter((v) => v.locked), 1); n('产品', DB.prods.filter((p) => p.designId === id)); n('报价', DB.quotes.filter((q) => q.designId === id)); }
  if (k === 'quotes') n('已转订单', x.orderId ? [1] : [], 1); if (k === 'stores') { n('订单', DB.orders.filter((o) => o.storeId === id), 1); n('报价', DB.quotes.filter((o) => o.storeId === id), 1); n('上架记录', DB.listings.filter((o) => o.storeId === id), 1); }
  if (k === 'entities') { n('店铺', DB.stores.filter((s) => s.entity === id), 1); n('订单', DB.orders.filter((s) => s.entityId === id), 1); n('发票', DB.bills.filter((s) => s.ent === id), 1); } if (k === 'locs') { const u = locUse(x.code); if (u > 0) L.push({ name: '存放货物 ' + fmt(u, 1), n: 1, stop: true }); } if (k === 'contracts') n('已签署归档', x.status === '已归档' ? [1] : [], 1); return L;
}
const binPerm = (k, x) => can('recycle') || (x && (x.by === ME || x.owner === ME) && ['docs', 'designs', 'quotes'].includes(k));
function recycleDo(k, ids) {
  let n = 0; const bad = []; if (!BIN[k]) return say('这类单据不能删除，请作废或冲销'); for (const id of [].concat(ids || [])) { const x = byId(k, id); if (!x) continue; if (!binPerm(k, x)) return deny('recycle', '没有删除权限'); const stop = impactOf(k, id).filter((i) => i.stop), name = x.name || x.title || x.no || x.code; if (stop.length) { bad.push(`${name}（有${stop.map((s) => s.name).join('、')}）`); continue; } DB[k] = DB[k].filter((y) => y !== x); DB.recycle.unshift({ id: newId('rb'), kind: k, name, rec: x, date: today(), by: ME }); log('回收站', `删除${BIN[k]} ${name}`, false); n++; } say((n ? `已移入回收站 ${n} 项，30 天内可恢复` : '') + (bad.length ? (n ? '；' : '') + '不能删除：' + bad.join('、') : '')); return n || false;
}
function recycleBack(id) { const r = byId('recycle', id); if (!r || !binPerm(r.kind, { by: r.by, owner: r.rec.owner })) return deny('recycle', '没有恢复权限'); if (byId(r.kind, r.rec.id) || (r.rec.name && ['customers', 'suppliers', 'mats', 'stores'].includes(r.kind) && DB[r.kind].some((x) => x.name === r.rec.name))) return say('已有同名记录，不能恢复'); DB[r.kind].unshift(r.rec); DB.recycle = DB.recycle.filter((x) => x !== r); log('回收站', `恢复${BIN[r.kind]} ${r.name}`); say('已恢复 ' + r.name); return true; }
const purge = () => { DB.recycle = DB.recycle.filter((r) => days(r.date, today()) <= 30); };

/* ============ 备份与恢复 ============ */
const backupData = () => { const d = clone(DB); delete d.view; return { app: 'erp', ver: DATA_VERSION, at: new Date().toISOString(), data: d }; };
/* 恢复前先验证结构和账实，坏文件不会覆盖现有数据 */
function backupCheck(b) { if (!b || b.app !== 'erp' || !b.data) return '不是本系统的备份文件'; if (b.ver > DATA_VERSION) return '备份来自更新的版本，请先升级系统'; for (const c of COLLECTIONS) if (!Array.isArray(b.data[c]) && b.ver === DATA_VERSION) return '备份缺少数据：' + c; if (!b.data.users || !b.data.users.some((u) => u.role === 'boss' && !u.off)) return '备份里没有可用的老板账号'; return ''; }
function backupRestore(b) { if (!guard('backup')) return; const e = backupCheck(b); if (e) return say(e); const old = DB; DB = migrate(clone(b.data)); const bad = checks().filter((c) => !c[4]); if (bad.length) { DB = old; return say('备份数据账实不符（' + bad.map((c) => c[0]).join('、') + '），没有恢复'); } if (!user(ME)) ME = DB.users.find((u) => u.role === 'boss').id; log('备份', '从备份恢复，备份时间 ' + b.at, false); say('已恢复到 ' + b.at.slice(0, 16).replace('T', ' ')); return true; }
/* 数据升级：补齐新增集合和字段。旧演示数据（第 3 版及以前）结构不同，重新生成 */
function migrate(d) { for (const c of COLLECTIONS) if (!Array.isArray(d[c])) d[c] = []; d.seq = d.seq || {}; const base = defaultCfg(); d.cfg = { ...base, ...(d.cfg || {}), pricing: { ...base.pricing, ...((d.cfg || {}).pricing || {}) }, salary: { ...base.salary, ...((d.cfg || {}).salary || {}) } }; d.ver = DATA_VERSION; return d; }
/* 默认参数。放假日期不写死年份，由老板在「工厂排单」里维护 */
const defaultCfg = () => ({ people: 16, hours: 9, eff: 80, wage: 0.55, safeDays: 2, restDays: [0], tiers: [{ min: 500, days: 20, cut: '' }, { min: 200, days: 15, cut: '' }, { min: 0, days: 10, cut: '' }], hols: [], locked: '', deposit: 30, finLimit: 5000, comm: 8, commBy: '订单业务员', skuExclusive: true, skuMax: 0, skuIdle: 60, holdDays: 15, protectDays: 90, keyAmt: 50000, qcPts: 20, qcDe: 1, scanLimit: 500, reworkRate: 50,
  risky: ['私单', '私下', '别开票', '不开票便宜', '个人卡', '个人微信收', '私人账户', '返点', '回扣', '绕过公司', '不走公司', '别告诉你老板'], salary: { ssi: 10.5, free: 5000, tax: 3 }, pricing: { wasteRate: 3, profit: 35, freight: 0, vatRate: 13, plainRate: 1, usdRate: 7.1, orderQty: 300, spare: 2, bedM: 6, maxPly: 80, plyLoss: 2, rollM: 0 } });
const emptyDB = () => migrate({});

/* ============ 对外开放的业务动作 ============ 界面和服务器接口只能调用这里列出的函数 */
const COMMANDS = { designSave, designSaveMany, designCopy, designLock, quoteFrom, quoteQuick, quotePrice, prodQuote, goodsQuote, convert, quickOrder, orderAttach, asgSet, ctOk, ctEdit, sampleSend, sampleOk, cashIn, creditPass, pickDo, checkDo, packDo, pickCancel, shipDo, trackSet, invoice, closeOrder, voidOrder, afterNew, afterOk, afterBack, afterRework, afterPay,
  woPart, woSplit, poSave, poCancel, poSubmit, poApprove, poReceive, poPay, lotQc, lotReturn, billNew, billMatch, billFor, billVoid, billImport, woIssue, woExtraAsk, stepDo, woFinish, qcDo, outNew, outBack, outPay, locSave, moveLoc, scanMove, taskDo, taskCancel, countNew, countOk, countNo, holdNew,
  custSave, custImport, follow, custStar, custLink, custCredit, custClaim, chatOk, payerOk, contractSave, contractSign, supSave, matSave, prodSave, prodFromDesign, skuClaim, skuAssign, skuList, skuOff, entSave, storesAdd, storeSave, userNew, userScope, staffSave, handStart, handOk, handAll, userOff, claimNew, claimOk, claimPay, payRun, payOk, payPay, fixNew, fixAdd, fixDone, fixCheck, cfgSave,
  voucherAdd, openingSave, voucherRev, bankImport, bankMatch, bankBook, lockMonth, unlockMonth, tplSave, tplDel, inboxAdd, inboxDone, docAdd, docTag, recycleDo, recycleBack };
/* 执行一个动作。出错时把数据恢复到执行前，不留半截单据 */
/* 数据范围总闸：所有动作执行前统一核对「这条记录是不是在我的范围内」，单个动作漏写也不会越权。
 * 单据按 canSee（店铺范围、负责人）判断；客户、报价、方案、货号、合同文本按业务员归属判断 */
const mineCust = (id) => { const c = id && cust(id); return !c || role() !== 'sales' || c.owner === ME; }, okStore = (id) => !id || storeOk(id);
const SCOPE = {
  custSave: ([id]) => mineCust(id), follow: ([id]) => mineCust(id), custStar: ([id]) => mineCust(id), custLink: ([id]) => mineCust(id),
  quotePrice: ([id]) => mineQuote(id), convert: ([id]) => mineQuote(id), orderAttach: (a) => mineQuote(a[1]), prodQuote: ([, v = {}]) => mineCust(v.c) && okStore(v.s), goodsQuote: ([, v = {}]) => mineCust(v.c) && okStore(v.s), quoteQuick: ([v = {}]) => mineCust(v.custId) && okStore(v.storeId), quoteFrom: ([, v = {}]) => mineCust(v.custId) && okStore(v.storeId), quickOrder: ([v = {}]) => mineCust(v.custId) && okStore(v.storeId),
  designCopy: ([id]) => mineDesign(id), designLock: ([id]) => mineDesign(id), prodFromDesign: ([id]) => mineDesign(id), prodSave: ([id]) => { const p = id && byId('prods', id); return !p || role() !== 'sales' || !p.owner || p.owner === ME; }, skuList: ([, s]) => (s || []).every(okStore),
  contractSave: ([v = {}]) => mineCust(v.custId) && (!v.orderId || !!order(v.orderId) && canSee(order(v.orderId))), contractSign: ([id]) => { const c = byId('contracts', id); return !!c && mineCust(c.custId) && (!c.orderId || canSee(order(c.orderId))); }, docAdd: ([v = {}]) => mineCust(v.custId), custCredit: ([id]) => !!cust(id),
};
const mineQuote = (id) => { const q = id && byId('quotes', id); return !!q && (role() !== 'sales' || q.owner === ME) && okStore(q.storeId); }, mineDesign = (id) => { const d = design(id); return !!d && seeDesign(d); };
function inScope(name, args) { const f = SCOPE[name]; if (f && !f(args)) return false; const o = typeof args[0] === 'string' && args[0] ? ordOf(args[0]) : null; return !o || canSee(o); }
function exec(name, args, who) {
  const f = Object.prototype.hasOwnProperty.call(COMMANDS, name) && COMMANDS[name]; if (!f) throw new Error('没有这个动作：' + name); if (who) ME = who; if (!me() || me().off) throw new Error('账号已停用'); if (role() === 'ext') { say('外部会计只能查看'); return; }
  args = args || []; if (!inScope(name, args)) { deny(name, `无权操作：这条记录不在「${me().name}」的数据范围内`); return; }
  const before = JSON.stringify(DB); try { const r = f(...args); syncFixes(); return r; } catch (e) { DB = JSON.parse(before); throw e; }
}
