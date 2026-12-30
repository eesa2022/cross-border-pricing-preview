// 界面测试：真实浏览器里把每个岗位的每个页面、页签、弹窗都打开一遍，再走关键流程。电脑和手机两种宽度。
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright-core');
const root = path.join(__dirname, '../..'), T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
const only = process.argv[2] || '';
let n = 0; const ok = (m) => { n++; console.log('✓ ' + m); };
(async () => {
  await new Promise((d) => srv.listen(0, d)); const url = `http://127.0.0.1:${srv.address().port}/erp/index.html`, br = await chromium.launch({ channel: 'chrome' });
  const open = async (w, h) => { const c = await br.newContext({ viewport: { width: w, height: h }, acceptDownloads: true }), p = await c.newPage(), err = []; p.on('pageerror', (e) => err.push(e.message + '\n' + String(e.stack).split('\n')[1])); p.on('console', (m) => m.type() === 'error' && !/favicon|net::ERR/.test(m.text()) && err.push(m.text())); await p.goto(url); await p.waitForFunction('window.U && DB && document.querySelector(".nav")'); return { p, err, c }; };
  const noErr = (e, w) => { const x = e.splice(0); assert(!x.length, w + '：' + x.slice(0, 5).join('\n')); };

  /* 1 静态：所有按钮都有对应处理 */
  if (!only || only === 'a') {
    const { p, err } = await open(1360, 900);
    const src = ['core', 'pages', 'pages2', 'order', 'docs', 'pricing', 'ai', 'guide', 'events'].map((f) => fs.readFileSync(path.join(root, 'erp/src/ui', f + '.js'), 'utf8')).join('\n');
    const names = new Set([...src.matchAll(/\bb\((?:'[^']*'|`[^`]*`|[^,()]+(?:\([^()]*\))?[^,]*?), '([A-Za-z0-9]+)'/g), ...src.matchAll(/btn\('[^']+', (?:'[^']*'|`[^`]*`|[^,]+), '([A-Za-z0-9]+)'/g), ...src.matchAll(/data-a="([A-Za-z0-9]+)"/g)].map((m) => m[1]));
    const miss = await p.evaluate((L) => L.filter((x) => !ACT[x] && !COMMANDS[x]), [...names]); assert.deepEqual(miss, []); ok(`${names.size} 种按钮都有处理函数`);

    /* 2 每个岗位、每个页面、每个页签 */
    const seen = await p.evaluate(async () => {
      const bad = [], acts = {}; let views = 0; toast = () => {}; const TABS = ['fin', 'pur', 'prd', 'inv', 'itm', 'rep', 'org', 'ppl', 'doc', 'sku', 'ord', 'ai'];
      for (const u of DB.users.slice()) { ME = u.id; for (const v of Object.keys(PAGES)) { if (!allowed(v)) continue; ACT.go(v); const tabs = [...document.querySelectorAll('#pageHost [role=tab]')].map((x) => x.dataset.id); for (const t of tabs.length ? tabs : ['']) { if (t) ACT.tab(t); views++; const h = $q('#pageHost').innerHTML; if (/undefined|NaN|\[object|Infinity/.test($q('#pageHost').innerText)) bad.push(`${u.role} ${v} ${t}: ` + ($q('#pageHost').innerText.match(/.{0,40}(undefined|NaN|\[object|Infinity).{0,20}/) || [''])[0]); document.querySelectorAll('#pageHost [data-a]').forEach((x) => { acts[x.dataset.a] = acts[x.dataset.a] || [u.id, x.dataset.id || '', v, t]; }); } }
        for (const o of myOrders()) { ACT.openOrder(o.id); if (/undefined|NaN|\[object/.test($q('.drawer').innerText)) bad.push(`${u.role} ${o.no}: ` + $q('.drawer').innerText.match(/.{0,40}(undefined|NaN|\[object).{0,20}/)[0]); document.querySelectorAll('.drawer [data-a]').forEach((x) => { acts[x.dataset.a] = acts[x.dataset.a] || [u.id, x.dataset.id || '', 'orders', '', o.id]; }); } OPEN = null; }
      window.ACTS = acts; return { bad, views, n: Object.keys(acts).length };
    });
    assert.deepEqual(seen.bad, []); noErr(err, '页面'); ok(`${seen.views} 个岗位页面和页签没有错误，出现 ${seen.n} 种按钮`);

    /* 3 每个会弹窗的按钮都打开一次，检查内容 */
    const dlg = await p.evaluate(async () => {
      const bad = []; let c = 0; for (const [a, [u, id, v, t, o]] of Object.entries(ACTS)) { if (!/^ask|^open(Quote|Cust)|^doc$|^cutSheet|^designCard|^view|^inboxText|^pricingHints/.test(a)) continue; ME = u; VIEW = v; OPEN = o || null; if (t) ACT.tab(t); else render(); MODAL = null; try { await ACT[a](id); } catch (e) { bad.push(a + ' ' + id + '：' + e.message + String(e.stack).split('\n')[1]); continue; } await new Promise((r) => setTimeout(r, 5)); c++; const m = $q('.modal'); if (m && /undefined|NaN|\[object/.test(m.innerText + [...m.querySelectorAll('input')].map((x) => x.value).join())) bad.push(a + '：' + m.innerText.slice(0, 200)); } MODAL = null; OPEN = null; ME = 'boss'; ACT.go('home'); return { bad, c };
    });
    assert.deepEqual(dlg.bad, []); noErr(err, '弹窗'); ok(`${dlg.c} 个弹窗都能打开`); await p.context().close();
  }

  /* 点按钮、填弹窗。who 切岗位；a 是动作名；match 在按钮的 data-id 里找；form 按字段名填 */
  const kit = (p) => {
    const as = (u) => p.evaluate((x) => { if (ME !== x) ACT.switchTo(x); }, u), click = async (a, match = '') => { const r = await p.evaluate(([x, m]) => { const el = [...document.querySelectorAll(`.erp [data-a="${x}"]`)].reverse().find((e) => (e.dataset.id || '').includes(m)); if (!el) return '页面上没有按钮 ' + x + ' ' + m; el.click(); }, [a, match]); assert(!r, r); await p.waitForTimeout(30); };
    const fill = async (form) => { for (const [k, v] of Object.entries(form)) { const el = p.locator('#m_' + k); if (await el.evaluate((e) => e.tagName) === 'SELECT') await el.selectOption(String(v)); else await el.fill(String(v)); } }, okay = async () => { await p.locator('.modal [data-a=okModal]').click(); await p.waitForFunction(() => !BUSY); await p.waitForTimeout(30); };
    const act = async (u, a, match, form) => { await as(u); await click(a, match); if (form) { assert(await p.locator('.modal').count(), a + ' 没有弹窗'); await fill(form); await okay(); const t = await p.evaluate(() => (MODAL && MODAL.fields ? '弹窗没关：' + document.querySelector('#erpToast').textContent : '')); assert(!t, a + ' ' + t); } }; return { as, click, fill, okay, act };
  };
  /* 4 专业核价：挂载后的结果和独立核价页逐项相同；保存、版本、恢复、返单、锁定 */
  if (!only || only === 'b') {
    const { p, err } = await open(1360, 900), k = kit(p), alone = await (await br.newContext()).newPage(); await alone.goto(url.replace('/erp/', '/'));
    const kinds = await p.evaluate(() => { ACT.go('pricing'); return Object.keys(Templates.TYPES); });
    for (const t of kinds) for (const q of [30, 800]) { const S = await p.evaluate(([t, q]) => { const S = newScheme(); Scheme.switchType(S.product, t); Scheme.syncTemplate(S, true); S.pricing.orderQty = q; PricingHost.api.load(S); return PricingHost.api.state(); }, [t, q]);
      const a = await p.evaluate(() => { const R = PricingHost.api.result(); return [R.cost, R.pkg, snapshot(PricingHost.api.state()).cost, document.querySelector('#pricingHost [data-o="cost"]').textContent]; }), z = await alone.evaluate((S) => { const R = Scheme.calc(Scheme.normalize(JSON.parse(JSON.stringify(S)))); return [R.cost, R.pkg]; }, S);
      assert.equal(JSON.stringify(a.slice(0, 2)), JSON.stringify(z), t + ' ' + q); assert(Math.abs(a[0].cost - a[2].cost) < 1e-9); assert(a[3].includes(a[0].cost.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')), a[3]); }
    ok(`${kinds.length} 种款式 × 2 种数量：ERP 内的专业核价和独立核价页结果完全相同`);
    const same = await p.evaluate(() => { const f = { type: 'rect', L: 210, W: 95, H: 80, fabric: DB.mats[0].id, qty: 260, profit: 28, freight: 3.5 }, S = quickScheme(f), a = snapshot(S); PricingHost.api.load(S); return [a.cost, PricingHost.api.result().cost]; }); for (const x of ['cost', 'untaxed', 'plain', 'vat']) assert(Math.abs(same[0][x] - same[1][x]) < 1e-9); ok('同参数下快速核价和专业核价一致');
    await k.as('lu'); await p.evaluate(() => PricingHost.api.load(Object.assign(newScheme(), { name: '界面测试罩' }))); await p.evaluate(() => ACT.go('pricing'));
    const L = p.locator('#pricingHost input[data-k*="rect.L"], #pricingHost #params input').first(); await L.fill('233'); await L.dispatchEvent('change'); await p.waitForTimeout(500); await k.click('pricingSave'); await p.waitForTimeout(100);
    let d = await p.evaluate(() => { const d = DB.designs.find((x) => x.name === '界面测试罩'); return d && { id: d.id, v: d.versions.length, L: d.versions[0].S.product.params.rect.L, c: d.versions[0].res.cost.cost }; }); assert(d && d.L === 233, JSON.stringify(d));
    await L.fill('150'); await L.dispatchEvent('change'); await p.waitForTimeout(500); await k.click('pricingSave'); await p.waitForTimeout(100);
    await p.reload(); await p.waitForFunction('window.U && DB'); await p.evaluate((id) => ACT.openDesign(id + '|1'), d.id); await p.waitForTimeout(200);
    const back = await p.evaluate(() => [PricingHost.api.state().product.params.rect.L, PricingHost.api.result().cost.cost, DB.designs.find((x) => x.name === '界面测试罩').versions.length]); assert.deepEqual([back[0], back[2]], [233, 2]); assert(Math.abs(back[1] - d.c) < 1e-9); ok('方案保存两版，刷新后打开旧版，尺寸和价格原样恢复');
    await k.click('pricingQuote'); await p.waitForTimeout(200); const q = await p.evaluate(() => { const q = DB.quotes[0]; return { id: q.id, p: q.price, r: q.res, name: q.name }; }); assert.equal(q.name, '界面测试罩');
    await p.evaluate(() => ACT.closeModal()); await k.act('lu', 'askConvert', q.id, { due: await p.evaluate(() => plus(today(), 25)), dep: 30 }); const o = await p.evaluate(() => { const o = DB.orders[0]; return { id: o.id, p: o.price, u: o.est.unit, bom: o.bom, res: o.res, tax: o.tax, d: o.designId, v: o.designVer }; });
    assert.equal(o.p, q.p); assert.deepEqual(o.res, q.r); await k.act('boss', 'ctYes', o.id); assert(await p.evaluate(([d, v]) => !!verOf(design(d), v).locked, [o.d, o.v])); ok('核价 → 报价 → 订单：金额、税率、用料、快照不变；合同生效后版本锁定');
    const frozen = await p.evaluate((id) => { DB.mats.forEach((m) => { m.price *= 2; }); const o = order(id); return [o.price, o.est.unit, JSON.stringify(o.res)]; }, o.id); assert.deepEqual(frozen, [o.p, o.u, JSON.stringify(o.res)]);
    await k.act('lu', 'askReorder', o.id, { p: '1' }); await p.waitForTimeout(200); const re = await p.evaluate(() => [VIEW, PricingHost.api.state().product.params.rect.L, PricingHost.api.result().cost.cost]); assert.equal(re[0], 'pricing'); assert.equal(re[1], 233); assert(re[2] > o.u); ok('返单恢复完整方案并按现价重核，原订单不受涨价影响');
    await p.evaluate((id) => ACT.designCard(id), o.d); assert((await p.locator('.modal').innerText()).includes('生产版本，已锁定')); noErr(err, '核价流程'); await p.context().close(); await alone.context().close();
  }

  /* 5 全流程，手机宽度：识别询价 → 报价 → 合同 → 打样 → 定金 → 采购 → 验布 → 领料 → 报工 → 质检 → 分批发货 → 收款 → 开票 → 结案 → 复盘 */
  if (!only || only === 'c') {
    const { p, err } = await open(390, 800), k = kit(p), one = (f, ...a) => p.evaluate(f, ...a), O = 'DB.orders[0]';
    await k.as('lu'); await one(() => { TAB.ai = 'scan'; ACT.go('ai'); }); await p.fill('#ai_text', '做120个长方形桌罩 160x90x75cm 420D 请报价'); await k.click('scanText'); await p.waitForTimeout(80); await k.click('inboxUse'); await p.waitForTimeout(120);
    assert.deepEqual(await one(() => [VIEW, +QF.L, +QF.W, +QF.H, +QF.qty, DB.inbox[0].status]), ['quotes', 160, 90, 75, 120, '已采用']); await k.click('saveQuick'); await p.waitForTimeout(80); await one(() => ACT.closeModal());
    await k.act('lu', 'askConvert', await one(() => DB.quotes[0].id), { due: await one(() => plus(today(), 30)), plan: '定金 30 生产前\n尾款 70 发货后 30', sample: '1' }); const id = await one(() => DB.orders[0].id), st = () => one((i) => order(i).stage, id); await k.act('he', 'ctYes', id); assert.equal(await st(), 'sample');
    await k.act('sun', 'askSampleSend', id, { t: 'SF001' }); await k.act('lu', 'askSample', id, { ok: '', n: '折边再窄一点' }); await k.act('sun', 'askSampleSend', id, { t: 'SF002' }); await k.act('lu', 'askSample', id, { ok: '1' }); await one((i) => { cust(order(i).custId).credit = 1e6; }, id);
    await k.act('wang', 'askCash', id, {}); await one((i) => { const o = order(i); for (const r of Object.keys(ASG)) o.asg[r] = DB.users.find((u) => u.role === r).id; }, id); const B = await one((i) => order(i).asg, id);
    for (let i = 0; i < 6 && await st() === 'prep'; i++) { const po = await one((i) => DB.pos.filter((p) => p.orderId === i && !['已入库', '已作废'].includes(p.status)).map((p) => p.id), id); for (const x of po) { await k.as(B.buyer); await one(() => { OPEN = null; ACT.go('purchase'); }); await k.act(B.buyer, 'poSubmit', x); await one(() => ACT.switchTo('boss')); await k.act('boss', 'poApprove', x); await k.act(B.wh, 'askRecv', x, {}); }
      await k.as(B.qc); await one(() => { TAB.prd = 'lot'; ACT.go('production'); }); for (const l of await one((i) => DB.lots.filter((l) => l.status === '待验' && (po(l.poId) || {}).orderId === i).map((l) => l.id), id)) await k.act(B.qc, 'askLot', l, { m: 100, p: 5, d: 0.3 }); }
    assert.equal(await st(), 'make'); await one((i) => ACT.openOrder(i), id); const w = await one((i) => wosOf(order(i))[0].id, id); await k.as(B.wh); await one((i) => ACT.openOrder(i), id); await k.act(B.wh, 'woIssue', w); const prod = await one(() => DB.users.find((u) => u.role === 'prod').id); await k.as(prod); await one((i) => ACT.openOrder(i), id); await k.act(prod, 'askStep', w + '|0', { q: 50 }); await k.act(prod, 'askStepAll', w, {}); await k.act(prod, 'woFinish', w);
    await k.as(B.qc); await one((i) => ACT.openOrder(i), id); await k.act(B.qc, 'askQc', w, { b: 20, s: 0, n: '跳针' }); const ship = async (n) => { await k.as(B.wh); await one((i) => ACT.openOrder(i), id); await k.act(B.wh, 'askPick', id, { q: n }); await k.as(B.qc); await one((i) => ACT.openOrder(i), id); await k.act(B.qc, 'askCheck', '', { q: n }); await k.as(B.wh); await one((i) => ACT.openOrder(i), id); await k.act(B.wh, 'askPack', id, { kg: 80 }); await k.act(B.wh, 'askShip', id, { f: 60, t: 'DB123' }); };
    await ship(100); await k.as(prod); await one((i) => ACT.openOrder(i), id); await k.act(prod, 'woFinish', w); await k.as(B.qc); await one((i) => ACT.openOrder(i), id); await k.act(B.qc, 'askQc', w, { b: 0 }); await ship(20); assert.equal(await st(), 'collect', JSON.stringify(await one((i) => [order(i).shipped, order(i).ready, shipsOf(order(i)).map((s) => [s.no, s.qty, s.status]), wosOf(order(i)).map((w) => [w.no, w.qty, w.status, w.left]), $q('#erpToast').textContent], id)));
    await k.as('wang'); await one((i) => ACT.openOrder(i), id); await k.act('wang', 'askCash', id, {}); await k.act('wang', 'askInvoice', id, {}); await k.act('wang', 'closeOrder', id); assert.equal(await st(), 'done');
    const end = await one((i) => { const o = order(i), p = profitOf(o); return { bad: checks().filter((c) => !c[4]).map((c) => c[0]), ar: o.ar, adv: o.adv, wip: o.wip, fg: o.fgVal, p, ships: shipsOf(o).length }; }, id); assert.deepEqual([end.bad, end.ar, end.adv, end.wip, end.fg, end.ships], [[], 0, 0, 0, 0, 2]); assert(end.p.rev > 0 && end.p.cost > 0);
    await k.as('boss'); await one(() => { OPEN = null; ACT.go('report'); }); assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); noErr(err, '手机全流程'); ok('手机宽度走完全流程，两批发货，8 项账实核对一致');

    /* 6 系统功能：搜索、备份恢复、回收站、导出、深色 */
    await p.fill('#e_q', '露营'); assert(await p.locator('.hits button').count() > 0); await p.keyboard.press('Escape'); const dl = p.waitForEvent('download'); await one(() => { TAB.sys = ''; ACT.go('system'); }); await k.click('backup'); const f = await (await dl).path(), n0 = await one(() => DB.orders.length);
    await k.act('boss', 'askReseed', '', {}); assert.notEqual(await one(() => DB.orders.length), n0); await k.click('askRestore'); await p.setInputFiles('#m_f', f); await k.okay(); await p.waitForTimeout(200); assert.equal(await one(() => DB.orders.length), n0); ok('备份、重置、恢复后数据一致');
    await k.click('askRestore'); await p.setInputFiles('#m_f', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"erp","ver":4,"data":{}}') }); await k.okay(); assert.equal(await one(() => DB.orders.length), n0); await one(() => ACT.closeModal()); ok('坏备份被拒绝，现有数据不变');
    const xl = await one(async () => { MK.src = 'order'; MK.cols = null; const R = mkRows(MK), f = new File([toXlsx('订单', R)], 'a.xlsx'), B = await readSheet(f); return [R.length, B.length, String(R[1][0]), B[1][0], csvCell('=1+1')]; }); assert.equal(xl[0], xl[1]); assert.equal(xl[2], xl[3]); assert.equal(xl[4], "'=1+1"); ok('Excel 导出后能原样读回，CSV 不会执行公式'); noErr(err, '系统功能'); await p.context().close();
  }
  await br.close(); srv.close(); console.log(`界面测试通过 ${n} 项`);
})().catch((e) => { console.error(e.message.slice(0, 3000)); process.exit(1); });
