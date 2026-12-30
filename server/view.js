'use strict';
/* 服务器按岗位和数据范围裁剪数据。和业务层跑在同一个上下文里，直接用 canSee、seeDesign 这些规则，不另写一套。
 * 原则：看不到的记录不发，看不到的金额清零；清零后界面本来就不显示这些列，接口里也拿不到。 */
const NO_PWD = (u) => ({ id: u.id, acc: u.acc, name: u.name, role: u.role, off: u.off || '' });
const wipe = (x, keys) => { for (const k of keys) if (k in x) x[k] = typeof x[k] === 'string' ? '' : 0; return x; };
const hideMoney = (s) => String(s || '').replace(/-?[¥$€]\s?[\d,.]+/g, '＊');

function viewFor(uid) {
  ME = uid; const u = me(), r = u.role, top = ['boss', 'fin'].includes(r) && !(u.stores || []).length;
  const own = (L) => clone(L); if (top) { const d = clone(DB); d.users = d.users.map((x) => ({ ...NO_PWD(x), stores: x.stores || [] })); if (r !== 'boss') d.recycle = []; return d; }
  const S = { sale: sees('sale'), buy: sees('buy'), cost: sees('cost') }, is = (...a) => a.includes(r), v = {}; for (const c of COLLECTIONS) v[c] = [];
  /* 先算好需要全量数据的结果，只把结论给前端 */
  const orders = r === 'ext' ? DB.orders.filter((o) => storeOk(o.storeId)) : DB.orders.filter(canSee), O = new Set(orders.map((o) => o.id)), inO = (x) => !x.orderId || O.has(x.orderId), mineO = (x) => x.orderId && O.has(x.orderId);
  const sc = schedule(), T = tasks().filter((t) => is('boss') || t.roles.includes(r)).filter((t) => !t.oid || O.has(t.oid)).map((t) => ({ ...t, text: S.sale || S.buy ? t.text : hideMoney(t.text) }));
  v.view = { sched: { rows: sc.rows.filter((x) => O.has(x.oid)).map(({ o, ...x }) => x), free: sc.free }, tasks: T, issues: allowed('diag') ? clone(issues()) : [], checks: is('ops', 'ext', 'fin', 'boss') ? checks() : [] };
  const gates = {}; if (!S.sale) orders.forEach((o) => { if (!isLive(o) || o.stage === 'contract' || o.goods === undefined && !o.res) return; try { const g = shipGate(o); gates[o.id] = { ok: g.ok, why: g.ok ? '货款条件已满足' : '还没达到发货前的收款条件，请联系业务或财务' }; } catch (e) { gates[o.id] = { ok: false, why: '收款条件待核实' }; } });

  v.entities = is('boss', 'ops', 'fin', 'sales', 'ext') ? own(DB.entities) : DB.entities.map((e) => ({ id: e.id, name: e.name, tax: e.tax }));
  v.stores = own(DB.stores.filter((s) => storeOk(s.id) || orders.some((o) => o.storeId === s.id)));
  v.users = DB.users.map((x) => ({ ...NO_PWD(x), ...(is('boss', 'ops', 'fin') || x.id === ME ? { stores: x.stores || [] } : {}) }));
  v.staff = DB.staff.map((s) => (is('fin') || s.user === ME ? clone(s) : is('ops') ? wipe(clone(s), ['base', 'idNote']) : { id: s.id, name: s.name, job: s.job, user: s.user, share: s.share, match: s.match, leave: s.leave, base: 0 }));
  v.suppliers = is('ops', 'buyer', 'fin') ? own(DB.suppliers) : DB.suppliers.map((s) => ({ id: s.id, name: s.name, type: s.type, rate: s.rate, lead: s.lead, daily: s.daily, terms: '' }));
  const cIds = new Set(orders.map((o) => o.custId)); if (is('pricer')) DB.designs.forEach((d) => d.custId && cIds.add(d.custId));
  v.customers = is('ops', 'fin', 'boss') ? own(DB.customers) : is('sales') ? DB.customers.filter((c) => c.owner === ME || lastTouch(c) > c.protectDays || cIds.has(c.id)).map((c) => (c.owner === ME ? clone(c) : { ...bareCust(c), city: c.city, owner: c.owner, since: plus(today(), -lastTouch(c)), protectDays: c.protectDays })) : DB.customers.filter((c) => cIds.has(c.id)).map((c) => ({ ...bareCust(c), ...(is('wh', 'mer', 'express') ? { contact: c.contact, phone: c.phone, city: c.city, country: c.country } : {}) }));

  const M = S.buy || S.cost; v.mats = DB.mats.map((m) => { const x = clone(m); if (!M) wipe(x, ['price', 'value']); if (!S.sale) wipe(x, ['ask']); return x; }); v.holds = own(DB.holds);
  v.prods = DB.prods.map((p) => { const x = clone(p); if (!S.sale && !S.cost) wipe(x, ['profit']); if (!S.cost && !is('prod')) x.procs = x.procs.map(([n]) => [n, 0]); return x; });
  v.listings = DB.listings.filter((l) => storeOk(l.storeId)).map((l) => (S.sale ? clone(l) : wipe(clone(l), ['price'])));
  if (allowed('designs') || allowed('pricing') || is('fin')) v.designs = own(DB.designs.filter(seeDesign));
  if (S.sale || allowed('quotes')) v.quotes = own(DB.quotes.filter((q) => (r !== 'sales' || q.owner === ME) && storeOk(q.storeId)));

  v.orders = orders.map((o) => { const x = clone(o);
    if (!S.sale && r !== 'ext') { wipe(x, ['price', 'amount', 'priceF', 'amountF', 'received', 'adv', 'ar', 'shippedAmt', 'invoiced', 'fx', 'invoicedNote']); if (x.contract) { x.contract = { ver: x.contract.ver, status: x.contract.status, by: x.contract.by, date: x.contract.date, why: '', hist: [], ...(x.contract.pending ? { pending: { why: '合同变更待审批' } } : {}) }; } if (gates[o.id]) x.gate = gates[o.id]; }
    if (!S.cost && r !== 'ext') { wipe(x, ['wip', 'fgVal']); x.actual = { material: 0, labor: 0, freight: 0, after: 0, loss: 0 }; x.est = { unit: 0, total: 0, freight: 0, proc: x.est.proc }; if (x.res) { delete x.res.cost; for (const q of x.res.req || []) delete q.price; } if (!is('prod')) x.procs = (x.procs || []).map(([n]) => [n, 0]); }
    return x; });
  const P = (o) => orders.find((y) => y.id === o);
  if (is('ops', 'buyer', 'fin', 'wh', 'mer', 'qc', 'sales')) v.pos = DB.pos.filter(inO).filter((p) => p.orderId || is('ops', 'buyer', 'fin', 'wh')).map((p) => { const x = clone(p); if (!S.buy) { wipe(x, ['amount', 'recvAmt', 'retAmt', 'taxAmt', 'rate']); x.lines.forEach((l) => { l.price = 0; }); } return x; });
  v.wos = DB.wos.filter(mineO).map((w) => { const x = clone(w); if (!S.cost) wipe(x, ['cost']); if (!S.cost && !is('prod')) x.steps.forEach((s) => { s.rate = 0; }); return x; });
  v.outs = DB.outs.filter(mineO).map((x) => (S.buy || is('mer') ? clone(x) : wipe(clone(x), ['fee', 'taxAmt', 'deduct', 'rate'])));
  if (!is('express', 'pricer', 'ext')) { const seen = new Set(v.pos.map((p) => p.id)); v.lots = DB.lots.filter((l) => seen.has(l.poId)).map((l) => (S.buy ? clone(l) : wipe(clone(l), ['price', 'rate']))); }
  v.ships = DB.ships.filter(mineO).map((s) => { const x = clone(s); if (!S.sale && r !== 'ext') wipe(x, ['gross']); if (!S.cost && r !== 'ext') wipe(x, ['cost']); if (!S.sale && !is('express', 'wh', 'ext')) wipe(x, ['freight']); return x; });
  if (S.sale || r === 'ext') { v.receipts = own(DB.receipts.filter(mineO)); v.invoices = own(DB.invoices.filter(mineO)); if (is('sales')) v.receipts.forEach((x) => { x.memo = ''; }); }
  v.afters = DB.afters.filter(mineO).map((a) => (S.sale || is('mer') ? clone(a) : wipe(clone(a), ['amt', 'fee', 'cost'])));
  if (is('ops', 'fin', 'buyer', 'ext')) v.bills = own(DB.bills); if (is('ops', 'fin', 'ext') && !(u.stores || []).length) { v.vouchers = own(DB.vouchers); if (!is('ops')) { v.payments = own(DB.payments); v.bank = own(DB.bank); } } if (is('fin')) v.payrolls = own(DB.payrolls);
  if (allowed('inventory')) v.moves = own(DB.moves); if (is('ops', 'wh', 'fin')) v.counts = DB.counts.map((c) => { const x = clone(c); if (!S.buy) for (const l of x.lines) delete l.price; return x; });
  v.claims = own(DB.claims.filter((c) => is('fin') || c.by === ME)); v.fixes = own(DB.fixes.filter((f) => is('ops', 'fin') || f.role === r || f.by === ME)); v.docs = own(DB.docs.filter(seeDoc)); if (allowed('inventory')) { v.locs = own(DB.locs); v.whTasks = own(DB.whTasks); }
  v.handovers = own(DB.handovers.filter((h) => is('ops') || h.from === ME || h.to === ME));
  v.contracts = own(DB.contracts.filter((c) => (S.sale || (is('buyer') && c.supplier)) && (!c.orderId || O.has(c.orderId)) && (r !== 'sales' || !c.custId || (cust(c.custId) || {}).owner === ME) && (r !== 'sales' || !c.supplier || c.by === ME)));
  if (can('recycle')) v.recycle = own(DB.recycle); v.templates = own(DB.templates); v.inbox = own(DB.inbox.filter((x) => is('ops') || x.by === ME)); v.kv = own(DB.kv); if (allowed('audit')) v.audit = own(DB.audit);
  v.cfg = clone(DB.cfg); if (!is('ops', 'fin', 'boss')) { delete v.cfg.salary; if (!S.cost && !is('prod', 'mer', 'buyer')) v.cfg.wage = DB.cfg.wage; } v.seq = {}; v.ver = DB.ver; return v;
}
const bareCust = (c) => ({ id: c.id, name: c.name, level: '', owner: '', credit: 0, term: 0, links: [], follows: [], payers: [], tags: [], since: c.since, protectDays: c.protectDays });
/* 文件能不能下载：自己传的，或者有权限看引用它的资料、识别件、报销 */
function fileOk(uid, id, by) { ME = uid; return by === uid || role() === 'boss' || DB.docs.some((d) => d.file === id && seeDoc(d)) || DB.inbox.some((x) => x.file === id && role() === 'ops') || DB.claims.some((c) => { const d = byId('docs', c.doc); return d && d.file === id && role() === 'fin'; }); }
