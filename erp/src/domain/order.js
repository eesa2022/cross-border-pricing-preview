'use strict';
/* 订单、合同、收款、发货、售后。
 * 订单台账分四个余额，和总账一一对应：wip 在产成本、fgVal 待发成品成本、adv 预收、ar 应收。
 * 一张订单可以拆多张工单、分批完工、分批发货、分期收款。 */

const STAGES = [['contract', '合同审批'], ['sample', '打样确认'], ['deposit', '待定金'], ['prep', '备料中'], ['make', '生产中'], ['qc', '待质检'], ['rework', '返工中'], ['ship', '待发货'], ['collect', '待收尾款'], ['bill', '待开票结案'], ['done', '已结案'], ['void', '已作废']];
const stageName = (s) => STAGES.find((x) => x[0] === s)[1];
const isLive = (o) => !['done', 'void'].includes(o.stage);
const wosOf = (o) => DB.wos.filter((w) => w.orderId === o.id && w.status !== '已作废');
const shipsOf = (o) => DB.ships.filter((s) => s.orderId === o.id && s.status !== '已取消');
const picking = (o) => sum(shipsOf(o).filter((s) => s.status !== '已发货'), (s) => s.qty);
/* 现在能拣的数量：自产看待发成品，现货和贸易单看已占用库存 */
const pickable = (o) => (o.goods ? Math.max(0, Math.floor(o.bom[0].reserved + EPS)) : o.fgQty) - picking(o);
/* 还欠多少：应收 + 未发货部分 − 预收 */
const owed = (o) => r2(o.ar + (o.amount - o.shippedAmt) - o.adv);
const netOf = (o) => r2(o.amount / (1 + o.tax / 100));
const custOpen = (cid, except) => r2(sum(DB.orders.filter((o) => o.custId === cid && o.id !== except && o.stage !== 'void'), (o) => o.ar));
const setStage = (o, s) => { o.stage = s; };

/* 生产开始后的状态由工单、成品和发货记录推出，不手工改 */
function syncStage(o) {
  if (['contract', 'sample', 'deposit', 'void', 'done'].includes(o.stage)) return;
  const ws = wosOf(o), any = (s) => ws.some((w) => w.status === s);
  if (o.shipped >= o.qty) return setStage(o, o.ar > EPS ? 'collect' : 'bill');
  if (pickable(o) > 0 || picking(o) > 0) return setStage(o, 'ship');
  setStage(o, any('待质检') ? 'qc' : any('返工中') ? 'rework' : ws.some((w) => w.left > 0) ? 'make' : 'prep');
}

/* 付款计划：pre 生产前、ship 发货前、after 发货后。默认按客户信用推出，可逐单修改 */
const planOf = (c, dep) => (c.credit > 0 ? [{ name: '定金', pct: dep, at: 'pre' }, { name: '尾款', pct: 100 - dep, at: 'after', days: c.term || 30 }] : [{ name: '定金', pct: dep, at: 'pre' }, { name: '尾款', pct: 100 - dep, at: 'ship' }]);
const planPct = (o, ...at) => sum(o.plan.filter((p) => at.includes(p.at)), (p) => p.pct);
const PLAN_AT = { pre: '生产前', ship: '发货前', after: '发货后' };
const planText = (o) => o.plan.filter((p) => p.pct > 0).map((p) => `${p.name} ${p.pct}%（${PLAN_AT[p.at]}${p.at === 'after' ? ' ' + (p.days || 30) + ' 天内' : ''}）`).join('，');
/* 写法：定金 30 生产前；中期 40 发货前；尾款 30 发货后 30 */
function parsePlan(t) {
  const out = []; for (const l of String(t || '').split(/[\n；;]+/).map((x) => x.trim()).filter(Boolean)) { const m = l.match(/^(\S+?)[\s,，]*(\d+(?:\.\d+)?)\s*%?[\s,，]*(生产前|发货前|发货后)[\s,，]*(\d+)?/); if (!m) return { error: '付款计划写法不对：' + l }; out.push({ name: clean(m[1]), pct: +m[2], at: { 生产前: 'pre', 发货前: 'ship', 发货后: 'after' }[m[3]], ...(m[3] === '发货后' ? { days: +m[4] || 30 } : {}) }); }
  if (Math.abs(sum(out, (p) => p.pct) - 100) > 0.001) return { error: '付款计划各期合计要等于 100%' }; return { plan: out };
}

const CUR = { CNY: '¥', USD: '$', EUR: '€' };
/* 外币订单：按合同汇率入账；实际到账汇率不同的差额记财务费用（汇兑损益） */
function setPrice(o, price) {
  if (o.cur === 'CNY') { o.price = r2(price); o.amount = r2(o.price * o.qty); delete o.priceF; delete o.amountF; return; }
  o.priceF = r2(price / o.fx); o.amountF = r2(o.priceF * o.qty); o.amount = r2(o.amountF * o.fx); o.price = r4(o.amount / o.qty);
}

