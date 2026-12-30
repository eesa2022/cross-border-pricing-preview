'use strict';
/* 仓储：库位、扫码、库内任务、调拨、盘点、现货预留 */

/* ============ 库位 ============ 容量用「占用 ÷ 容量」估算，容量单位和物料单位一致 */
const locOf = (code) => DB.locs.find((l) => l.code === code);
const locUse = (code) => sum(DB.mats, (m) => m.locs[code] || 0);
function locSave(id, v) { if (!guard('loc')) return; const code = clean(v.code).toUpperCase(), l = id && byId('locs', id); if (!code) return say('请填写库位编码'); if (DB.locs.some((x) => x !== l && x.code === code)) return say('库位编码已存在'); if (l && l.code !== code && locUse(l.code) > 0) return say('库位上还有货，不能改编码'); const d = { code, wh: clean(v.wh) || '主仓', cap: Math.max(0, +v.cap || 0), note: clean(v.note) }; if (l) Object.assign(l, d); else DB.locs.push({ id: newId('L'), ...d }); log('库位', (l ? '修改 ' : '新增 ') + code); say('已保存'); return true; }
function moveLoc(id, from, to, qty) {
  if (!guard('move.loc')) return; const m = mat(id), t = locOf(clean(to).toUpperCase()); qty = r2(+qty); if (!(qty > 0) || !t || t.code === from) return say(t ? '请填写不同的目标库位和数量' : '目标库位不存在，请先在库位里新增'); if (qty > (m.locs[from] || 0) + EPS) return say(`${from} 只有 ${fmt(m.locs[from] || 0, 1)}${m.unit}`);
  if (t.cap && locUse(t.code) + qty > t.cap + EPS) return say(`${t.code} 容量 ${t.cap}，已用 ${fmt(locUse(t.code), 0)}，放不下`); m.locs[from] = r2(m.locs[from] - qty); if (m.locs[from] <= 0) delete m.locs[from]; m.locs[t.code] = r2((m.locs[t.code] || 0) + qty);
  DB.moves.unshift({ id: newId('mv'), date: today(), type: '调拨', mat: m.id, qty: 0, text: `${from} → ${t.code} ${qty}${m.unit}`, ref: from + '→' + t.code, who: ME }); log('调拨', `${m.name} ${qty}${m.unit}：${from} → ${t.code}`); say('已调拨'); return true;
}

/* ============ 扫码出入库 ============ 码可以是物料编码、批次号、采购单、工单、发货单或任务号 */
function scanFind(code) {
  code = clean(code); if (!code) return null; const up = code.toUpperCase(), eq = (x) => String(x || '').toUpperCase() === up;
  const hit = (type, x) => x && { type, x };
  return hit('po', DB.pos.find((p) => eq(p.no))) || hit('wo', DB.wos.find((w) => eq(w.no))) || hit('ship', DB.ships.find((s) => eq(s.no))) || hit('task', DB.whTasks.find((t) => eq(t.no))) || hit('lot', DB.lots.find((l) => eq(l.no))) || hit('mat', DB.mats.find((m) => eq(m.id) || eq(m.code) || eq(m.name))) || hit('loc', DB.locs.find((l) => eq(l.code))) || hit('prod', DB.prods.find((p) => eq(p.code)));
}
/* 没有业务单据的零星出入库：必须写原因，按现价计入管理费用，留审计。大额走盘点审批 */
function scanMove(id, dir, qty, why, loc) {
  if (!guard('scan')) return; const m = mat(id); qty = r2(+qty); why = clean(why); if (!m || !(qty > 0) || !why) return say('请填写数量和原因'); const v = r2(qty * m.price); if (v > DB.cfg.scanLimit) return deny('scan', `零星出入库单次不超过 ${cny(DB.cfg.scanLimit)}，这次约 ${cny(v)}，请走盘点审批`);
  if (dir === 'in') { stockIn(m, qty, v, '零星入库', why, clean(loc).toUpperCase() || '收货区'); voucher('零星入库 ' + m.name, acct(m), '管理费用', v, '扫码'); } else { if (qty > free(m) + EPS) return say('可用只有 ' + fmt(free(m), 1) + m.unit); const a = stockOut(m, qty, '零星出库', why); voucher('零星出库 ' + m.name, '管理费用', acct(m), a, '扫码'); }
  log('扫码', `${m.name} ${dir === 'in' ? '入' : '出'}库 ${qty}${m.unit}：${why}`); say('已记账'); return true;
}
/* 库内任务：上架、补料、退料、补货。仓库完成时才真正动库存 */
function taskDo(id, v = {}) {
  if (!guard('scan')) return; const t = byId('whTasks', id); if (t.status !== '待办') return;
  if (t.type === '上架') { const m = mat(t.mat), q = Math.min(t.qty, m.locs[t.from] || 0); if (q > 0 && !moveLoc(t.mat, t.from, v.to, q)) return; } else if (['补料', '退料'].includes(t.type)) { if (!extraDo(t)) return; }
  t.status = '已完成'; t.who = ME; t.end = today(); log('库内任务', t.no + ' ' + t.type + ' 完成'); say(t.no + ' 已完成'); return true;
}
function taskCancel(id) { if (!guard('scan')) return; const t = byId('whTasks', id); if (t.status !== '待办') return; t.status = '已取消'; log('库内任务', t.no + ' 取消', false); say('已取消'); return true; }

