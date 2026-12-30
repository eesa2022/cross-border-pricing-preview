'use strict';
/* 算料、采购、验布、供应商发票、工单、报工、质检、委外 */

/* ============ 算料 ============ */
function reserve(o) { o.bom.forEach((b) => { const m = mat(b.mat), take = Math.min(r2(b.total - b.reserved - b.issued), Math.max(0, free(m))); if (take > 0) { m.reserved = r2(m.reserved + take); b.reserved = r2(b.reserved + take); } }); }
/* 占用可用库存；还缺的减去本单在途，按供应商合并成采购草稿；齐套后下达工单 */
function mrp(o) {
  reserve(o); const short = {}, mine = DB.pos.filter((p) => p.orderId === o.id && p.status !== '已作废');
  if (!o.goods || o.trade) o.bom.forEach((b) => { const m = mat(b.mat), way = sum(mine, (p) => sum(p.lines.filter((l) => l.mat === b.mat), (l) => l.qty - (l.recv || 0))) + sum(DB.lots.filter((x) => x.mat === b.mat && x.status === '待验' && mine.some((p) => p.id === x.poId)), (x) => x.qty), lack = r2(b.total - b.reserved - b.issued - way);
    if (lack > EPS) { const pack = m.pack || 1, qty = r2(Math.ceil(lack / pack - 1e-9) * pack); (short[m.supplier] = short[m.supplier] || []).push({ mat: m.id, qty, price: r4(m.price * (1 + taxIn(m.supplier) / 100)), recv: 0, lack }); } });
  Object.entries(short).forEach(([sup, lines]) => { const p = { id: newId('p'), no: no('PO'), date: today(), orderId: o.id, supplier: sup, rate: taxIn(sup), lines, amount: r2(sum(lines, (l) => l.qty * l.price)), recvAmt: 0, retAmt: 0, taxAmt: 0, eta: plus(today(), supplier(sup).lead || 5), status: '草稿', by: '系统' }; DB.pos.unshift(p); log('算料', `订单 ${o.no} 缺料，自动生成采购草稿 ${p.no}（${lines.map((l) => mat(l.mat).name + ' ' + l.qty + mat(l.mat).unit).join('、')}）`); });
  if (o.goods) { if (o.stage === 'prep') syncStage(o); return; }
  const left = o.qty + o.scrap - sum(wosOf(o), (w) => w.qty); if (left > 0 && kitQty(o) >= left) woNew(o, left);
}
const waiting = () => DB.orders.filter((o) => isLive(o) && !['contract', 'sample', 'deposit'].includes(o.stage) && o.bom.some((b) => b.total - b.reserved - b.issued > EPS)).sort((a, b) => a.due.localeCompare(b.due));
/* 现有占用够做几件：扣掉已下达未领料的工单 */
const promised = (o, m) => sum(wosOf(o).filter((w) => w.status === '待领料'), (w) => sum(w.need.filter((n) => n.mat === m), (n) => n.qty));
function kitQty(o) { const goal = o.qty + o.scrap, open = goal - sum(wosOf(o), (w) => w.qty); return open <= 0 ? 0 : Math.max(0, Math.min(open, ...o.bom.map((b) => { const spare = b.reserved - promised(o, b.mat), need = b.total - b.issued - promised(o, b.mat); return need <= EPS || spare >= need - EPS ? open : Math.floor(open * spare / need + 1e-9); }))); }
function woNew(o, qty) {
  const all = o.qty + o.scrap, done = sum(wosOf(o), (w) => w.qty), last = done + qty >= all;
  const need = o.bom.map((b) => { const used = b.issued + promised(o, b.mat), n = last ? b.total - used : Math.min(b.total - used, b.total * qty / all); return { mat: b.mat, qty: r2(Math.max(0, n)) }; }).filter((n) => n.qty > 0);
  const w = { id: newId('w'), no: no('WO'), date: today(), orderId: o.id, qty, left: qty, cost: 0, need, status: '待领料', steps: o.procs.map(([name, rate]) => ({ name, rate: r4(rate), done: 0, logs: [] })) }; DB.wos.unshift(w); if (o.stage === 'prep') setStage(o, 'make'); log('算料', `${o.no} 物料齐套，下达工单 ${w.no}（${qty} 件）`); return w;
}
/* 分批投产：料没到齐时，先把齐套的数量下达 */
function woPart(oid, qty) { if (!guard('wo.split', oid)) return; const o = order(oid), mx = kitQty(o); qty = Math.round(+qty || 0); if (!(qty > 0) || qty > mx) return say('现有物料最多先做 ' + mx + ' 件'); const w = woNew(o, qty); syncStage(o); say('已下达 ' + w.no + '，' + qty + ' 件'); return w; }
/* 拆工单：没领料的工单拆成两张，可以一张自产一张委外 */
function woSplit(wid, qty) {
  if (!guard('wo.split', wid)) return; const w = byId('wos', wid), o = order(w.orderId); qty = Math.round(+qty || 0); if (w.status !== '待领料' || w.out) return deny('wo.split', w.no + ' 已领料或已委外，不能拆分'); if (!(qty > 0) || qty >= w.qty) return say('拆出数量要在 1 到 ' + (w.qty - 1) + ' 之间');
  const need = w.need.map((n) => ({ mat: n.mat, qty: r2(n.qty * qty / w.qty) })); w.need.forEach((n, i) => { n.qty = r2(n.qty - need[i].qty); }); w.qty -= qty; w.left = w.qty;
  const x = { ...clone(w), id: newId('w'), no: no('WO'), date: today(), qty, left: qty, need }; DB.wos.unshift(x); log('生产', `${w.no} 拆出 ${x.no} ${qty} 件`); syncStage(o); say(`已拆成 ${w.no} ${w.qty} 件和 ${x.no} ${qty} 件`); return x;
}