/* 新订单自动分给该岗位在手最少的人 */
const onDuty = (r) => DB.users.filter((u) => u.role === r && !u.off);
function autoAsg(storeId) {
  const load = (r, id) => DB.orders.filter((o) => o.asg && o.asg[r] === id && isLive(o)).length;
  return Object.fromEntries(Object.keys(ASG).map((r) => { const l = onDuty(r).filter((u) => !u.stores || !u.stores.length || u.stores.includes(storeId)); return [r, ((SEEDING ? l : l.slice().sort((a, b) => load(r, a.id) - load(r, b.id)))[0] || {}).id]; }));
}
function newOrder(x) {
  const o = { id: newId('o'), no: no('SO'), date: today(), contractNo: no('HT'), stage: 'contract', cur: 'CNY', fx: 1, received: 0, adv: 0, ar: 0, shipped: 0, shippedAmt: 0, wip: 0, fgQty: 0, fgVal: 0, scrap: 0, invoiced: 0, invoicedNote: '', bom: [], qcLog: [],
    actual: { material: 0, labor: 0, freight: 0, after: 0, loss: 0 }, contract: { ver: 1, status: '待审批', by: ME, date: today(), hist: [] }, asg: autoAsg(x.storeId), ...x };
  DB.orders.unshift(o); return o;
}
/* 报价转订单：价格、税率、用料、箱数直接取报价快照，不重新计算 */
function convert(qid, due, dep, opt = {}) {
  if (!guard('quote')) return; const q = byId('quotes', qid); if (!q || q.status !== '已报价') return say('该报价已转订单'); if (role() === 'sales' && q.owner !== ME) return deny('quote', q.no + ' 不是你的报价');
  if (!isDay(due) || due < today()) return say('请填写不早于今天的交期'); const cur = CUR[opt.cur] ? opt.cur : 'CNY', fx = cur === 'CNY' ? 1 : +opt.fx; if (!(fx > 0)) return say('请填写汇率');
  const c = cust(q.custId), st = store(q.storeId), goods = q.source === 'goods' || q.source === 'trade', m = goods && mat(q.res.bom[0].mat);
  if (q.source === 'goods' && sellable(m, q.owner) < q.qty) return say('现货可售只有 ' + fmt(sellable(m, q.owner), 0) + ' 件，不能成交');
  let plan = planOf(c, Math.max(0, Math.min(100, +dep || 0))); if (opt.plan) { const p = parsePlan(opt.plan); if (p.error) return say(p.error); plan = p.plan; }
  const { bom } = q.res.bom ? { bom: q.res.bom } : bomOf(q.res.req);
  const o = newOrder({ quoteId: q.id, quoteNo: q.no, custId: q.custId, storeId: q.storeId, entityId: st.entity, owner: q.owner, name: q.name, spec: q.res.spec, qty: q.qty, kind: q.kind, tax: q.tax, due, plan, cur, fx, goods, trade: q.source === 'trade',
    designId: q.designId || '', designVer: q.designVer || 0, prodId: q.prodId || '', res: q.res, bom: bom.map((b) => ({ ...b, reserved: 0, issued: 0 })), procs: q.res.procs, est: { unit: r2(q.res.cost.cost), total: r2(q.res.cost.cost * q.qty), proc: r4(sum(q.res.procs, (p) => p[1])), freight: r2((q.freight || 0) * q.qty) }, perCtn: q.res.pkg.perCtn, cartons: q.res.pkg.cartons, sample: opt.sample && !goods ? { round: 1, status: '待寄样', log: [] } : null });
  setPrice(o, q.price); const p = q.prodId && byId('prods', q.prodId); if (p) o.skuOwner = p.owner || '';
  q.status = '已转订单'; q.orderNo = o.no; q.orderId = o.id;
  if (goods) { const h = DB.holds.find((x) => x.mat === m.id && x.owner === o.owner); if (h) { h.qty = r2(h.qty - o.qty); if (h.qty <= 0) DB.holds = DB.holds.filter((x) => x !== h); } reserve(o); }
  log('订单', `报价 ${q.no} 转订单 ${o.no}，合同 ${o.contractNo}，金额 ${cny(o.amount)}`); say('已生成订单 ' + o.no + ' 和合同 ' + o.contractNo + '，等待合同审批'); return o;
}
/* 手机极简建单：客户、产品、数量、交期。价格和用料之后补，补齐前不能审批 */
function quickOrder(f) {
  if (!guard('quote')) return; const c = cust(f.custId), qty = Math.round(+f.qty || 0), st = store(f.storeId) || DB.stores.find((s) => storeOk(s.id)); if (!c || (role() === 'sales' && c.owner !== ME)) return say('请选择客户'); if (!clean(f.name) || !(qty > 0)) return say('请填写产品和数量'); if (!isDay(f.due) || f.due < today()) return say('请选择交期');
  const o = newOrder({ quoteId: '', quoteNo: '', custId: c.id, storeId: st.id, entityId: st.entity, owner: c.owner, name: clean(f.name), spec: clean(f.name), qty, kind: defaultKind(st.id), tax: 0, due: f.due, plan: planOf(c, DB.cfg.deposit), price: 0, amount: 0, procs: [], est: { unit: 0, total: 0, proc: 0, freight: 0 }, perCtn: 1, cartons: 0, todo: true, note: clean(f.note) });
  o.contract.status = '待补报价'; log('订单', o.no + ' 极简建单：' + o.name + ' × ' + qty); say('已建单 ' + o.no + '，补上报价后才能审批合同'); return o;
}
/* 把报价补到极简订单上 */
function orderAttach(oid, qid) {
  if (!guard('quote', oid)) return; const o = order(oid), q = byId('quotes', qid); if (!o.todo) return say('这张订单已有报价'); if (!q || q.status !== '已报价' || q.custId !== o.custId) return say('请选择同一客户的有效报价');
  if (q.qty !== o.qty) return say(`报价数量 ${q.qty} 与订单数量 ${o.qty} 不一致，请按订单数量重新报价`);
  const keep = { note: o.note, due: o.due }, x = convert(qid, o.due < today() ? today() : o.due, DB.cfg.deposit); if (!x) return;
  const { id, no: n, contractNo, date, asg } = o; DB.orders = DB.orders.filter((y) => y !== x && y !== o); Object.assign(x, { id, no: n, contractNo, date, asg, note: keep.note }); q.orderNo = n; q.orderId = id; DB.orders.unshift(x); log('订单', n + ' 补上报价 ' + q.no); say('已补上报价，等待合同审批'); return x;
}
function asgSet(oid, v) {
  if (!guard('asg')) return; const o = order(oid), ch = [];
  Object.keys(ASG).forEach((r) => { if (v[r] && v[r] !== o.asg[r] && onDuty(r).some((u) => u.id === v[r])) { ch.push(ASG[r] + ' ' + nameOf(o.asg[r]) + ' → ' + nameOf(v[r])); o.asg[r] = v[r]; } });
  if (!ch.length) return say('没有变化'); log('指派', o.no + ' ' + ch.join('，')); say('已改派：' + ch.join('，')); return true;
}

