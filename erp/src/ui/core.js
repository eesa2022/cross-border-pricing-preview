'use strict';
/* 界面基础：渲染、弹窗、按钮、业务动作的调用方式。
 * 界面不直接改数据，一律 await cmd('动作名', …)：演示版在本机执行，服务器版发给后端执行后再取回最新数据。 */
const $q = (s, r = document) => r.querySelector(s), $qa = (s, r = document) => [...r.querySelectorAll(s)];
const SERVER = window.ERP_SERVER || null, IN_ARTIFACT = !!window.claude;
let VIEW = 'home', OPEN = null, MODAL = null, QF = null, FAB = false, BUSY = false;
const TAB = { fin: 'ar', pur: 'po', prd: 'wo', inv: 'stock', itm: 'prod', rep: 'order', diag: '', org: 'base', ppl: 'staff', doc: 'file', cus: 'list', sku: 'mine', ord: 'live', ai: 'scan' };
const PICK = { docs: new Set(), customers: new Set(), quotes: new Set() };          // 列表勾选

function toast(t) { const el = $q('#erpToast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), Math.min(9000, 2600 + t.length * 60)); }
say = toast;

/* ============ 执行业务动作 ============ 同一时刻只跑一个，防止连点重复提交 */
async function cmd(name, ...args) {
  if (BUSY) return; BUSY = true;
  try { if (SERVER) return await Remote.cmd(name, args); const r = exec(name, args); persist(); return r; } catch (e) { toast(e.message || String(e)); } finally { BUSY = false; }
}
const run = (name) => async (id) => { await cmd(name, id); render(); };

/* ============ 组件 ============ */
const attr = (o) => Object.entries(o).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
const chip = (t, c = '') => `<span class="chip ${c}">${esc(t)}</span>`;
/* 表头以 r: 开头的列右对齐；手机上每行变成一张卡片，列名显示在左边 */
function tbl(h, rows, empty = '暂无数据', cls = '') {
  const names = h.map((x) => x.replace(/^r:/, '')), body = rows.map((r) => { let i = 0; return r.replace(/<td(?=[ >])/g, () => `<td data-h="${esc(names[i++] || '')}"`); }).join('');
  return `<div class="tw"><table class="${h.length > 2 ? 'stack' : ''} ${cls}"><thead><tr>${h.map((x, i) => `<th${/^r:/.test(x) ? ' class="r"' : ''}>${names[i]}</th>`).join('')}</tr></thead><tbody>${body || `<tr><td colspan="${h.length}" class="muted">${empty}</td></tr>`}</tbody></table></div>`;
}
const kpi = (n, v, e = '') => `<div class="kpi"><span>${n}</span><b>${v}</b><em>${e}</em></div>`;
const head = (t, l, r = '') => `<div class="row sp"><div><h1>${t}</h1><p class="lead">${l}</p></div>${r}</div>`;
const b = (t, a, id = '', c = '') => `<button type="button" class="b ${c}" data-a="${a}" data-id="${esc(id)}">${t}</button>`;
const tabs = (k, list) => { if (!list.some((t) => t[0] === TAB[k])) TAB[k] = list[0][0]; return `<div class="tabs" role="tablist">${list.map(([v, n]) => `<button type="button" role="tab" aria-selected="${TAB[k] === v}" class="${TAB[k] === v ? 'on' : ''}" data-a="tab" data-id="${k}:${v}">${n}</button>`).join('')}</div>`; };
const money = (v, k = 'sale') => (sees(k) ? cny(v) : '<span class="muted">不可见</span>');
const nm = (id) => esc(nameOf(id));
const bar = (n, v, max, t, c = '') => `<div class="row" style="margin:7px 0;flex-wrap:nowrap"><span style="width:92px;flex:none" class="small">${n}</span><div class="bar" style="flex:1"><i style="width:${max ? Math.max(0, Math.min(100, v / max * 100)) : 0}%;${c ? 'background:' + c : ''}"></i></div><b class="mono" style="min-width:34px;text-align:right">${t ?? v}</b></div>`;
const sel = (id, list, v, extra = '') => `<select id="${id}" class="inl" ${extra}>${list.map((o) => { const [k, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(k)}" ${String(k) === String(v) ? 'selected' : ''}>${esc(t)}</option>`; }).join('')}</select>`;
/* 有权限显示按钮；没有就写明该谁办。演示版可以点一下切到那个岗位，服务器版只提示 */
function btn(p, label, a, id, cls = 'pri', not = '') {
  const first = String(id).split('|')[0], o = p === 'check' ? null : first && ordOf(first), w = o && whoOf(o, role()); if (can(p) && ME !== not && (!w || w === ME)) return b(label, a, id, cls);
  const L = DB.users.filter((x) => !x.off && x.id !== not && PERM[p].includes(x.role)), u = L.find((x) => o && whoOf(o, x.role) === x.id) || L.find((x) => x.role !== 'boss') || L[0] || DB.users.find((x) => x.role === 'boss');
  if (!u) return ''; return SERVER ? `<span class="need">${label}：等${ROLE[u.role]} ${esc(u.name)}处理</span>` : `<button type="button" class="b lock ${cls.replace('pri', '')}" data-a="switchTo" data-id="${u.id}">${label} · 需「${ROLE[u.role]} ${esc(u.name)}」，点此切换</button>`;
}
/* 列表过滤框：输入关键词即时筛行 */
const filterBox = (id, ph = '筛选本页') => `<input class="inl" data-filter="${id}" placeholder="${ph}" aria-label="${ph}" style="width:180px">`;

/* ============ 弹窗 ============ fields: {k, label, type, options, v, area, wide, checks} */
const field = (f) => `<label class="${f.wide || f.area || f.checks ? 'full' : ''}">${f.label}${f.checks ? `<span class="checks" id="m_${f.k}">${f.checks.map(([v, t]) => `<label><input type="checkbox" value="${esc(v)}" ${(f.v || []).includes(v) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</span>` : f.options ? `<select id="m_${f.k}">${f.options.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${String(v) === String(f.v ?? '') ? 'selected' : ''}>${esc(t)}</option>`; }).join('')}</select>` : f.area ? `<textarea id="m_${f.k}" rows="${f.area}" placeholder="${esc(f.ph || '')}">${esc(f.v || '')}</textarea>` : `<input id="m_${f.k}" type="${f.type || 'number'}" step="any" value="${f.type === 'file' ? '' : esc(f.v ?? '')}" placeholder="${esc(f.ph || '')}" ${f.accept ? `accept="${f.accept}"` : ''} ${f.multiple ? 'multiple' : ''}>`}</label>`;
/* ok 返回 false 或 undefined 表示没通过，弹窗保留已填内容 */
function ask(title, fields, ok, body = '', okText = '确认') { MODAL = { ok, title, fields, body, html: `<h3>${title}</h3>${body}<div class="form">${fields.map(field).join('')}</div><div class="row end" style="margin-top:14px">${b('取消', 'closeModal')}${b(okText, 'okModal', '', 'pri')}</div>` }; layer(); const el = $q('.modal :is(input,select,textarea)'); if (el && innerWidth > 860) el.focus(); }
const confirmBox = (title, html, ok, okText = '确认') => ask(title, [], ok, html, okText);
function show(title, html, wide, extra = '') { MODAL = { wide, title, doc: html, html: `<div class="row sp"><h3>${title}</h3><div class="row">${extra}${IN_ARTIFACT ? '' : b('打印', 'print', '', 'sm')}${b('复制文字', 'copyModal', '', 'sm')}${b('关闭', 'closeModal', '', 'sm')}</div></div><div id="docBody">${html}</div>` }; layer(); }
const formVals = (m) => Object.fromEntries(m.fields.map((f) => { const el = $q('#m_' + f.k); return [f.k, !el ? '' : f.checks ? $qa('input:checked', el).map((x) => x.value) : f.type === 'file' ? [...el.files] : el.value]; }));
async function copy(t) { try { await navigator.clipboard.writeText(t); toast('已复制'); } catch (e) { const a = document.createElement('textarea'); a.value = t; document.body.append(a); a.select(); const ok = document.execCommand('copy'); a.remove(); toast(ok ? '已复制' : '浏览器不允许复制，请手动选择文字'); } }
function printDoc(title, html) { $q('#print').innerHTML = `<div class="erpdoc"><h2>${title}</h2>${html}</div>`; document.body.classList.add('printing'); const done = () => { document.body.classList.remove('printing'); $q('#print').innerHTML = ''; removeEventListener('afterprint', done); }; addEventListener('afterprint', done); window.print(); }
function saveFile(name, data, type = 'text/plain') { const a = document.createElement('a'), url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); }

/* ============ 菜单 ============ */
const MENUS = [['工作台', [['home', '今日待办'], ['ai', 'AI 中心'], ['diag', '经营诊断']]], ['销售', [['customers', '客户跟进'], ['pricing', '专业核价'], ['quotes', '报价'], ['designs', '核价方案库'], ['orders', '订单合同'], ['listings', '货号上架']]], ['生产供应', [['sched', '工厂排单'], ['production', '生产质检'], ['outs', '委外加工'], ['purchase', '采购供应商'], ['inventory', '仓储现货'], ['shipping', '发货快递']]], ['财务', [['finance', '财务中心'], ['pay', '工资提成'], ['report', '利润复盘']]], ['基础', [['items', '产品物料'], ['docs', '资料合同库'], ['org', '主体店铺'], ['people', '人事合规'], ['system', '系统维护'], ['audit', '审计日志'], ['guide', '使用指南']]]];
ACCESS.ops.push('system');

/* ============ 渲染 ============ */
function side() { const tk = tasks().length; $q('#sideHost').innerHTML = `<div class="brandE">工贸一体 ERP<small>${SERVER ? '正式系统' : '演示模式 · 模拟数据只存本机'}</small></div>` + MENUS.map(([g, items]) => { const its = items.filter(([k]) => allowed(k) && PAGES[k] || (k === 'pricing' && allowed(k))); return its.length ? `<div class="sideG">${g}</div>` + its.map(([k, n]) => `<button type="button" class="nav ${VIEW === k ? 'on' : ''}" data-a="go" data-id="${k}">${n}${k === 'home' && tk ? `<i>${tk}</i>` : ''}</button>`).join('') : ''; }).join(''); }
function topBar() {
  if (!$q('#e_q')) $q('#topHost').innerHTML = `${b('☰', 'menu', '', 'menuBtn')}<div class="search"><input id="e_q" placeholder="搜索客户、单号、物料、运单号…（按 / 快速搜索）" aria-label="全站搜索" autocomplete="off"><div id="e_hits"></div></div><div class="who" id="e_who"></div>`;
  $q('#e_who').innerHTML = (SERVER ? `<span class="small">${ROLE[role()]} · ${esc(me().name)}</span>${b('改密码', 'askPwd', '', 'sm hideS')}${b('退出', 'logout', '', 'sm')}` : `<span class="muted small hideS">当前岗位</span><select id="e_role" aria-label="当前岗位">${DB.users.filter((u) => !u.off).map((u) => `<option value="${u.id}" ${u.id === ME ? 'selected' : ''}>${ROLE[u.role]} · ${esc(u.name)}</option>`).join('')}</select>`) + b(document.documentElement.classList.contains('dark') ? '浅色' : '深色', 'dark', '', 'sm hideS');
}
function layer() { const y = $q('.drawer') ? $q('.drawer').scrollTop : 0, o = OPEN && order(OPEN); $q('#layerHost').innerHTML = (o ? `<div class="mask" data-a="closeDrawer"></div><div class="drawer" role="dialog" aria-label="订单详情">${orderDetail(o)}</div>` : '') + (MODAL ? `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(MODAL.title.replace(/<[^>]+>/g, ''))}"><div class="${MODAL.wide ? 'wide' : ''}">${MODAL.html}</div></div>` : ''); if ($q('.drawer')) $q('.drawer').scrollTop = y; }
function fab() { const T = tasks(), Q = [['quotes', '新建报价', 'quote'], ['orders', '极简建单', 'quote', 'askQuick'], ['customers', '登记跟进', 'cust'], ['inventory', '扫码出入库', 'scan', 'askScan'], ['ai', '拍照识别'], ['home', '提交报销', '', 'askClaim']].filter(([v, , p]) => allowed(v) && (!p || can(p))); $q('#fabHost').innerHTML = role() === 'ext' ? '' : `<button type="button" class="fab" data-a="fab" aria-label="快捷操作和待办" aria-expanded="${FAB}">${FAB ? '×' : '＋'}${T.length && !FAB ? `<i>${T.length}</i>` : ''}</button>${FAB ? `<div class="fabMenu"><div class="row">${Q.map(([v, n, , a]) => b(n, a || 'go', a ? '' : v, 'sm')).join('')}</div><h4>待我处理 ${T.length} 件</h4>${T.slice(0, 8).map((t) => `<button type="button" class="b" style="white-space:normal;text-align:left;margin:3px 0;width:100%" data-a="${t.oid ? 'openOrder' : 'goTask'}" data-id="${esc(t.oid || t.view + '|' + (t.tab || ''))}">${chip(t.tag, t.late ? 'bad' : 'pri')} ${esc(t.text)}</button>`).join('') || '<p class="muted small">没有待办</p>'}</div>` : ''}`; }
function render() {
  if (!allowed(VIEW)) VIEW = ACCESS[role()][0] === '*' ? 'home' : ACCESS[role()][0]; const p = VIEW === 'pricing';
  side(); topBar(); fab(); $q('#pageHost').hidden = p; $q('#pricingHost').hidden = $q('#pricingBar').hidden = !p; document.body.classList.toggle('inPricing', p);
  if (p) PricingHost.show(); else { const f = $q('#pageHost [data-filter]'), fv = f && f.dataset.filter === $q('#pageHost').dataset.v && f.value; $q('#pageHost').innerHTML = PAGES[VIEW](); $q('#pageHost').dataset.v = VIEW; if (fv && $q('#pageHost [data-filter]')) { $q('#pageHost [data-filter]').value = fv; applyFilter($q('#pageHost [data-filter]')); } }
  layer();
}
function applyFilter(el) { const k = el.value.trim().toLowerCase(), box = el.closest('.card') || $q('#pageHost'); $qa('tbody tr', box).forEach((r) => { r.hidden = k && !r.textContent.toLowerCase().includes(k); }); }