/* ============ 采购 ============ */
const po = (id) => byId('pos', id);
const poDue = (p) => r2(p.recvAmt - (p.retAmt || 0));
function poSave(id, v) {
  if (!guard(id ? 'po.submit' : 'po.new', id)) return; const p = id ? po(id) : null; if (p && p.status !== '草稿') return say('只有草稿可以修改'); const s = supplier(v.sup), M = {}; if (!DB.suppliers.includes(s)) return say('请选择供应商');
  for (let i = 0; i < 12; i++) { const m = v['m' + i], q = r2(+v['q' + i]); if (!m) continue; if (!mat(m)) return say('物料不存在'); if (!(q > 0)) return say('请填写「' + mat(m).name + '」的数量'); if (v['p' + i] && !(+v['p' + i] > 0)) return say('单价要大于 0'); const pr = v['p' + i] ? r4(+v['p' + i]) : r4(mat(m).price * (1 + (s.rate || 0) / 100)); if (M[m]) M[m].qty = r2(M[m].qty + q); else M[m] = { mat: m, qty: q, price: pr, recv: 0 }; }
  const lines = Object.values(M); if (!lines.length) return say('请至少选一种物料'); if (lines.some((l) => !(l.price > 0))) return say('有物料没有参考价，请填写单价'); const eta = isDay(v.eta) ? v.eta : plus(today(), s.lead || 7);
  const x = p || { id: newId('p'), no: no('PO'), date: today(), orderId: null, recvAmt: 0, retAmt: 0, taxAmt: 0, status: '草稿' }; Object.assign(x, { supplier: v.sup, rate: s.rate || 0, lines, amount: r2(sum(lines, (l) => l.qty * l.price)), lead: Math.max(0, days(today(), eta)), eta, by: ME, why: clean(v.why) });
  lines.forEach((l) => { const m = mat(l.mat); if (m.supplier === '待指定供应商') m.supplier = v.sup; }); if (!p) DB.pos.unshift(x); log('采购', `${p ? '修改' : '手工新建'} ${x.no} ${v.sup} ${cny(x.amount)}`); say(x.no + (p ? ' 已修改' : ' 已建为草稿，提交后走审批')); return x;
}
function poCancel(id) { if (!guard('po.submit', id)) return; const p = po(id); if (p.status !== '草稿') return; p.status = '已作废'; log('采购', p.no + ' 草稿作废'); say(p.no + ' 已作废' + (p.orderId ? '，订单缺料仍在，系统会重新算料' : '')); if (p.orderId) mrp(order(p.orderId)); return true; }
function poSubmit(pid) { if (!guard('po.submit', pid)) return; const p = po(pid); if (p.status !== '草稿') return; if (!DB.suppliers.some((s) => s.name === p.supplier)) return say(p.no + ' 还没有指定供应商，请先点「修改」选择供应商'); p.status = '待审批'; p.by = ME; log('采购', p.no + ' 提交审批，金额 ' + cny(p.amount)); say(p.no + ' 已提交审批'); return true; }
function poApprove(pid) { if (!guard('po.approve')) return; const p = po(pid); if (p.status !== '待审批') return; if (role() === 'fin' && p.amount > DB.cfg.finLimit) return deny('po.approve', `超过 ${cny(DB.cfg.finLimit)} 的采购单须老板审批`); if (p.by === ME) return deny('po.approve', '不能审批自己提交的采购单'); p.status = '待到货'; p.approver = ME; p.eta = plus(today(), p.lead || supplier(p.supplier).lead || 5); log('采购', p.no + ' 审批通过'); say(p.no + ' 已审批，等待到货'); return true; }
/* 收货：可分批；每行都建批次。面料先验后用，其他物料免检 */
function poReceive(pid, got, loc) {
  if (!guard('po.receive', pid)) return; const p = po(pid); let amt = 0, net = 0, goods = 0, test = 0; if (!['待到货', '部分到货'].includes(p.status)) return; loc = clean(loc) || '收货区';
  p.lines.forEach((l, i) => { const left = r2(l.qty - (l.recv || 0)), q = r2(Math.max(0, Math.min(left, got ? +got[i] || 0 : left))); if (!q) return; const m = mat(l.mat), v = r2(q * l.price), nv = netIn(v, p.rate), fab = m.kind === '面料', lot = { id: newId('l'), no: no('LOT'), date: today(), mat: m.id, poId: p.id, qty: q, left: q, price: l.price, rate: p.rate, status: fab ? '待验' : '免检' };
    DB.lots.unshift(lot); stockIn(m, q, nv, '采购入库', p.no, loc, lot.no); amt = r2(amt + v); net = r2(net + nv); if (m.kind === '成品') goods = r2(goods + nv); l.recv = r2((l.recv || 0) + q); if (fab) { m.hold = r2((m.hold || 0) + q); test++; } if (loc === '收货区') DB.whTasks.unshift({ id: newId('wt'), no: no('RW'), type: '上架', mat: m.id, qty: q, from: loc, ref: p.no, status: '待办', date: today() }); });
  if (!amt) return say('请填写本次到货数量'); p.recvAmt = r2(p.recvAmt + amt); p.taxAmt = r2((p.taxAmt || 0) + amt - net); p.recvDate = today(); p.status = p.lines.every((l) => l.recv >= l.qty - EPS) ? '已入库' : '部分到货';
  post('采购入库 ' + p.no, [['原材料', net - goods, 0], ['库存商品', goods, 0], ['待认证进项税', amt - net, 0], ['应付账款', 0, amt]], p.no); log('收货', p.no + ' 到货入库 ' + cny(amt) + (p.status === '部分到货' ? '（部分到货）' : '')); waiting().forEach(mrp); say(p.no + ' ' + p.status + (test ? '，面料待质检验布后才能领用' : '')); return true;
}
function poMatch(pid, inv) {
  if (!guard('po.match')) return; const p = po(pid); inv = r2(+inv); if (p.status !== '已入库') return deny('po.match', p.no + ' 还没到齐，不能对账'); if (DB.lots.some((l) => l.poId === pid && ['待验', '不合格'].includes(l.status))) return deny('po.match', p.no + ' 还有面料未验布或未退货，不能对账');
  if (Math.abs(inv - poDue(p)) > 0.01) { p.diff = r2(inv - poDue(p)); log('三单匹配', `${p.no} 发票金额 ${cny(inv)} 与实际入库金额 ${cny(poDue(p))} 不一致，已拦截付款`, false); say(`发票金额与入库金额不一致（相差 ${cny(Math.abs(p.diff))}），不能付款，请采购核对`); return false; }
  delete p.diff; p.status = '已对账'; p.invoice = inv; log('三单匹配', p.no + ' 采购单、入库单、发票一致'); say(p.no + ' 三单一致，可以付款'); return true;
}
function poPay(pid) { if (!guard('po.pay')) return; const p = po(pid); if (p.status !== '已对账') return deny('po.pay', p.no + ' 还没有完成三单匹配'); p.status = '已付款'; p.payDate = today(); if (poDue(p) > 0) { paid(p.no + ' 货款 ' + p.supplier, poDue(p), p.no); voucher('支付货款 ' + p.no, '应付账款', '银行存款', poDue(p), p.no); } log('付款', p.no + ' 付款 ' + cny(poDue(p))); say(p.no + ' 已付款'); return true; }