/* ============ 合同 ============ 待审批 → 已生效 / 已驳回；生效后改价格、数量、交期走变更审批 */
const ctMargin = (o, price = o.price) => { const n = price / (1 + o.tax / 100); return n ? (n - o.est.unit - (o.est.freight || 0) / o.qty) / n : 0; };
const ctText = (o, p) => [p.price !== o.price ? `单价 ${cny(o.price)} → ${cny(p.price)}` : '', p.qty !== o.qty ? `数量 ${o.qty} → ${p.qty}` : '', p.due !== o.due ? `交期 ${o.due} → ${p.due}` : '', p.plan ? '付款计划调整' : ''].filter(Boolean).join('，') || '条款不变';
function ctOk(oid, ok, why) {
  if (!guard('ct.ok')) return; const o = order(oid), c = o.contract, p = c.pending; if (!p && c.status !== '待审批') return say(o.todo ? '还没有报价，不能审批' : '没有待审批的合同');
  if ((p ? p.by : c.by) === ME) return deny('ct.ok', '不能审批自己提交的合同'); if (!ok && !clean(why)) return say('请填写驳回原因');
  c.hist.push({ ver: p ? c.ver + 1 : c.ver, date: today(), by: ME, ok: !!ok, text: (p ? '变更：' + ctText(o, p) : '首次签订') + (why ? '；' + clean(why) : '') });
  if (p) { delete c.pending; if (ok) { c.ver++; applyChange(o, p); } }
  else { c.status = ok ? '已生效' : '已驳回'; c.why = clean(why); if (ok) { setStage(o, o.sample ? 'sample' : 'deposit'); lockDesign(o); depositOk(o); } }
  log('合同', o.contractNo + (p ? ' 变更' : '') + (ok ? ' 审批通过' : ' 驳回：' + why), !!ok); say(ok ? (p ? '变更已生效' : '合同已生效，转' + stageName(o.stage)) : '已驳回，退回业务修改'); return true;
}
/* 合同生效即锁定对应的核价版本 */
function lockDesign(o) { const d = o.designId && design(o.designId), v = d && verOf(d, o.designVer); if (v && !v.locked) v.locked = today(); }
function applyChange(o, p) {
  if (p.qty !== o.qty) reBom(o, p.qty);
  o.qty = p.qty; o.due = p.due; if (p.plan) o.plan = p.plan; setPrice(o, p.price); if (o.res) o.est.total = r2(o.est.unit * o.qty);
  depositOk(o); if (o.stage === 'prep') mrp(o);
}
/* 数量变更：按同一版方案、同样的单价参数，用新数量重新排料出用料。合同单价以审批为准 */
function reBom(o, qty) {
  const d = o.designId && design(o.designId), v = d && verOf(d, o.designVer); let bom;
  if (v) { const S = clone(v.S); S.pricing.orderQty = qty; S.cut.qty = ''; const res = snapshot(S); if (res.error) throw new Error('按新数量排料失败：' + res.error); bom = bomOf(res.req).bom; o.res = res; o.est.unit = r2(res.cost.cost); o.procs = res.procs; o.est.proc = r4(sum(res.procs, (x) => x[1])); o.cartons = res.pkg.cartons; o.perCtn = res.pkg.perCtn; }
  else { bom = o.bom.map((b) => ({ mat: b.mat, per: b.per, total: r2(Math.ceil(b.total / o.qty * qty * 100 - 1e-6) / 100) })); o.cartons = Math.ceil(qty / o.perCtn); }
  release(o); o.bom = bom.map((b) => ({ ...b, reserved: 0, issued: 0 })); if (o.goods) reserve(o);
}
function ctEdit(oid, v) {
  if (!guard('ct.edit', oid)) return; const o = order(oid), c = o.contract; if (o.shipped > 0 || !isLive(o)) return deny('ct.edit', o.no + ' 已发货、结案或作废，不能变更合同'); if (o.todo) return say('请先补报价');
  const p = { price: v.price ? r2(+v.price) : o.price, qty: v.qty ? Math.round(+v.qty) : o.qty, due: v.due || o.due, why: clean(v.why), by: ME, date: today() }; if (o.cur !== 'CNY' && v.price && r2(+v.price) === r2(o.price)) p.price = o.price;
  if (v.plan && v.plan.trim() && v.plan.trim() !== planInput(o)) { const x = parsePlan(v.plan); if (x.error) return say(x.error); p.plan = x.plan; }
  if (!(p.price > 0) || !(p.qty > 0) || !isDay(p.due)) return say('请填写单价、数量和交期'); if (r2(p.price * p.qty) < o.received - EPS) return deny('ct.edit', '变更后金额低于已收款，请走售后退款'); if (p.qty !== o.qty && wosOf(o).length) return deny('ct.edit', o.no + ' 已下达工单，不能直接改数量，请另下补单');
  if (o.stage === 'contract') { applyChange(o, p); Object.assign(c, { status: '待审批', by: ME, why: '' }); log('合同', o.contractNo + ' 修改后重新提交'); say('已重新提交审批'); return true; }
  if (!p.why) return say('请填写变更原因'); if (ctText(o, p) === '条款不变') return say('没有改动'); c.pending = p; log('合同', o.contractNo + ' 申请变更：' + ctText(o, p)); say('变更已提交，审批前按原合同执行，暂停发货'); return true;
}
const planInput = (o) => o.plan.map((p) => `${p.name} ${p.pct} ${PLAN_AT[p.at]}${p.at === 'after' ? ' ' + (p.days || 30) : ''}`).join('；');

