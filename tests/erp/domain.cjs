// 业务层测试：全流程、异常、重复提交、权限、账实一致、随机操作。node tests/erp/domain.cjs
const assert = require('node:assert/strict'), { load } = require('../../erp/domain.cjs');
const E = load(), ev = E.eval; let msg = ''; E.onSay((t) => { msg = t; });
const plain = (x) => JSON.parse(JSON.stringify(x));
const as = (who, name, ...args) => { msg = ''; return E.exec(name, args, who); };
const books = (at) => { const bad = plain(ev('checks()')).filter((c) => !c[4]); assert.deepEqual(bad, [], at + ' 账实不符'); };
const ok = (who, name, ...a) => { const r = as(who, name, ...a); assert.ok(r !== undefined && r !== false, `${who} ${name} 应该成功：${msg}`); books(name); return r; };
const no = (who, name, re, ...a) => { const before = JSON.stringify({ ...E.db, audit: 0 }), r = as(who, name, ...a); assert.ok(!r, `${who} ${name} 应该被拒绝`); assert.match(msg, re, name); assert.ok(JSON.stringify({ ...E.db, audit: 0 }) === before, name + ' 被拒绝后不能留下改动'); };
const D = (n) => ev(`D(${n})`), order = (id) => E.db.orders.find((o) => o.id === id), wos = (id) => E.db.wos.filter((w) => w.orderId === id && w.status !== '已作废');
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 0.011, `${m || ''} ${a} ≠ ${b}`);
/* 演示数据里物料基本被占用，测试前补一批货 */
const rich = () => ev(`(ME='wang',[['F420',6000],['F210',700],['A_BIND',20000],['A_BUCKLE',9000],['P_BAG',6000],['P_CTN',500]].forEach(([i,q])=>{const m=mat(i),v=r2(q*m.price);stockIn(m,q,v,'测试补货','T','A-05');voucher('测试补货','原材料','银行存款',v,'T');}))`);
const T = [], test = (n, f) => T.push([n, f]);
const make = (o, w) => { ok(o.asg.wh, 'woIssue', w.id); ok('liu', 'stepDo', w.id, 'all'); ok('liu', 'woFinish', w.id); };
const send = (o, n, freight = 100) => { const s = ok(o.asg.wh, 'pickDo', o.id, n), other = o.asg.wh === 'ma' ? 'qiang' : 'ma'; ok(other, 'checkDo', s.id, s.qty); ok(o.asg.wh, 'packDo', s.id, s.cartons, 50); ok(o.asg.wh, 'shipDo', s.id, '德邦物流', freight, 'T1'); return s; };
const receive = (o) => { let n = 0; while (n++ < 4) { E.db.pos.filter((p) => p.orderId === o.id && p.status === '草稿').forEach((p) => { ok('zhou', 'poSubmit', p.id); ok('boss', 'poApprove', p.id); ok(o.asg.wh, 'poReceive', p.id, null, 'A-05'); }); E.db.lots.filter((l) => l.status === '待验').forEach((l) => { if (l.poId && ev(`(seeRef(po('${l.poId}').orderId))`) !== undefined) ok(o.asg.qc, 'lotQc', l.id, 100, 5, 0.5); }); } };
const quick = { custId: 'C1', storeId: 'S1', type: 'rect', L: 180, W: 120, H: 74, fabric: 'F420', qty: 200, profit: 35 };
const newOrder = (f = {}, opt, dep = 30) => { const q = ok('lu', 'quoteQuick', { ...quick, ...f }), o = ok('lu', 'convert', q.id, D(40), dep, opt); return { q, o }; };

test('核价、报价、订单、销售合同及 PI 按分一致', () => {
  const docs = require('node:fs').readFileSync(require.resolve('../../erp/src/ui/docs.js'), 'utf8');
  for (const [kind,key,qty] of [['none','untaxed',101],['plain','plain',300],['vat','vat',500]]) {
    const S = plain(ev(`quickScheme(${JSON.stringify({...quick,qty,freight:3.77})})`));
    const result = E.Scheme.calc(plain(S),false);
    const q = ok('lu','quoteFrom',S,{custId:'C1',storeId:'S1',kind});
    const o = ok('lu','convert',q.id,D(40),30);
    const cents = Math.round(result.cost[key]*100);
    assert.equal(q.price,cents/100);
    assert.equal(o.price,q.price);
    assert.equal(o.amount,cents*qty/100);
    assert.equal(result.order[key],o.amount);
    for(const doc of ['contract','pi']){
      const html = ev(`(()=>{
const tbl = (_,rows) => rows.join("");
${docs}
return docHtml('${doc}','${o.id}')[1]})()`);
      for(const v of [o.price,o.amount])assert.ok(html.includes(ev(`cny(${v})`)),doc+' '+v);
    }
  }
});