/* 验布：四分制，每百米不超过规定分数且色差合格；不合格的布锁住，不能领用 */
function lotQc(id, m, pts, de) {
  if (!guard('lot.qc', id)) return; const l = byId('lots', id), f = mat(l.mat); if (l.status !== '待验') return; if (!(+m > 0)) return say('请填写抽检米数'); Object.assign(l, { m: +m, pts: +pts || 0, de: +de || 0, by: ME }); l.per = r2(l.pts / l.m * 100);
  if (l.per <= DB.cfg.qcPts && l.de <= DB.cfg.qcDe) { l.status = '合格'; f.hold = r2(f.hold - l.qty); log('验布', `${l.no} ${f.name} 合格（${l.per} 分/百米，色差 ${l.de}）`); waiting().forEach(mrp); say('验布合格，已放行使用'); }
  else { l.status = '不合格'; log('验布', `${l.no} ${f.name} 不合格（${l.per} 分/百米，色差 ${l.de}），已锁定`, false); say('验布不合格，这批布已锁定，等采购退货'); } return true;
}
function lotReturn(id) {
  if (!guard('lot.return', id)) return; const l = byId('lots', id), m = mat(l.mat), p = po(l.poId), v = r2(l.qty * l.price), nv = netIn(v, l.rate || 0); if (l.status !== '不合格') return;
  m.hold = r2(m.hold - l.qty); stockOut(m, l.qty, '不合格退货', l.no, nv); l.status = '已退货'; l.left = 0; p.retAmt = r2((p.retAmt || 0) + v); p.taxAmt = r2(p.taxAmt - (v - nv)); post('退货冲应付 ' + l.no, [['应付账款', v, 0], ['原材料', 0, nv], ['待认证进项税', 0, v - nv]], p.no); log('退货', `${l.no} 退回 ${p.supplier} ${l.qty} 米，冲减应付 ${cny(v)}`, false); if (p.orderId) mrp(order(p.orderId)); say('已退货并冲减应付，缺料已重新生成采购草稿'); return true;
}