/* ============ 打样 ============ 可以多轮，每轮的意见都留档 */
function sampleSend(oid, track) { if (!guard('sample', oid)) return; const o = order(oid), s = o.sample; if (o.stage !== 'sample' || s.status !== '待寄样') return; s.status = '待客户确认'; s.sent = today(); s.log.push({ round: s.round, date: today(), text: '寄出' + (clean(track) ? '，' + clean(track) : ''), by: ME }); log('打样', o.no + ' 第 ' + s.round + ' 轮样品已寄出'); say('样品已寄出，等客户确认'); return true; }
function sampleOk(oid, ok, note) {
  if (!guard('sample.ok', oid)) return; const o = order(oid), s = o.sample; note = clean(note); if (o.stage !== 'sample' || s.status !== '待客户确认') return say('样品还没有寄出'); s.note = note; s.log.push({ round: s.round, date: today(), text: (ok ? '客户确认' : '要求改样') + (note ? '：' + note : ''), by: ME });
  if (ok) { s.status = '已确认'; s.date = today(); setStage(o, 'deposit'); log('打样', o.no + ' 客户确认样品'); depositOk(o); say('样品已确认，转' + stageName(o.stage)); } else { s.round++; s.status = '待寄样'; log('打样', o.no + ' 客户要求改样：' + (note || '未填写'), false); say('已登记改样要求，退回跟单重做'); } return true;
}

/* ============ 收款 ============ */
const preDue = (o) => r2(o.amount * planPct(o, 'pre') / 100);
function depositOk(o) { if (o.stage !== 'deposit' || o.received < preDue(o) - EPS) return; startPrep(o); }
function startPrep(o) { setStage(o, 'prep'); mrp(o); syncStage(o); }
/* amt 用订单币种。fx 是实际到账汇率，不填按合同汇率 */
function cashIn(oid, amt, kind, payer, bankId, fx) {
  if (!guard('cash.in')) return; const o = order(oid), c = cust(o.custId); if (['contract', 'sample', 'void', 'done'].includes(o.stage)) return deny('cash.in', o.no + ' 当前状态不能收款');
  const max = o.cur === 'CNY' ? owed(o) : r2(owed(o) / o.fx); amt = r2(+amt); if (!(amt > 0)) return say('请输入到账金额'); if (amt > max + EPS) return say(`最多还应收 ${CUR[o.cur]}${fmt(max)}，多收的款项请先和客户核实`);
  const line = bankId ? byId('bank', bankId) : null; if (bankId && (!line || line.match)) return say('这条流水已经配对过');
  fx = o.cur === 'CNY' ? 1 : +fx || o.fx; const value = amt >= max - EPS ? owed(o) : r2(amt * o.fx), cash = r2(amt * fx), toAr = Math.min(o.ar, value), toAdv = r2(value - toAr);
  o.received = r2(o.received + value); o.ar = r2(o.ar - toAr); o.adv = r2(o.adv + toAdv); payer = clean(payer) || c.name; const odd = payer !== c.name && !(c.payers || []).includes(payer);
  const rc = { id: newId('rc'), no: no('RC'), date: today(), orderId: oid, custId: c.id, amt: value, cash, cur: o.cur, amtF: amt, fx, kind, by: ME, payer, odd }; DB.receipts.unshift(rc); if (line) line.match = rc.no;
  post(`${kind}到账 ${o.no}`, [['银行存款', cash, 0], ['应收账款', 0, toAr], ['预收账款', 0, toAdv], cash >= value ? ['财务费用', 0, cash - value] : ['财务费用', value - cash, 0]], o.no);
  log('收款', `${o.no} ${kind}到账 ${CUR[o.cur]}${fmt(amt)}` + (odd ? `，付款户名「${payer}」与客户不一致，已列入诊断待核实` : ''), !odd); depositOk(o); syncStage(o); say(o.no + ' 已确认到账 ' + CUR[o.cur] + fmt(amt)); return rc;
}
function creditPass(oid) {
  if (!guard('credit.pass')) return; const o = order(oid), c = cust(o.custId); if (o.stage !== 'deposit') return;
  if (c.credit < o.amount + custOpen(c.id)) return deny('credit.pass', `该客户信用额度 ${cny(c.credit)} 不足以覆盖本单，不能免定金`);
  o.creditPass = true; log('信用放行', `${o.no} 免定金排产（客户 ${c.name} 信用额度 ${cny(c.credit)}）`); startPrep(o); say('已信用放行，系统已自动算料'); return true;
}