test('专业核价与快速核价同参数结果一致，报价转订单不重算', () => {
  const S = ev(`quickScheme(${JSON.stringify(quick)})`), direct = E.Scheme.calc(plain(S), false).cost;
  const a = ok('lu', 'quoteQuick', quick), b = ok('lu', 'quoteFrom', S, { custId: 'C1', storeId: 'S1' });
  for (const k of ['cost', 'untaxed', 'plain', 'vat', 'profit', 'fabricCost', 'accCost', 'procCost', 'packCost', 'waste']) { near(a.res.cost[k], direct[k], '快速 ' + k); near(b.res.cost[k], direct[k], '专业 ' + k); }
  assert.deepEqual(plain(a.res.req), plain(b.res.req)); assert.equal(a.price, b.price); near(a.price, direct.vat, '专票价');
  const o = ok('lu', 'convert', a.id, D(40), 30);
  assert.equal(o.price, a.price); assert.equal(o.tax, a.tax); assert.deepEqual(plain(o.res), plain(a.res)); near(o.est.freight, a.freight * o.qty, '运费');
  for (const r of a.res.req) { const m = E.db.mats.find((x) => x.name === r.name || (x.alias || []).includes(r.name)); near(o.bom.find((x) => x.mat === m.id).total, r.qty, '用料 ' + r.name); }
  no('lu', 'convert', /已转订单/, a.id, D(40), 30);
});
test('税率、运费、利润口径：专票含运费，普票和不开票分别取核价结果', () => {
  const S = ev(`quickScheme(${JSON.stringify(quick)})`); S.pricing.freight = 3; S.pricing.vatRate = 13;
  const p = Object.fromEntries(['vat', 'plain', 'none'].map((k) => [k, ok('lu', 'quoteFrom', plain(S), { custId: 'C1', storeId: 'S1', kind: k })])), c = E.Scheme.calc(plain(S), false).cost;
  near(p.vat.price, c.vat); near(p.plain.price, c.plain); near(p.none.price, c.untaxed); assert.equal(p.vat.freight, 3); assert.equal(p.none.freight, 0);
});
test('方案可恢复、改版、对比、返单、锁定；改价不影响已生效订单', () => {
  const { q, o } = newOrder(); const d = E.db.designs.find((x) => x.id === q.designId); ok('boss', 'ctOk', o.id, true);
  assert.ok(d.versions[0].locked, '合同生效锁定版本'); const frozen = JSON.stringify([o.price, o.res, o.bom.map((b) => b.total)]);
  const S = plain(d.versions[0].S); assert.deepEqual(plain(E.Scheme.calc(plain(S), false).cost), plain(E.Scheme.calc(ev(`quickScheme(${JSON.stringify(quick)})`), false).cost));
  S.product.params.rect.L = 190; ev('0'); ok('lu', 'designSave', S, { note: '加长' }); assert.equal(d.ver, 2); assert.equal(d.versions[0].S.product.params.rect.L, 180);
  E.db.mats.find((m) => m.id === 'F420').price *= 1.5; const c = ok('lu', 'designCopy', d.id, 1, true); assert.ok(c.versions[0].res.cost.cost > d.versions[0].res.cost.cost); E.db.mats.find((m) => m.id === 'F420').price /= 1.5;
  const diff = ev(`designDiff(verOf(design('${d.id}'),1),verOf(design('${d.id}'),2))`); assert.ok(diff.some((r) => r[0] === '参数 L')); assert.equal(JSON.stringify([o.price, o.res, o.bom.map((b) => b.total)]), frozen);
  no('boss', 'designLock', /不能解锁/, d.id, 1, false); no('boss', 'recycleDo', /不能删除/, 'designs', [d.id]);
});
test('询价到利润复盘走通：打样、定金、缺料采购、验布、生产、质检、分批发货、分期收款、开票、结案', () => {
  const r = ev(`parseInquiry('示例户外用品要长方形桌罩 200×120×75cm，600D，420个，12月25号前要')`); assert.equal(r.custId, 'C1'); assert.equal(r.fabric, 'F600'); assert.equal(r.qty, 420);
  const { o } = newOrder({ L: r.L, W: r.W, H: r.H, fabric: r.fabric, qty: r.qty }, { sample: true, plan: '定金 30 生产前；中期 30 发货前；尾款 40 发货后 30' });
  no('zhao', 'ctOk', /无权/, o.id, true); ok('boss', 'ctOk', o.id, true); assert.equal(o.stage, 'sample'); no('wang', 'cashIn', /不能收款/, o.id, 100, '定金');
  ok(o.asg.mer, 'sampleSend', o.id, 'X'); ok('lu', 'sampleOk', o.id, false, '颜色偏深'); assert.equal(o.sample.round, 2); ok(o.asg.mer, 'sampleSend', o.id, 'Y'); ok('lu', 'sampleOk', o.id, true);
  no('lu', 'cashIn', /无权/, o.id, 100, '定金'); ok('wang', 'cashIn', o.id, o.amount * 0.3, '定金'); assert.equal(o.stage, 'prep', '600D 不够要采购');
  receive(o); assert.equal(o.stage, 'make'); const w = wos(o.id)[0]; make(o, w); assert.equal(o.stage, 'qc'); no('liu', 'qcDo', /无权/, w.id, 0);
  ok('wu', 'qcDo', w.id, 10, 5, '走线歪'); assert.equal(o.fgQty, 405); ok('liu', 'woFinish', w.id); ok('wu', 'qcDo', w.id, 0); receive(o); assert.equal(o.fgQty, 415); const w2 = wos(o.id).find((x) => x.qty === 5); assert.ok(w2, '报废自动补产'); make(o, w2); ok('wu', 'qcDo', w2.id, 0); assert.equal(o.fgQty, 420);
  E.db.customers.find((c) => c.id === 'C1').credit = 200000; no(o.asg.wh, 'pickDo', /最多/, o.id, 500); send(o, 180); assert.equal(o.shipped, 180); assert.equal(o.stage, 'ship');
  const s = ok(o.asg.wh, 'pickDo', o.id, 240), other = o.asg.wh === 'ma' ? 'qiang' : 'ma'; no(o.asg.wh, 'checkDo', /同一个人/, s.id, 240); ok(other, 'checkDo', s.id, 240); ok(o.asg.wh, 'packDo', s.id, 20, 200); no(o.asg.wh, 'shipDo', /还差/, s.id, '德邦', 100, '');
  ok('wang', 'cashIn', o.id, ev(`r2(order('${o.id}').amount*.3)`), '中期款'); ok(o.asg.wh, 'shipDo', s.id, '德邦', 100, ''); assert.equal(o.stage, 'collect'); no(o.asg.wh, 'shipDo', /还没完成/, s.id, '德邦', 100, '');
  near(o.shippedAmt, o.amount); ok('wang', 'invoice', o.id, '专票', 1000); no('wang', 'closeOrder', /不能结案/, o.id); ok('wang', 'cashIn', o.id, ev(`owed(order('${o.id}'))`), '尾款'); near(o.ar, 0); assert.equal(o.stage, 'bill'); no('wang', 'closeOrder', /没有开票/, o.id); ok('wang', 'invoice', o.id, '专票', ''); no('wang', 'invoice', /最多/, o.id, '专票', 1); ok('wang', 'closeOrder', o.id);
  const p = ev(`profitOf(order('${o.id}'))`); near(p.rev, ev(`r2(netOf(order('${o.id}')))`)); near(p.make + o.actual.loss, o.actual.material + o.actual.labor, '实际成本全部结转');
});
test('部分自产部分委外，超耗扣款，加工费发票和质检合格后才能付', () => {
  const { o } = newOrder({ qty: 120 }); ok('boss', 'ctOk', o.id, true); ok('wang', 'cashIn', o.id, o.amount, '全款'); const w = wos(o.id)[0], x = ok(o.asg.mer, 'woSplit', w.id, 50); assert.equal(w.qty, 70);
  const out = ok(o.asg.mer, 'outNew', x.id, '示例加工一厂', 9, 1); ok(o.asg.wh, 'woIssue', x.id); ok(o.asg.wh, 'outBack', out.id, 20, 0); ok(o.asg.wh, 'outBack', out.id, 30, 0); assert.equal(out.deduct, 0); no('wang', 'outPay', /质检合格/, out.id); ok('wu', 'qcDo', x.id, 0); no('wang', 'outPay', /发票/, out.id); ok('wang', 'billFor', out.id, { code: 'B1', amt: ev(`outDue(byId('outs','${out.id}'))`), type: '专票', rate: 13 }); ok('wang', 'outPay', out.id); make(o, w); ok('wu', 'qcDo', w.id, 0); assert.equal(o.fgQty, 120); send(o, 120);
  const n = newOrder({ qty: 100 }).o; ok('boss', 'ctOk', n.id, true); ok('wang', 'cashIn', n.id, n.amount, '全款'); const y = wos(n.id)[0], z = ok(n.asg.mer, 'outNew', y.id, '示例加工一厂', 9, 1); ok(n.asg.wh, 'woIssue', y.id); ok(n.asg.mer, 'woExtraAsk', y.id, 'F420', 40, '裁坏'); const t = E.db.whTasks.find((k) => k.woId === y.id && k.status === '待办'); ok('qiang', 'taskDo', t.id); ok(n.asg.wh, 'outBack', z.id, 100, 0); assert.ok(z.deduct > 0, '超耗要扣款');
});
test('缺料先做一部分、插单、补料退料', () => {
  const { o } = newOrder({ fabric: 'F210', L: 150, W: 90, H: 60, qty: 900 }); ok('boss', 'ctOk', o.id, true); ok('wang', 'cashIn', o.id, ev(`r2(order('${o.id}').amount*.3)`), '定金'); assert.equal(o.stage, 'prep'); const k = ev(`kitQty(order('${o.id}'))`); assert.ok(k > 0 && k < 900, '可先做 ' + k); no(o.asg.mer, 'woPart', /最多/, o.id, k + 1); const w = ok(o.asg.mer, 'woPart', o.id, k); ok(o.asg.wh, 'woIssue', w.id);
  no('liu', 'woFinish', /不能报完工/, w.id); ok('liu', 'stepDo', w.id, 0, 10); no('liu', 'stepDo', /最多/, w.id, 1, 11); ok('liu', 'woExtraAsk', w.id, 'A_BIND', -2, '余料'); ok('qiang', 'taskDo', E.db.whTasks.find((t) => t.type === '退料' && t.status === '待办').id); receive(o); assert.equal(wos(o.id).reduce((a, x) => a + x.qty, 0), 900);
});
test('合同变更数量重新算料，已下工单不能改；作废释放库存并退款', () => {
  const { o } = newOrder({ qty: 100 }); const t = o.bom[0].total; ok('boss', 'ctOk', o.id, true); ok('lu', 'ctEdit', o.id, { qty: 150, why: '客户加单' }); no('lu', 'ctOk', /无权/, o.id, true); ok('boss', 'ctOk', o.id, true); assert.equal(o.qty, 150); assert.ok(o.bom[0].total > t); near(o.amount, o.price * 150); ok('wang', 'cashIn', o.id, ev(`preDue(order('${o.id}'))`), '定金'); no('lu', 'ctEdit', /已下达工单/, o.id, { qty: 160, why: 'x' });
  assert.ok(o.bom[0].reserved > 0); ok('boss', 'voidOrder', o.id, '客户取消'); assert.ok(o.bom.every((b) => b.reserved === 0)); const a = E.db.afters[0]; assert.equal(a.type, '作废退款'); ok('wang', 'afterPay', a.id); assert.equal(o.adv, 0); no('boss', 'afterPay', /无权/, a.id);
});
test('售后：退款冲应收、退货入库、补发子订单、返工', () => {
  const { o } = newOrder({ qty: 60 }); ok('boss', 'ctOk', o.id, true); ok('wang', 'cashIn', o.id, ev(`preDue(order('${o.id}'))`), '定金'); make(o, wos(o.id)[0]); ok('wu', 'qcDo', wos(o.id)[0].id, 0); send(o); const ar = o.ar; assert.ok(ar > 0);
  no('lu', 'afterNew', /累计/, o.id, { type: '退款', amt: o.amount + 1, reason: '色差' }); ok('lu', 'afterNew', o.id, { type: '退款', amt: 100, reason: '色差', duty: '我方' }); no('lu', 'afterOk', /无权/, E.db.afters[0].id); ok('boss', 'afterOk', E.db.afters[0].id); ok('wang', 'afterPay', E.db.afters[0].id); near(o.ar, ar - 100);
  ok('lu', 'afterNew', o.id, { type: '退货退款', qty: 10, amt: 300, reason: '破损' }); const b = E.db.afters[0]; ok('boss', 'afterOk', b.id); ok(o.asg.wh, 'afterBack', b.id, 6); ok('wang', 'afterPay', b.id); assert.equal(E.db.mats.find((m) => m.name === '退货 · ' + o.name).stock, 6);
  ok('lu', 'afterNew', o.id, { type: '补发', qty: 5, reason: '少件' }); const c = E.db.afters[0]; ok('boss', 'afterOk', c.id); const child = order(c.childId); receive(child); make(child, wos(child.id)[0]); ok('wu', 'qcDo', wos(child.id)[0].id, 0); send(child, 5, 20); assert.equal(c.status, '已完成'); assert.equal(child.stage, 'done'); assert.ok(o.actual.after > 0);
  ok('lu', 'afterNew', o.id, { type: '返工', qty: 3, reason: '脱线' }); const r = E.db.afters[0]; ok('boss', 'afterOk', r.id); ok(o.asg.wh, 'afterBack', r.id, 0); ok('liu', 'afterRework', r.id, 15, 'T9'); assert.equal(r.status, '已完成');
});
test('采购：分批到货、不合格退货、发票不一致拦截、限额审批', () => {
  const p = ok('zhou', 'poSave', '', { sup: '示例面料一厂', m0: 'F600', q0: 1000 }); ok('zhou', 'poSubmit', p.id); no('wang', 'poApprove', /老板审批/, p.id); ok('boss', 'poApprove', p.id); ok('qiang', 'poReceive', p.id, [400]); assert.equal(p.status, '部分到货'); ok('qiang', 'poReceive', p.id, null); const [l2, l1] = E.db.lots.filter((l) => l.poId === p.id); const free0 = ev(`free(mat('F600'))`); ok('wu', 'lotQc', l1.id, 100, 5, 0.5); near(ev(`free(mat('F600'))`), free0 + 400); ok('wu', 'lotQc', l2.id, 100, 90, 2); assert.equal(l2.status, '不合格'); assert.equal(as('wang', 'billFor', p.id, { code: 'NA0', amt: 1, type: '专票', rate: 13 }), false); assert.match(msg, /未验布或未退货/); const due = ev(`poDue(po('${p.id}'))`); ok('zhou', 'lotReturn', l2.id); assert.ok(ev(`poDue(po('${p.id}'))`) < due); ok('wang', 'billFor', p.id, { code: 'NA1', amt: ev(`poDue(po('${p.id}'))`), type: '专票', rate: 13 }); assert.equal(p.status, '已对账');
});
test('采购付款三单匹配，重复发票号拦截', () => {
  const p = E.db.pos.find((x) => x.status === '已入库' && !E.db.lots.some((l) => l.poId === x.id && ['待验', '不合格'].includes(l.status))), due = ev(`poDue(po('${p.id}'))`), sup = p.supplier; const b = ok('wang', 'billNew', { code: 'D1', sup, amt: due + 50, type: '专票', rate: 13 }); assert.equal(as('wang', 'billMatch', b.id, p.id), false); assert.match(msg, /不一致/); no('wang', 'poPay', /三单匹配/, p.id); no('wang', 'billNew', /登记过/, { code: 'D1', sup, amt: due, type: '专票' }); ok('wang', 'billVoid', b.id); ok('wang', 'billFor', p.id, { code: 'D2', amt: due, type: '专票', rate: 13 }); ok('wang', 'poPay', p.id); no('wang', 'poPay', /三单匹配/, p.id);
});
test('仓储：扫码、调拨容量、盘点双人审批、批次先进先出', () => {
  assert.equal(ev(`scanFind('b-01').type`), 'loc'); no('qiang', 'moveLoc', /放不下/, 'F420', Object.keys(E.db.mats[0].locs)[0], 'C-02', 501); no('qiang', 'scanMove', /盘点审批/, 'F420', 'in', 100, '找到余布'); const s0 = E.db.mats[0].stock; ok('qiang', 'scanMove', 'F420', 'out', 5, '做样品'); near(E.db.mats[0].stock, s0 - 5);
  const c = ok('qiang', 'countNew', [{ mat: 'A_ZIP', real: 1190 }]); no('qiang', 'countOk', /无权/, c.id); ok('wang', 'countOk', c.id); near(E.db.mats.find((m) => m.id === 'A_ZIP').stock, 1190);
});
test('货号独家归属与库存预留相互独立', () => {
  no('chen', 'skuClaim', /不能抢占/, 'PR1'); no('chen', 'skuList', /不能重复上架/, 'PR1', ['S2'], 40); ok('chen', 'skuClaim', 'PR2'); ok('chen', 'skuList', 'PR2', ['S1', 'S2'], 9); no('chen', 'skuList', /已在售/, 'PR2', ['S1'], 9); ok('lu', 'holdNew', 'G_BIKE', 50); assert.equal(E.db.prods.find((p) => p.id === 'PR3').owner, 'chen'); near(ev(`skuStock(byId('prods','PR3')).free`), 210); ok('he', 'skuAssign', 'PR2', 'lu'); ok('lu', 'skuOff', 'PR2');
});
test('排单分档：200 件以下 10 天，200–499 件 15 天，500 件以上 20 天；放假顺延', () => {
  for (const [q, d] of [[1, 10], [199, 10], [200, 15], [499, 15], [500, 20], [5000, 20]]) assert.equal(ev(`tierOf(${q}).days`), d, q + ' 件'); ok('boss', 'cfgSave', 'tier', { tiers: '0 8\n300 12', hol: '国庆 ' + D(3) + ' ' + D(5) }); assert.equal(ev('tierOf(299).days'), 8); assert.equal(ev('promise(10).tier'), D(11)); no('boss', 'cfgSave', /0 件/, 'tier', { tiers: '10 5', hol: '' }); ok('boss', 'cfgSave', 'tier', { tiers: '0 10\n200 15\n500 20', hol: '' });
});
test('外币订单汇兑差额进财务费用', () => {
  const q = ok('chen', 'quoteQuick', { ...quick, custId: 'C4', storeId: 'S4', qty: 50 }), o = ok('chen', 'convert', q.id, D(40), 100, { cur: 'EUR', fx: 7.8 }); assert.equal(o.cur, 'EUR'); near(o.amount, o.amountF * 7.8); ok('boss', 'ctOk', o.id, true); const f0 = ev(`bal('财务费用')`); ok('wang', 'cashIn', o.id, o.amountF, '全款', '', '', 7.7); near(o.received, o.amount); near(ev(`bal('财务费用')`) - f0, o.amountF * 0.1, '汇兑损失');
});
test('贸易订单：外购成品自动采购、收货、发货', () => {
  const q = ok('lu', 'goodsQuote', 'G_TENT', { c: 'C1', s: 'S1', q: 30, p: 90, trade: true }), o = ok('lu', 'convert', q.id, D(20), 0); ok('boss', 'ctOk', o.id, true); assert.equal(o.stage, 'prep'); receive(o); assert.equal(o.stage, 'ship'); ok('wang', 'cashIn', o.id, o.amount, '全款'); send(o, 10); send(o, 20); assert.equal(o.stage, 'bill');
});
test('极简建单：先登记后补价', () => { const o = ok('lu', 'quickOrder', { custId: 'C1', name: '桌罩', qty: 200, due: D(30) }), no1 = o.no; no('boss', 'ctOk', /没有报价/, o.id, true); const q = ok('lu', 'quoteQuick', quick), x = ok('lu', 'orderAttach', o.id, q.id); assert.equal(x.no, no1); assert.equal(order(o.id).amount, r(q.price * 200)); ok('boss', 'ctOk', o.id, true); function r(v) { return Math.round(v * 100) / 100; } });
test('财务：期初、手工凭证、红冲、受控科目、结账与反结账', () => {
  no('wang', 'voucherAdd', /不平/, { desc: 'x', lines: '银行存款 借 100\n应付账款 贷 90 某厂' }); no('wang', 'voucherAdd', /自动记账/, { desc: 'x', lines: '原材料 借 100\n银行存款 贷 100' }); no('boss', 'voucherAdd', /无权/, {}); ok('wang', 'openingSave', { date: D(-1), lines: '银行存款 借 5000\n应收账款 借 800 旧客户\n应付账款 贷 300 旧供应商' }); no('wang', 'openingSave', /已经录过/, { lines: '银行存款 借 1' }); const v = ok('wang', 'voucherAdd', { desc: '房租', lines: '管理费用 借 1000\n银行存款 贷 1000' }); ok('wang', 'voucherRev', v.id, '录错'); no('wang', 'voucherRev', /已经红冲/, v.id, '再来'); const S = ev('statements()'), t = (l) => l.reduce((a, x) => a + x[1], 0); near(t(plain(S.assets)), t(plain(S.liab)) + t(plain(S.equity)), '资产负债表平衡');
  const m = D(0).slice(0, 7); no('wang', 'lockMonth', /还没结束/, m);
});
test('工资：核算、审批、发放三人分开，提成只算一次', () => { const m = D(0).slice(0, 7); ok('wang', 'payRun', m); const p = E.db.payrolls[0]; books('x'); no('wang', 'payOk', /无权/, p.id); assert.ok(p.rows.find((x) => x.name === '小卢').comm > 0); ok('boss', 'payOk', p.id); ok('wang', 'payPay', p.id); no('wang', 'payRun', /已核算/, m); assert.equal(ev(`commOrders('lu').length`), 0); });
test('员工交接：逐项确认后才能停用', () => { no('boss', 'userOff', /没交接/, 'lu'); const h = ok('he', 'handStart', 'lu', 'chen'); no('zhao', 'handOk', /接手人/, h.id, 0); ok('chen', 'handAll', h.id); assert.ok(h.items.some((x) => !x.ok), '实物要单独确认'); no('boss', 'userOff', /./, 'boss'); ok('chen', 'handOk', h.id, h.items.findIndex((x) => !x.ok)); assert.equal(h.status, '待停用'); ok('boss', 'userOff', 'lu'); assert.ok(!E.db.orders.some((o) => o.owner === 'lu' && !['done', 'void'].includes(o.stage)) && !E.db.customers.some((c) => c.owner === 'lu') && !E.db.prods.some((p) => p.owner === 'lu')); assert.throws(() => as('lu', 'claimNew', '差旅费', 1, 'x'), /停用/); ok('boss', 'userOff', 'lu'); });
test('岗位和店铺数据范围', () => { E.me = 'chen'; assert.ok(ev('myCusts().every((c)=>c.owner==="chen")')); ok('boss', 'userScope', 'chen', ['S2']); E.me = 'chen'; assert.ok(ev('myOrders().every((o)=>o.storeId==="S2")')); ok('boss', 'userScope', 'chen', []); E.me = 'liu'; assert.equal(ev('sees("sale")'), false); assert.ok(!ev('search("RC26")').length, '生产搜不到收款'); assert.equal(as('ext', 'claimNew', '差旅费', 1, 'x'), undefined); });
test('回收站、备份恢复、升级', () => {
  no('boss', 'recycleDo', /不能删除/, 'customers', ['C1']); const c = ok('chen', 'custSave', '', { name: '临时测试客户', phone: '13912345678' }); no('chen', 'custSave', /撞单/, '', { name: '别的', phone: '139 1234 5678' }); ok('boss', 'recycleDo', 'customers', [c.id]); ok('boss', 'recycleBack', E.db.recycle[0].id); assert.ok(E.db.customers.some((x) => x.id === c.id));
  const b = JSON.parse(JSON.stringify(ev('backupData()'))); E.me = 'boss'; const n = E.db.orders.length; E.db.orders.length = 0; ev(`globalThis.__b=${JSON.stringify(b)}`); assert.equal(ev('backupRestore(__b)'), true); assert.equal(E.db.orders.length, n); books('恢复后'); ev('__b.data.mats[0].value+=9'); assert.ok(!ev('backupRestore(__b)')); assert.match(msg, /账实不符/); assert.ok(!ev('backupRestore({})')); const old = E.migrate({ users: [], cfg: { people: 3 } }); assert.equal(old.cfg.people, 3); assert.equal(old.cfg.pricing.wasteRate, 3);
});
test('没有业务数据时不给经营评分', () => { const F = load(); F.emptyDB && (F.db = F.emptyDB()); assert.ok(F.eval('scores()').every((x) => x[1] === null)); });
test('动作中途出错时整体撤回', () => { const before = E.db.orders.length; assert.throws(() => E.exec('convert', [E.db.quotes.find((q) => q.status === '已报价').id, D(30), 30, { get cur() { throw new Error('坏参数'); } }], 'boss')); assert.equal(E.db.orders.length, before); });
test('随机操作 2500 步，每步账实一致且没有负数', () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = (l) => l[Math.floor(rnd() * l.length)], N = (n) => 1 + Math.floor(rnd() * n), db = () => E.db; let done = 0; const hit = {};
  const wh = (id) => (id && order(id) ? order(id).asg.wh : 'qiang'), O = (...s) => pick(db().orders.filter((o) => s.includes(o.stage))), W = (s) => pick(db().wos.filter((w) => w.status === s)), H = (s) => pick(db().ships.filter((x) => x.status === s));
  const acts = [
    () => { const u = pick(['lu', 'chen']), c = pick(db().customers.filter((x) => x.owner === u)); return c && [u, 'quoteQuick', { ...quick, custId: c.id, storeId: pick(['S1', 'S2']), qty: N(300), fabric: pick(['F420', 'F600', 'F210']), type: pick(['rect', 'square', 'round', 'chair']), D: 80 + N(40) }]; }, () => { const q = pick(db().quotes.filter((x) => x.status === '已报价')); return q && [q.owner, 'convert', q.id, D(N(40)), N(60), rnd() < 0.2 ? { cur: 'USD', fx: 7.1 } : {}]; }, () => { const o = O('contract'); return o && ['boss', 'ctOk', o.id, rnd() < 0.9, 'x']; },
    () => { const o = pick(db().orders.filter((x) => !['contract', 'void', 'done', 'sample'].includes(x.stage))); return o && ['wang', 'cashIn', o.id, Math.round(ev(`owed(order('${o.id}'))`) / o.fx * pick([1, 1, 0.5]) * 100) / 100, '货款', '', '', o.fx * (0.98 + rnd() * 0.04)]; }, () => { const p = pick(db().pos.filter((x) => x.status === '草稿')); return p && ['zhou', 'poSubmit', p.id]; }, () => { const p = pick(db().pos.filter((x) => x.status === '待审批')); return p && ['boss', 'poApprove', p.id]; }, () => { const p = pick(db().pos.filter((x) => ['待到货', '部分到货'].includes(x.status))); return p && [wh(p.orderId), 'poReceive', p.id, rnd() < 0.4 ? p.lines.map((l) => l.qty * rnd()) : null, 'A-05']; }, () => { const l = pick(db().lots.filter((x) => x.status === '待验')); return l && ['wu', 'lotQc', l.id, 100, rnd() < 0.8 ? 5 : 90, 0.3]; }, () => { const l = pick(db().lots.filter((x) => x.status === '不合格')); return l && ['zhou', 'lotReturn', l.id]; },
    () => { const o = O('prep', 'make'); return o && [o.asg.mer, 'woPart', o.id, N(100)]; }, () => { const w = W('待领料'); return w && w.qty > 1 && [order(w.orderId).asg.mer, 'woSplit', w.id, N(w.qty - 1)]; }, () => { const w = W('待领料'); return w && [order(w.orderId).asg.mer, 'outNew', w.id, '示例加工二厂', 8, 1]; }, () => { const w = W('待领料'); return w && [wh(w.orderId), 'woIssue', w.id]; }, () => { const w = W('生产中'); return w && ['liu', 'stepDo', w.id, 'all']; }, () => { const w = W(pick(['生产中', '返工中'])); return w && ['liu', 'woFinish', w.id]; }, () => { const w = W('待质检'); return w && ['wu', 'qcDo', w.id, rnd() < 0.3 ? N(5) : 0, rnd() < 0.2 ? N(3) : 0]; }, () => { const x = pick(db().outs.filter((y) => ['委外中', '部分回货'].includes(y.status))); return x && [wh(x.orderId), 'outBack', x.id, rnd() < 0.6 ? x.qty : N(x.qty), rnd() * 5]; },
    () => { const w = W('生产中'); return w && ['liu', 'woExtraAsk', w.id, pick(['F420', 'A_BIND']), rnd() < 0.5 ? 3 : -1, '测试']; }, () => { const t = pick(db().whTasks.filter((x) => x.status === '待办')); return t && ['qiang', 'taskDo', t.id, { to: 'A-05' }]; }, () => { const o = O('ship'); return o && [wh(o.id), 'pickDo', o.id, rnd() < 0.8 ? null : N(o.qty)]; }, () => { const s = H('待复核'); return s && [s.pick === 'ma' ? 'qiang' : 'ma', 'checkDo', s.id, rnd() < 0.9 ? s.qty : 0]; }, () => { const s = H('待打包'); return s && [wh(s.orderId), 'packDo', s.id, s.cartons, 9]; }, () => { const s = H('待发货'); return s && [wh(s.orderId), 'shipDo', s.id, '德邦', N(99), '']; },
    () => { const o = pick(db().orders.filter((x) => x.shipped && x.type !== '补发')); return o && [o.owner, 'afterNew', o.id, { type: pick(['退款', '退货退款', '补发', '返工', '报废补偿']), qty: N(4), amt: N(80), reason: 'x' }]; }, () => { const a = pick(db().afters.filter((x) => x.status === '待审批')); return a && ['boss', 'afterOk', a.id, rnd() < 0.8, 'x']; }, () => { const a = pick(db().afters.filter((x) => x.status === '待收货')); return a && [wh(a.orderId), 'afterBack', a.id, N(3)]; }, () => { const a = pick(db().afters.filter((x) => x.status === '待退款')); return a && ['wang', 'afterPay', a.id]; }, () => { const a = pick(db().afters.filter((x) => x.status === '返工中')); return a && ['liu', 'afterRework', a.id, 5, 'x']; },
    () => { const m = pick(db().mats.filter((x) => x.stock > 10)); return ['qiang', 'countNew', [{ mat: m.id, real: Math.round(m.stock * (0.9 + rnd() * 0.12)) }]]; }, () => { const c = pick(db().counts.filter((x) => x.status === '待审批')); return c && ['wang', 'countOk', c.id]; }, () => { const o = pick(db().orders.filter((x) => ['deposit', 'prep', 'make'].includes(x.stage))); return o && rnd() < 0.05 && ['boss', 'voidOrder', o.id, 'x']; }, () => { const o = pick(db().orders.filter((x) => x.shippedAmt > x.invoiced)); return o && ['wang', 'invoice', o.id, '普票', '']; }, () => { const o = O('bill'); return o && ['wang', 'closeOrder', o.id]; }, () => { const o = O('deposit', 'prep'); return o && [o.owner, 'ctEdit', o.id, { qty: N(200), why: 'x' }]; }, () => { const o = pick(db().orders.filter((x) => x.contract.pending)); return o && ['boss', 'ctOk', o.id, true]; }, () => { const d = pick([...db().pos.filter((x) => x.status === '已入库'), ...db().outs.filter((x) => x.status === '待付加工费' && !x.billed)]); return d && ['wang', 'billFor', d.id, { code: 'R' + db().bills.length, amt: ev(`billDue(billDoc('${d.id}'))`), type: pick(['专票', '普票']), rate: 13 }]; }, () => { const p = pick(db().pos.filter((x) => x.status === '已对账')); return p && ['wang', 'poPay', p.id]; }, () => { const p = pick(db().outs.filter((x) => x.status === '待付加工费' && x.billed)); return p && ['wang', 'outPay', p.id]; },
  ];
  for (let i = 0; i < 2500; i++) { const a = pick(acts)(); if (!a) continue; const r = as(...a); if (r !== undefined && r !== false) { done++; hit[a[1]] = (hit[a[1]] || 0) + 1; } const at = `第 ${i} 步 ${a[1]}（${msg}）`; books(at);
    for (const m of E.db.mats) { assert.ok(m.stock >= -0.01 && m.reserved >= -0.01 && (m.hold || 0) >= -0.01, `${at} ${m.name} ${m.stock}/${m.reserved}/${m.hold}`); assert.ok(m.reserved + (m.hold || 0) <= m.stock + 0.05, `${at} ${m.name} 占用超过库存 ${m.reserved}+${m.hold} > ${m.stock}`); near(Object.values(m.locs).reduce((x, y) => x + y, 0), m.stock, at + ' 库位合计 ' + m.name); near(E.db.orders.reduce((x, o) => x + o.bom.filter((b) => b.mat === m.id).reduce((y, b) => y + b.reserved, 0), 0), m.reserved, at + ' 占用合计 ' + m.name); }
    for (const o of E.db.orders) assert.ok(o.wip >= -0.01 && o.fgVal >= -0.01 && o.adv >= -0.01 && o.ar >= -0.01 && o.fgQty >= 0 && o.shipped <= o.qty, at + ' ' + o.no); }
  if (process.env.DEBUG) { const c = (l, k) => l.reduce((m, x) => ((m[x[k]] = (m[x[k]] || 0) + 1), m), {}); console.log(hit, c(E.db.orders, 'stage'), c(E.db.wos, 'status'), c(E.db.pos, 'status'), c(E.db.ships, 'status')); }
  assert.ok(done > 500, '有效操作 ' + done); assert.ok(Object.keys(hit).length > 28, '覆盖动作 ' + Object.keys(hit).length + ' ' + Object.keys(hit)); assert.ok(E.db.orders.filter((o) => o.stage === 'done').length >= 3); console.log('  随机有效操作', done, '步，覆盖', Object.keys(hit).length, '种动作');
});
E.seed(); books('演示数据'); let bad = 0; for (const [n, f] of T) { try { E.seed(); rich(); f(); console.log('PASS', n); } catch (e) { bad++; console.log('FAIL', n, '\n ', (e.stack || e).toString().split('\n').slice(0, 7).join('\n  ')); } } process.exitCode = bad ? 1 : 0;