/* ============ 盘点 ============ */
/* opening=true 是启用系统时录期初库存：只能录没有任何出入库的物料，差额进实收资本，不影响利润 */
function countNew(lines, opening) {
  if (!guard('count.new')) return; if (DB.counts.some((c) => c.status === '待审批')) return say('还有一张盘点单没审批'); const all = (lines || []).filter((l) => mat(l.mat) && l.real !== '' && Number.isFinite(+l.real) && +l.real >= 0).map((l) => ({ mat: l.mat, book: mat(l.mat).stock, real: r2(+l.real) })); if (!all.length) return say('请填写实盘数量'); if (opening) { const bad = all.find((l) => DB.moves.some((x) => x.mat === l.mat)); if (bad) return say(mat(bad.mat).name + ' 已有出入库记录，不能再录期初，请走普通盘点'); } const diff = all.filter((l) => Math.abs(l.real - l.book) > EPS);
  const c = { id: newId('ct'), no: no('CT'), date: today(), by: ME, lines: diff, all: all.length, opening: !!opening, status: diff.length ? '待审批' : '账实相符' }; DB.counts.unshift(c); log('盘点', `${c.no} 盘 ${all.length} 项，差异 ${diff.length} 项`, !diff.length); say(diff.length ? '盘出 ' + diff.length + ' 项差异，等老板或财务审批后才调账' : '账实相符'); return c;
}
function countOk(id) {
  if (!guard('count.ok')) return; const c = byId('counts', id); if (c.status !== '待审批') return; if (c.by === ME) return deny('count.ok', '不能审批自己录入的盘点');
  /* 盘点到审批之间可能有出入库，按差异数调整，不直接改成实盘数 */
  const bad = c.lines.find((l) => mat(l.mat).stock + l.real - l.book < -EPS); if (bad) return say(mat(bad.mat).name + ' 盘点后又有出库，差异已对不上，请驳回重盘');
  const other = c.opening ? '实收资本' : '管理费用';
  c.lines.forEach((l) => { const m = mat(l.mat), d = r2(l.real - l.book), v = r2(Math.abs(d) * m.price); if (d > 0) { stockIn(m, d, v, c.opening ? '期初' : '盘盈', c.no, Object.keys(m.locs)[0]); voucher((c.opening ? '期初库存 ' : '盘盈 ') + m.name, acct(m), other, v, c.no); } else { const a = stockOut(m, -d, '盘亏', c.no); voucher('盘亏 ' + m.name, '管理费用', acct(m), a, c.no); } });
  const hit = [...new Set(c.lines.flatMap((l) => unreserve(mat(l.mat))))]; waiting().forEach(mrp); c.status = '已调整'; c.ok = ME; log('盘点', c.no + ' 差异已审批并调账' + (hit.length ? '，' + hit.join('、') + ' 因盘亏退回备料' : '')); say('已按实盘调整库存并生成凭证' + (hit.length ? '；' + hit.join('、') + ' 物料不足，已退回备料并重新算料' : '')); return true;
}
function countNo(id) { if (!guard('count.ok')) return; const c = byId('counts', id); if (c.status !== '待审批') return; c.status = '已驳回'; c.ok = ME; log('盘点', c.no + ' 驳回，需要重盘', false); say('已驳回'); return true; }
/* 盘亏后实物少于占用：从交期最晚、还没领料的订单开始释放占用，撤回相应工单 */
function unreserve(m) {
  let over = r2(m.reserved + (m.hold || 0) - m.stock); const hit = [];
  DB.orders.filter((o) => o.bom.some((b) => b.mat === m.id && b.reserved > 0)).sort((a, z) => z.due.localeCompare(a.due)).forEach((o) => { if (over <= EPS) return; const b = o.bom.find((x) => x.mat === m.id && x.reserved > 0), t = Math.min(over, b.reserved); b.reserved = r2(b.reserved - t); m.reserved = r2(m.reserved - t); over = r2(over - t);
    wosOf(o).filter((w) => w.status === '待领料').forEach((w) => { if (b.reserved >= promised(o, m.id) - EPS) return; w.status = '已作废'; DB.outs.filter((x) => x.woId === w.id).forEach((x) => { x.status = '已作废'; }); log('算料', w.no + ' 因盘亏缺料撤回'); }); shipsOf(o).filter((s) => o.goods && s.status !== '已发货').forEach((s) => { s.status = '已取消'; }); syncStage(o); hit.push(o.no); }); return hit;
}

/* ============ 现货预留 ============ 只锁数量，和货号经营权是两回事：预留到期自动释放 */
const liveHold = (h) => days(h.date, today()) < DB.cfg.holdDays && h.qty > 0;
const heldBy = (m, not) => sum(DB.holds.filter((h) => h.mat === m.id && h.owner !== not && liveHold(h)), (h) => h.qty);
const sellable = (m, who) => Math.max(0, r2(free(m) - heldBy(m, who)));
function holdNew(id, qty) {
  if (!guard('hold')) return; const m = mat(id), h = DB.holds.find((x) => x.mat === id && x.owner === ME); qty = Math.round(+qty || 0); if (qty < 0 || qty > sellable(m, ME)) return deny('hold', '最多可预留 ' + fmt(sellable(m, ME), 0) + ' 件'); if (h) { h.qty = qty; h.date = today(); } else DB.holds.push({ id: newId('h'), mat: id, owner: ME, qty, date: today() }); log('预留', m.name + ' 预留 ' + qty + ' 件'); say(qty ? `已预留 ${qty} 件，${DB.cfg.holdDays} 天内未成交自动释放` : '已取消预留'); return true;
}