/* ============ 拣货 → 换人复核 → 打包 → 发货 ============ 每批一张发货单，可以分批 */
const ship = (id) => byId('ships', id);
/* 本批能不能发：累计发货金额减去约定发货后付的部分必须已到账，其余在信用额度内 */
function shipGate(o, qty = pickable(o) || o.qty - o.shipped) {
  if (o.gate) return o.gate; const c = cust(o.custId), end = o.shipped + qty >= o.qty, value = end ? o.amount : r2(o.price * (o.shipped + qty)), need = r2(value * planPct(o, 'pre', 'ship') / 100), got = o.received, rest = r2(value - got);
  if (rest <= EPS) return { ok: true, why: '货款已到账' };
  if (got < need - EPS && !o.creditPass) return { ok: false, why: `发货前应收 ${cny(need)}，还差 ${cny(need - got)}` };
  const room = r2(c.credit - custOpen(c.id, o.id)); if (rest <= room + EPS) return { ok: true, why: `未收 ${cny(rest)} 在信用额度 ${cny(c.credit)} 内，可先发货` };
  return { ok: false, why: c.credit ? `未收 ${cny(rest)}，超出可用信用额度 ${cny(Math.max(0, room))}` : `该客户须款到发货，还差 ${cny(rest)}` };
}
function pickDo(oid, qty) {
  if (!guard('pick', oid)) return; const o = order(oid), mx = pickable(o); qty = qty == null || qty === '' ? mx : Math.round(+qty || 0); if (!(qty > 0) || qty > mx) return say('现在最多可拣 ' + Math.max(0, mx) + ' 件');
  const s = { id: newId('dn'), no: no('DN'), date: today(), orderId: oid, qty, batch: shipsOf(o).length + 1, status: '待复核', pick: ME, perCtn: o.perCtn || 1, cartons: Math.ceil(qty / (o.perCtn || 1)), freight: 0, carrier: '', track: '' }; DB.ships.unshift(s); log('拣货', `${o.no} 第 ${s.batch} 批拣货 ${qty} 件`); syncStage(o); say('已拣货，请另一位同事复核'); return s;
}
function checkDo(sid, qty) {
  if (!can('check')) return deny('check', `「${ROLE[role()]}」无权执行「发货复核」`); const s = ship(sid), o = order(s.orderId); if (s.status !== '待复核') return; if (s.pick === ME) return deny('check', '拣货和复核不能是同一个人'); s.check = ME;
  if (Math.round(+qty) !== s.qty) { s.status = '已取消'; log('复核', `${s.no} 复核 ${qty} 件，应发 ${s.qty} 件，退回重拣`, false); syncStage(o); say('数量不符，本批已取消，请重新拣货'); return false; }
  s.status = '待打包'; log('复核', s.no + ' 复核无误'); say('复核无误，可以打包'); return true;
}
function packDo(sid, n, kg) {
  const s = ship(sid); if (!guard('pack', s.orderId) || s.status !== '待打包') return; n = Math.round(+n || 0); if (n < 1 || n > s.qty) return say('请填写正确的箱数'); if (!(+kg > 0)) return say('请填写总重量');
  s.perCtn = Math.ceil(s.qty / n); s.cartons = Math.ceil(s.qty / s.perCtn); Object.assign(s, { status: '待发货', pack: ME, kg: +kg, packed: today() }); log('打包', `${s.no} ${s.cartons} 箱，${kg} 公斤`); say('已打包 ' + s.cartons + ' 箱'); return true;
}
function pickCancel(sid) { const s = ship(sid); if (!guard('pick', s.orderId) || s.status === '已发货') return; s.status = '已取消'; log('拣货', s.no + ' 取消，货物退回待发区', false); syncStage(order(s.orderId)); say('已取消'); return true; }
function shipDo(sid, carrier, freight, track) {
  const s = ship(sid), o = order(s.orderId); if (!guard('ship', o.id)) return; if (s.status !== '待发货') return deny('ship', s.no + ' 还没完成拣货、复核、打包，不能发货'); if (o.contract.pending) return deny('ship', o.no + ' 有合同变更未审批，不能发货');
  const g = shipGate(o, s.qty); if (!g.ok) return deny('ship', o.no + ' 不能发货：' + g.why); if (!clean(carrier)) return say('请选择承运商'); freight = r2(Math.max(0, +freight || 0));
  const end = o.shipped + s.qty >= o.qty, gross = end ? r2(o.amount - o.shippedAmt) : r2(o.price * s.qty), net = r2(gross / (1 + o.tax / 100)), use = Math.min(o.adv, gross); let cost;
  if (o.goods) { const b = o.bom[0], m = mat(b.mat); m.reserved = r2(m.reserved - s.qty); b.reserved = r2(b.reserved - s.qty); b.issued = r2(b.issued + s.qty); cost = stockOut(m, s.qty, '现货出库', s.no); o.actual.material = r2(o.actual.material + cost); }
  else { cost = s.qty >= o.fgQty ? o.fgVal : r2(o.fgVal * s.qty / o.fgQty); o.fgQty -= s.qty; o.fgVal = r2(o.fgVal - cost); }
  Object.assign(s, { status: '已发货', shipDate: today(), carrier: clean(carrier), track: clean(track), last: s.qty - (s.cartons - 1) * s.perCtn, freight, gross, cost }); o.shipped += s.qty; o.shippedAmt = r2(o.shippedAmt + gross); o.adv = r2(o.adv - use); o.ar = r2(o.ar + gross - use);
  if (o.type === '补发') { voucher('售后补发成本 ' + s.no, '销售费用', '库存商品', cost, o.no); const p = order(o.parentId); if (p) p.actual.after = r2(p.actual.after + cost); }
  else { post('发货确认收入 ' + s.no, [['预收账款', use, 0], ['应收账款', gross - use, 0], ['主营业务收入', 0, net], ['应交税费', 0, gross - net]], o.no); voucher('结转销售成本 ' + s.no, '主营业务成本', '库存商品', cost, o.no); }
  if (freight) payFreight(o, s, freight); o.shipDate = o.shipDate || today(); if (end) o.shipEnd = today(); syncStage(o); if (o.type === '补发' && end) { setStage(o, 'done'); o.closeDate = today(); const a = DB.afters.find((x) => x.childId === o.id); if (a) a.status = '已完成'; }
  log('发货', `${o.no} 第 ${s.batch} 批 ${s.qty} 件 ${s.cartons} 箱，${s.carrier}`); say(s.no + ' 已发货' + (end ? '，全部发完' : `，还剩 ${o.qty - o.shipped} 件`)); return true;
}
function payFreight(o, s, amt) { o.actual.freight = r2(o.actual.freight + amt); voucher('发货运费 ' + s.no, '销售费用', '银行存款', amt, o.no); paid(o.no + ' 运费 ' + s.carrier, amt, s.no); }
/* 快递对接岗位补运单号和运费 */
function trackSet(sid, track, freight) { if (!guard('track')) return; const s = ship(sid), o = order(s.orderId); if (s.status !== '已发货') return say('还没有发货'); const add = freight === '' || freight == null ? 0 : r2(+freight - s.freight); if (add < 0) return deny('track', '运费已入账，不能改小，请由财务冲销'); if (clean(track)) s.track = clean(track); if (add > 0) { s.freight = r2(s.freight + add); payFreight(o, s, add); } log('快递', s.no + ' 运单 ' + s.track); say('已更新'); return true; }