/* 供应商发票：专票税额转为可抵扣进项，普票和无票的税额计入费用 */
const billDoc = (id) => po(id) || byId('outs', id);
const defEnt = (d) => (d && d.orderId ? order(d.orderId).entityId : (DB.entities.find((e) => e.tax === '一般纳税人') || DB.entities[0]).id);
const billDue = (d) => (d.factory ? outDue(d) : poDue(d));
const billable = () => [...DB.pos.filter((p) => p.status === '已入库'), ...DB.outs.filter((x) => x.status === '待付加工费' && !x.billed)];
function billNew(v) {
  if (!guard('bill')) return; const code = clean(v.code), amt = r2(+v.amt), rate = v.type === '专票' ? +v.rate || 0 : 0, sup = clean(v.sup); if (v.type !== '无票收据' && !code) return say('请填写发票号'); if (!(amt > 0) || !sup) return say('请填写供应商和金额'); if (code && DB.bills.some((b) => b.code === code && b.status !== '已作废')) return deny('bill', '发票号 ' + code + ' 已登记过，不能重复');
  const b = { id: newId('bl'), code: code || '收据', date: isDay(v.date) ? v.date : today(), sup, type: v.type, ent: v.ent || defEnt(), rate, amt, tax: r2(amt - netIn(amt, rate)), status: '待匹配', ref: '' }; DB.bills.unshift(b); log('进项发票', `${sup} ${b.type} ${b.code} ${cny(amt)}`); say('已登记发票'); return b;
}
function billMatch(bid, did) {
  if (!guard('po.match')) return; const b = byId('bills', bid), d = billDoc(did); if (!b || !d || ['已匹配', '已作废'].includes(b.status)) return; if ((d.factory || d.supplier) !== b.sup) return deny('po.match', `发票开票方「${b.sup}」与 ${d.no} 的供应商不一致`);
  if (d.factory) { if (d.status !== '待付加工费' || d.billed) return; if (Math.abs(b.amt - outDue(d)) > 0.01) { b.status = '有差异'; b.ref = d.no; log('发票匹配', `${b.code} ${cny(b.amt)} 与 ${d.no} 应付 ${cny(outDue(d))} 不符`, false); say('发票与应付加工费相差 ' + cny(Math.abs(b.amt - outDue(d))) + '，不能付款'); return false; } d.billed = true; log('发票匹配', d.no + ' 与发票 ' + b.code + ' 一致'); say(d.no + ' 发票一致，质检合格后可以付款'); }
  else if (!poMatch(did, b.amt)) { if (d.diff) { b.status = '有差异'; b.ref = d.no; } return false; }
  b.status = '已匹配'; b.ref = d.no; const t = d.taxAmt || 0, use = b.type === '专票' && entity(b.ent).tax === '一般纳税人' ? Math.min(b.tax, t) : 0; d.taxDone = true; b.use = r2(use); if (t > 0) post((use ? '进项税认证 ' : '不可抵扣税额 ') + b.code, [['应交税费', use, 0], ['管理费用', t - use, 0], ['待认证进项税', 0, t]], d.no); return true;
}
/* 登记并立即匹配一张单据；匹配不上时发票仍留在进项发票里 */
function billFor(did, v) { const d = billDoc(did); if (!d) return; const b = billNew({ ...v, sup: d.factory || d.supplier }); return b && billMatch(b.id, did); }
function billVoid(id) { if (!guard('bill')) return; const b = byId('bills', id); if (b.status === '已匹配') return deny('bill', '已匹配的发票不能作废'); b.status = '已作废'; const p = DB.pos.find((x) => x.no === b.ref); if (p) delete p.diff; log('进项发票', b.code + ' 作废'); say('已作废，可以重新登记'); return true; }
function billImport(t) {
  if (!guard('bill')) return; let n = 0, k = 0; const bad = []; String(t || '').split(/\n+/).filter((x) => x.trim()).forEach((l) => { const [code, sup, amt, type, rate, date] = l.split(/[,，\t]/).map((x) => (x || '').trim()); if (!/^[\d.]+$/.test(amt || '')) { if (!/发票号/.test(l)) bad.push(code); return; } const b = billNew({ code, sup, amt, type: ['专票', '普票', '无票收据'].includes(type) ? type : '专票', rate: parseFloat(rate) || 0, date }); if (!b) { bad.push(code); return; } n++; const c = billable().filter((d) => (d.factory || d.supplier) === sup && Math.abs(billDue(d) - b.amt) < 0.011); if (c.length === 1) { b.ent = defEnt(c[0]); if (billMatch(b.id, c[0].id)) k++; } });
  say(`登记 ${n} 张，自动匹配 ${k} 张` + (bad.length ? '，未登记：' + bad.join('、') : '')); return n;
}