/* ============ 开票、结案、作废 ============ */
function invoice(oid, kind, amt) {
  if (!guard('invoice')) return; const o = order(oid), left = r2(o.shippedAmt - o.invoiced); amt = amt === '' || amt == null ? left : r2(+amt); if (!(amt > 0) || amt > left + EPS) return say('最多可开 ' + cny(left) + '（已发货未开票金额）'); if (!['专票', '普票', '不开票'].includes(kind)) return say('请选择发票类型');
  const e = entity(o.entityId); if (kind === '专票' && e.tax !== '一般纳税人' && o.tax > 3) return deny('invoice', e.name + ' 是小规模纳税人，不能按 ' + o.tax + '% 开专票');
  DB.invoices.unshift({ id: newId('iv'), no: kind === '不开票' ? '—' : no('IV'), date: today(), orderId: oid, kind, amt, tax: r2(amt - amt / (1 + o.tax / 100)), rate: o.tax, entityId: o.entityId }); o.invoiced = r2(o.invoiced + amt); o.invoicedNote = kind;
  log('开票', o.no + (kind === '不开票' ? ' 客户不要票 ' + cny(amt) + '，计入未开票收入申报清单' : ` 开具${kind} ${cny(amt)}`)); say(kind === '不开票' ? '已计入未开票收入申报清单' : '已开具' + kind); return true;
}
function closeOrder(oid) {
  if (!guard('close')) return; const o = order(oid); if (o.stage !== 'bill') return deny('close', o.no + ' 货未发完或货款未收齐，不能结案'); if (o.invoiced < o.shippedAmt - EPS) return deny('close', o.no + ' 还有 ' + cny(o.shippedAmt - o.invoiced) + ' 没有开票或登记不开票，不能结案');
  if (DB.afters.some((a) => a.orderId === oid && !['已完成', '已退款', '已驳回'].includes(a.status))) return deny('close', o.no + ' 还有售后没处理完，不能结案'); setStage(o, 'done'); o.closeDate = today(); log('结案', o.no + ' 结案'); say(o.no + ' 已结案，可在利润复盘查看'); return true;
}
function release(o) { o.bom.forEach((b) => { const m = mat(b.mat); m.reserved = r2(m.reserved - b.reserved); b.reserved = 0; }); }
function voidOrder(oid, reason) {
  if (!guard('void')) return; const o = order(oid); reason = clean(reason); if (!reason) return say('请填写作废原因'); if (!isLive(o)) return;
  if (o.shipped > 0 || o.wip > EPS || o.fgVal > EPS || wosOf(o).some((w) => w.status !== '待领料')) return deny('void', o.no + ' 已领料或已发货，不能作废，只能走售后');
  release(o); wosOf(o).forEach((w) => { w.status = '已作废'; DB.outs.filter((x) => x.woId === w.id).forEach((x) => { x.status = '已作废'; }); }); shipsOf(o).forEach((s) => { s.status = '已取消'; });
  DB.pos.filter((p) => p.orderId === oid && ['草稿', '待审批'].includes(p.status)).forEach((p) => { p.status = '已作废'; }); setStage(o, 'void'); o.voidWhy = reason; log('作废', o.no + ' 作废：' + reason + '，已释放占用库存', false);
  if (o.adv > 0) DB.afters.unshift({ id: newId('as'), no: no('AS'), date: today(), orderId: oid, type: '作废退款', qty: 0, amt: o.adv, duty: '—', reason, status: '待退款', by: ME }); waiting().forEach(mrp); say(o.no + ' 已作废' + (o.adv > 0 ? '，已收款 ' + cny(o.adv) + ' 转财务退款' : '')); return true;
}

/* ============ 售后 ============ 退款、退货退款、补发、返工、报废；成本都归到原订单 */
const AFTER_TYPES = ['退款', '退货退款', '补发', '返工', '报废补偿'];
const unitCost = (o) => { const s = shipsOf(o).filter((x) => x.status === '已发货'), q = sum(s, (x) => x.qty); return q ? sum(s, (x) => x.cost) / q : 0; };
function afterNew(oid, v) {
  if (!guard('after.new', oid)) return; const o = order(oid), qty = Math.round(+v.qty || 0), amt = r2(+v.amt || 0), reason = clean(v.reason), back = sum(DB.afters.filter((a) => a.orderId === oid && a.type === '退货退款' && a.status !== '已驳回'), (a) => a.qty), refund = sum(DB.afters.filter((a) => a.orderId === oid && !['已驳回'].includes(a.status) && ['退款', '退货退款', '报废补偿'].includes(a.type)), (a) => a.amt);
  if (!o.shipped || o.type === '补发') return say('还没有发货，不需要售后'); if (!AFTER_TYPES.includes(v.type) || !reason) return say('请选择类型并填写原因'); const money = ['退款', '退货退款', '报废补偿'].includes(v.type);
  if (money && (!(amt > 0) || amt + refund > o.shippedAmt + EPS)) return say('金额要大于 0，累计不超过已发货金额 ' + cny(o.shippedAmt - refund)); if (v.type !== '退款' && (!(qty > 0) || qty > o.shipped - (v.type === '退货退款' ? back : 0))) return say('数量要大于 0 且不超过已发货未退数量');
  DB.afters.unshift({ id: newId('as'), no: no('AS'), date: today(), orderId: oid, type: v.type, qty: v.type === '退款' ? 0 : qty, amt: money ? amt : 0, fee: v.type === '返工' ? Math.max(0, amt) : 0, duty: clean(v.duty) || '待判定', reason, status: '待审批', by: ME }); log('售后', `${o.no} ${v.type} ${qty ? qty + ' 件 ' : ''}${amt ? cny(amt) : ''}，责任：${v.duty}`, false); say('已提交，等老板审批'); return true;
}
function afterOk(id, ok = true, why = '') {
  if (!guard('after.ok')) return; const a = byId('afters', id), o = order(a.orderId); if (a.status !== '待审批') return; if (a.by === ME) return deny('after.ok', '不能审批自己提交的售后'); if (!ok) { a.status = '已驳回'; a.why = clean(why); log('售后', a.no + ' 驳回', false); say('已驳回'); return true; }
  if (a.type === '补发') { const c = childOrder(o, a.qty, a); a.childId = c.id; a.status = '补发中'; } else a.status = { 退款: '待退款', 报废补偿: '待退款', 退货退款: '待收货', 返工: '待收货' }[a.type]; log('售后', a.no + ' 审批通过'); say('已批准，下一步：' + a.status); return true;
}
/* 补发单：金额为 0 的子订单，走同样的备料、生产、发货，成本计入原订单售后 */
function childOrder(o, qty, a) {
  const k = qty / o.qty, c = newOrder({ type: '补发', parentId: o.id, quoteNo: o.quoteNo, quoteId: '', custId: o.custId, storeId: o.storeId, entityId: o.entityId, owner: o.owner, name: '补发 · ' + o.name, spec: o.spec, qty, kind: 'none', tax: o.tax, due: plus(today(), 7), plan: [{ name: '无', pct: 100, at: 'after', days: 0 }], price: 0, amount: 0, goods: o.goods, trade: o.goods, designId: o.designId, designVer: o.designVer, res: o.res, procs: o.procs, est: { unit: o.est.unit, total: r2(o.est.unit * qty), proc: o.est.proc, freight: 0 }, perCtn: o.perCtn, cartons: Math.ceil(qty / o.perCtn), bom: o.bom.map((b) => { const t = b.total * k; return { mat: b.mat, per: b.per, total: /米|公斤/.test(mat(b.mat).unit) ? Math.ceil(t * 10 - 1e-6) / 10 : Math.ceil(t - 1e-6), reserved: 0, issued: 0 }; }) });
  c.contract = { ver: 1, status: '已生效', by: a.by, date: today(), hist: [{ ver: 1, date: today(), by: ME, ok: true, text: '售后 ' + a.no + ' 补发' }] }; c.asg = { ...o.asg }; startPrep(c); return c;
}
/* 收回货物：完好的按原成本回到成品仓，报废的成本留在本单 */
function afterBack(id, good) {
  const a = byId('afters', id), o = order(a.orderId); if (!guard('after.back', o.id) || a.status !== '待收货') return; good = Math.max(0, Math.min(a.qty, Math.round(+good || 0))); a.good = good; a.backDate = today();
  if (a.type === '返工') { a.status = '返工中'; log('售后', a.no + ' 收回 ' + a.qty + ' 件返工'); say('已收回，等生产返工'); return true; }
  if (good > 0) { const v = r2(unitCost(o) * good), name = '退货 · ' + o.name; let m = o.goods ? mat(o.bom[0].mat) : DB.mats.find((x) => x.kind === '成品' && x.name === name); if (!m) { m = { id: newId('M'), kind: '成品', name, unit: '件', price: 0, stock: 0, value: 0, reserved: 0, hold: 0, safety: 0, supplier: '自产', locs: {}, since: today(), alias: [], perCtn: o.perCtn, ask: r2(o.price * 0.8) }; DB.mats.push(m); }
    stockIn(m, good, v, '售后退货入库', a.no, '退货区'); voucher('退货冲减成本 ' + a.no, '库存商品', '主营业务成本', v, o.no); o.actual.after = r2(o.actual.after - v); a.backVal = v; }
  a.status = '待退款'; log('售后', `${a.no} 收回 ${a.qty} 件，完好 ${good} 件入库`); say('已收货，转财务退款'); return true;
}
/* 售后返工完成并重新寄出：费用计入本单售后成本 */
function afterRework(id, fee, track) { const a = byId('afters', id), o = order(a.orderId); if (!guard('wo.finish')) return; if (a.status !== '返工中') return; fee = r2(Math.max(0, +fee || 0)); if (fee) { voucher('售后返工人工 ' + a.no, '销售费用', '应付职工薪酬', fee, o.no); o.actual.after = r2(o.actual.after + fee); } a.fee = fee; a.track = clean(track); a.status = '已完成'; a.done = today(); log('售后', a.no + ' 返工完成并寄回'); say('已完成'); return true; }
function afterPay(id) {
  if (!guard('after.pay')) return; const a = byId('afters', id), o = order(a.orderId); if (a.status !== '待退款') return;
  if (a.type === '作废退款') { voucher('作废订单退款 ' + o.no, '预收账款', '银行存款', a.amt, o.no); o.received = r2(o.received - a.amt); o.adv = r2(o.adv - a.amt); paid(o.no + ' ' + a.type, a.amt, a.no); }
  else { const n = r2(a.amt / (1 + o.tax / 100)), off = Math.min(o.ar, a.amt), cash = r2(a.amt - off); post('售后退款 ' + a.no, [['主营业务收入', n, 0], ['应交税费', a.amt - n, 0], ['应收账款', 0, off], ['银行存款', 0, cash]], o.no); o.ar = r2(o.ar - off); o.received = r2(o.received - cash); o.allow = r2((o.allow || 0) + a.amt); o.actual.after = r2(o.actual.after + n); a.offset = off; if (cash) paid(o.no + ' ' + a.type, cash, a.no); syncStage(o); }
  a.status = '已退款'; log('售后', a.no + ' 已处理 ' + cny(a.amt)); say(a.offset ? `已冲减应收 ${cny(a.offset)}` + (a.amt > a.offset ? '，退款 ' + cny(a.amt - a.offset) : '') : '已退款'); return true;
}
/* 实际利润：只算已发货部分。补发、退货、返工成本都在 after 里 */
const profitOf = (o) => { const rev = r2(o.shippedAmt / (1 + o.tax / 100)), make = r2(sum(shipsOf(o), (s) => s.cost || 0)), cost = r2(make + o.actual.freight + o.actual.after + o.actual.loss); return { rev, make, cost, profit: r2(rev - cost), rate: rev ? (rev - cost) / rev : 0 }; };