/* ============ 工单 ============ */
const wo = (id) => byId('wos', id);
/* 成本归集到工单，同时进订单在产 */
function addCost(o, w, v, k) { w.cost = r2(w.cost + v); o.wip = r2(o.wip + v); o.actual[k] = r2(o.actual[k] + v); }
function woIssue(wid) {
  if (!guard('wo.issue', wid)) return; const w = wo(wid), o = order(w.orderId); let cost = 0; if (w.status !== '待领料') return; if (w.need.some((n) => (o.bom.find((b) => b.mat === n.mat) || { reserved: 0 }).reserved < n.qty - EPS)) return deny('wo.issue', w.no + ' 物料不齐，不能领料');
  w.need.forEach((n) => { const m = mat(n.mat), b = o.bom.find((x) => x.mat === n.mat); m.reserved = r2(m.reserved - n.qty); b.reserved = r2(b.reserved - n.qty); b.issued = r2(b.issued + n.qty); n.out = n.qty; cost = r2(cost + stockOut(m, n.qty, w.out ? '委外发料' : '生产领料', w.no)); }); addCost(o, w, cost, 'material'); w.status = w.out ? '委外中' : '生产中'; w.start = today(); if (w.out) byId('outs', w.out.id).status = '委外中';
  voucher((w.out ? '委外发料 ' : '生产领料 ') + w.no, '生产成本', '原材料', cost, o.no); log('领料', `${w.no} 按用料清单${w.out ? '发料给 ' + w.out.factory : '领料'}，金额 ${cny(cost)}`); syncStage(o); say(w.no + ' 已' + (w.out ? '发料' : '领料') + '，凭证已生成'); return true;
}
/* 补料、退料：先由生产或跟单申请，仓库确认后出入库 */
function woExtraAsk(wid, m, qty, why) { if (!guard('wo.extra', wid)) return; const w = wo(wid); qty = r2(+qty); why = clean(why); if (!['生产中', '委外中', '返工中'].includes(w.status)) return say('只有生产中的工单可以补退料'); if (!mat(m) || !qty || !why) return say('请填写物料、数量和原因'); if (qty < 0 && -qty > ((w.need.find((n) => n.mat === m) || {}).out || 0)) return say('退料不能超过已领数量'); DB.whTasks.unshift({ id: newId('wt'), no: no('RW'), type: qty > 0 ? '补料' : '退料', mat: m, qty: Math.abs(qty), woId: wid, orderId: w.orderId, ref: w.no, why, status: '待办', date: today(), by: ME }); log('补退料', `${w.no} 申请${qty > 0 ? '补料' : '退料'} ${mat(m).name} ${Math.abs(qty)}：${why}`, qty < 0); say('已提交，等仓库处理'); return true; }
function extraDo(t) {
  const w = wo(t.woId), o = order(w.orderId), m = mat(t.mat); let n = w.need.find((x) => x.mat === m.id); if (!n) { n = { mat: m.id, qty: 0, out: 0 }; w.need.push(n); }
  if (t.type === '补料') { if (free(m) < t.qty - EPS) return say(m.name + ' 可用只有 ' + fmt(free(m), 1) + m.unit); const v = stockOut(m, t.qty, '生产补料', w.no); n.out = r2((n.out || 0) + t.qty); addCost(o, w, v, 'material'); voucher('生产补料 ' + w.no, '生产成本', '原材料', v, o.no); }
  else { const v = Math.min(w.cost, r2(t.qty * m.price)); stockIn(m, t.qty, v, '生产退料', w.no); n.out = r2(n.out - t.qty); addCost(o, w, -v, 'material'); voucher('生产退料 ' + w.no, '原材料', '生产成本', v, o.no); } return true;
}
/* 工序报工：后道不能超过前道已完成数，全部工序做齐才能报完工 */
const stepMax = (w, i) => (i ? w.steps[i - 1].done : w.qty) - w.steps[i].done;
const teamOf = (n) => { const t = DB.staff.filter((s) => s.share); return (t.find((s) => (s.match || '').split(',').some((k) => k && n.includes(k))) || t[t.length - 1] || {}).id; };
function stepDo(wid, i, qty, who) {
  if (!guard('step')) return; const w = wo(wid); if (w.status !== '生产中') return; qty = Math.round(+qty || 0);
  if (i === 'all') { w.steps.forEach((s) => { const q = w.qty - s.done; if (q > 0) { s.done = w.qty; s.logs.push({ date: today(), qty: q, who: teamOf(s.name), by: ME }); } }); log('报工', w.no + ' 补报全部剩余工序'); say('全部工序已报齐，可以报完工'); return true; }
  const s = w.steps[+i], mx = stepMax(w, +i); if (!(qty > 0)) return say('请填写数量'); if (qty > mx) return deny('step', `${w.no}「${s.name}」最多还能报 ${mx} 件` + (+i ? `（上道工序只完成 ${w.steps[i - 1].done} 件）` : '')); s.done += qty; s.logs.push({ date: today(), qty, who: who || teamOf(s.name), by: ME }); log('报工', `${w.no} ${s.name} ${qty} 件`); say(`${s.name} 已报 ${s.done} / ${w.qty} 件`); return true;
}
function woFinish(wid) {
  if (!guard('wo.finish')) return; const w = wo(wid), o = order(w.orderId);
  if (w.status === '返工中') { const add = r2(w.defect * o.est.proc * DB.cfg.reworkRate / 100); addCost(o, w, add, 'labor'); voucher('返工人工 ' + w.no, '生产成本', '应付职工薪酬', add, o.no); w.status = '待质检'; log('返工', `${w.no} 返工 ${w.defect} 件完成，追加人工 ${cny(add)}`); syncStage(o); say('返工完成，等待质检复检'); return true; }
  if (w.status !== '生产中') return; const s = w.steps.find((x) => x.done < w.qty); if (s) return deny('wo.finish', `${w.no}「${s.name}」只报了 ${s.done} / ${w.qty} 件，不能报完工`);
  const v = r2(o.est.proc * w.qty); addCost(o, w, v, 'labor'); voucher('计提计件工资 ' + w.no, '生产成本', '应付职工薪酬', v, o.no); w.status = '待质检'; w.done = today(); log('完工', `${w.no} 报完工 ${w.qty} 件`); syncStage(o); say(w.no + ' 已报完工，等待质检'); return true;
}
/* 质检：合格部分先入待发，不合格的返工或报废。报废的件数自动补料补产 */
function qcDo(wid, bad, scrap = 0, note = '') {
  if (!guard('qc', wid)) return; const w = wo(wid), o = order(w.orderId); if (w.status !== '待质检') return say(w.no + ' 还没有报完工'); bad = Math.max(0, Math.round(+bad || 0)); scrap = Math.max(0, Math.round(+scrap || 0)); if (bad + scrap > w.left) return say('不合格数超过待检 ' + w.left + ' 件'); const good = w.left - bad - scrap;
  o.qcLog.push({ date: today(), wo: w.no, n: w.left, defect: bad + scrap, scrap, note: clean(note), by: ME });
  if (good > 0) { const v = good + scrap === w.left ? w.cost : r2(w.cost * good / w.left); w.cost = r2(w.cost - v); o.wip = r2(o.wip - v); o.fgQty += good; o.fgVal = r2(o.fgVal + v); voucher('完工入库 ' + w.no, '库存商品', '生产成本', v, o.no); }
  else if (scrap === w.left && w.cost > 0) { voucher('整批报废 ' + w.no, '管理费用', '生产成本', w.cost, o.no); o.actual.loss = r2(o.actual.loss + w.cost); o.wip = r2(o.wip - w.cost); w.cost = 0; }
  w.left -= good + scrap; w.defect = bad; w.good = (w.good || 0) + good;
  if (scrap) { const all = o.qty + o.scrap; o.bom.forEach((b) => { const t = b.total / all * scrap; b.total = r2(b.total + (/米|公斤/.test(mat(b.mat).unit) ? Math.ceil(t * 10 - 1e-6) / 10 : Math.ceil(t - 1e-6))); }); o.scrap += scrap; }
  w.status = bad ? '返工中' : '已完工'; if (!bad) w.end = today(); if (scrap) mrp(o); if (w.out && !bad) { const x = byId('outs', w.out.id); x.qcOk = true; }
  log('质检', `${w.no} 合格 ${good} 件` + (bad ? `，返工 ${bad} 件` : '') + (scrap ? `，报废 ${scrap} 件，已补料` : ''), !(bad + scrap)); syncStage(o); say(`合格 ${good} 件转待发货` + (bad ? `，${bad} 件返工` : '') + (scrap ? `，${scrap} 件报废，已自动补料补产` : '')); return true;
}

/* ============ 委外 ============ 发料走领料，回货分批，超耗从加工费里扣 */
function outNew(wid, factory, fee, loss = 1) {
  if (!guard('out.new', wid)) return; const w = wo(wid), o = order(w.orderId); fee = r2(+fee); if (w.status !== '待领料' || w.out) return deny('out.new', w.no + ' 已领料或已委外'); if (!DB.suppliers.some((s) => s.name === factory && s.type === '加工厂')) return say('请选择加工厂'); if (!(fee > 0)) return say('请填写加工费');
  const x = { id: newId('ow'), no: no('WW'), date: today(), orderId: o.id, woId: wid, factory, fee, rate: taxIn(factory), taxAmt: 0, loss: Math.max(0, +loss || 0), qty: w.qty, back: 0, left: 0, deduct: 0, status: '待发料', log: [] }; DB.outs.unshift(x); w.out = { id: x.id, factory }; log('委外', `${x.no} ${o.no} ${w.qty} 件委托 ${factory} 加工，${cny(fee)}/件`); say('已安排委外，等仓库发料'); return x;
}
const outFab = (w) => w.need.find((n) => mat(n.mat).kind === '面料');
const outStd = (x) => { const w = wo(x.woId), f = outFab(w); return f ? r2(f.qty * (1 + x.loss / 100)) : 0; };
const outDue = (x) => r2(x.fee * x.back - x.deduct);
function outBack(id, qty, left) {
  if (!guard('out.back', id)) return; const x = byId('outs', id), o = order(x.orderId), w = wo(x.woId); if (!['委外中', '部分回货'].includes(x.status)) return; qty = Math.max(0, Math.min(x.qty - x.back, Math.round(+qty || 0))); if (!qty) return say('请填写回货件数');
  const fee = r2(x.fee * qty), fn = netIn(fee, x.rate); x.back += qty; x.log.push({ date: today(), qty }); addCost(o, w, fn, 'labor'); x.taxAmt = r2(x.taxAmt + fee - fn); post('委外加工费 ' + x.no, [['生产成本', fn, 0], ['待认证进项税', fee - fn, 0], ['应付账款', 0, fee]], o.no);
  if (x.back < x.qty) { x.status = '部分回货'; log('委外', `${x.no} 回货 ${qty} 件，剩 ${x.qty - x.back}`); say(`已回货 ${qty} 件，还差 ${x.qty - x.back} 件`); return true; }
  const n = outFab(w); if (n) { const m = mat(n.mat), out = n.out || n.qty; left = r2(Math.max(0, Math.min(out, +left || 0))); if (left > 0) { const v = r2(left * m.price); stockIn(m, left, v, '委外退料', x.no); voucher('委外退回余料 ' + x.no, '原材料', '生产成本', v, o.no); addCost(o, w, -v, 'material'); } const used = r2(out - left), std = outStd(x), over = r2(Math.max(0, used - std)); Object.assign(x, { left, used, std });
    if (over > 0) { x.deduct = Math.min(r2(over * m.price), r2(x.fee * x.back)); const dn = netIn(x.deduct, x.rate); addCost(o, w, -dn, 'labor'); x.taxAmt = r2(x.taxAmt - (x.deduct - dn)); post('委外超耗扣款 ' + x.no, [['应付账款', x.deduct, 0], ['生产成本', 0, dn], ['待认证进项税', 0, x.deduct - dn]], o.no); } }
  x.status = '待付加工费'; x.done = today(); w.status = '待质检'; waiting().forEach(mrp); syncStage(o); log('委外', `${x.no} 回齐 ${x.qty} 件，应付加工费 ${cny(outDue(x))}` + (x.deduct ? `（已扣超耗 ${cny(x.deduct)}）` : '')); say('已回齐，转质检' + (x.deduct ? '；超耗扣款 ' + cny(x.deduct) : '')); return true;
}
function outPay(id) { if (!guard('po.pay')) return; const x = byId('outs', id); if (x.status !== '待付加工费') return; if (!x.qcOk) return deny('po.pay', x.no + ' 成品还没质检合格，不能付加工费'); if (!x.billed) return deny('po.pay', x.no + ' 还没登记加工费发票，不能付款'); x.status = '已付款'; x.payDate = today(); paid(x.no + ' 加工费 ' + x.factory, outDue(x), x.no); voucher('支付加工费 ' + x.no, '应付账款', '银行存款', outDue(x), x.no); log('付款', x.no + ' 加工费 ' + cny(outDue(x))); say('已付加工费'); return true; }
