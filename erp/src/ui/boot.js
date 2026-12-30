'use strict';
/* 启动：演示模式从本机读数据；服务器模式先登录，再取这个账号能看到的数据 */
const KEY = 'erp.demo.v4';
/* ============ 附件 ============ 演示模式存浏览器 IndexedDB，服务器模式存服务器 */
const Files = {
  db() { return this.p = this.p || new Promise((ok, no) => { const r = indexedDB.open('erp-demo-files', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); },
  async tx(mode, f) { const d = await this.db(); return new Promise((ok, no) => { const t = d.transaction('f', mode), q = f(t.objectStore('f')); t.oncomplete = () => ok(q && q.result); t.onerror = () => no(t.error); }); },
  async put(file) { if (SERVER) return Remote.upload(file); const id = newId('f'); await this.tx('readwrite', (s) => s.put(file, id)); return id; },
  async blob(id) { if (SERVER) { const r = await fetch('api/file/' + encodeURIComponent(id)); return r.ok ? r.blob() : null; } return this.tx('readonly', (s) => s.get(id)); },
  async url(id) { const x = await this.blob(id); return x ? URL.createObjectURL(x) : ''; },
  async dump() { const out = {}; for (const d of DB.docs.filter((x) => x.file)) { const x = await this.blob(d.file); if (x) out[d.file] = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(x); }); } return out; },
  async restore(files) { for (const [id, u] of Object.entries(files || {})) if (/^data:/.test(u)) { const x = await (await fetch(u)).blob(); await this.tx('readwrite', (s) => s.put(x, id)); } },
};
/* ============ 本机保存（仅演示模式） ============ */
let WARNED = false;
function persist() { if (SERVER) return; try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch (e) { if (!WARNED) toast('浏览器存储已满，这次操作没有保存到本机'); WARNED = true; } }

/* ============ 服务器通信 ============ */
const Remote = {
  async api(path, body) { let r; try { r = await fetch('api/' + path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', 'x-erp': '1' }, body: JSON.stringify(body) }); } catch (e) { throw new Error('连不上服务器，请检查网络后重试'); } const j = await r.json().catch(() => ({})); if (r.status === 401) { this.login(); throw new Error(j.error || '请重新登录'); } if (!r.ok) throw new Error(j.error || '服务器返回 ' + r.status); return j; },
  /* 同一次点击重试时用同一个编号，服务器只执行一次 */
  async cmd(name, args) { const body = { name, args, key: crypto.randomUUID ? crypto.randomUUID() : newId('k') + newId('') }; let r; for (let i = 0; ; i++) { try { r = await this.api('cmd', body); break; } catch (e) { if (i >= 2 || !/连不上/.test(e.message)) throw e; await new Promise((ok) => setTimeout(ok, 600 * (i + 1))); } } if (r.say.length) toast(r.say.join('；')); await this.load(); return r.result; },
  async load() { const s = await this.api('state' + (this.rev ? '?rev=' + this.rev : '')); if (s.same) return; this.rev = s.rev; DB = migrateView(s.db); ME = s.me; SERVER.ai = s.ai; if (OPEN && !order(OPEN)) OPEN = null; },
  async auth(act, v) { try { const r = await this.api('auth/' + act, v); toast(r.say || '已完成'); if (act === 'password') SERVER.must = false; return r; } catch (e) { toast(e.message); } },
  async logout() { try { await this.api('auth/logout', {}); } catch (e) { /* 已退出 */ } location.reload(); },
  async upload(file) { const r = await fetch('api/file', { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-erp': '1', 'x-name': encodeURIComponent(file.name), 'x-type': file.type || '' }, body: file }), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '上传失败'); return j.id; },
  async backup() { try { return await this.api('backup'); } catch (e) { toast(e.message); } },
  login(msg) { $q('#shell').hidden = true; $q('#layerHost').innerHTML = $q('#fabHost').innerHTML = ''; const h = $q('#loginHost'); h.hidden = false; h.innerHTML = `<div class="login"><form id="loginForm"><h1>工贸一体 ERP</h1><label class="small">账号<input id="l_u" autocomplete="username" required></label><label class="small">密码<input id="l_p" type="password" autocomplete="current-password" required></label><p class="badT small" id="l_e" role="alert">${esc(msg || '')}</p><button class="b pri">登录</button></form></div>`; $q('#loginForm').onsubmit = async (e) => { e.preventDefault(); try { const r = await this.api('auth/login', { acc: $q('#l_u').value, pwd: $q('#l_p').value }); if (r.must) return this.first(); await this.start(); } catch (x) { if ($q('#l_e')) $q('#l_e').textContent = x.message; } }; },
  /* 首次登录必须改密码 */
  first() { const h = $q('#loginHost'); h.hidden = false; $q('#shell').hidden = true; h.innerHTML = '<div class="login"><form id="firstForm"><h1>设置新密码</h1><label class="small">初始密码<input id="p_o" type="password" autocomplete="current-password" required></label><label class="small">新密码（至少 10 位）<input id="p_n" type="password" autocomplete="new-password" minlength="10" required></label><p class="badT small" id="l_e" role="alert"></p><button class="b pri">保存并进入</button></form></div>'; $q('#firstForm').onsubmit = async (e) => { e.preventDefault(); try { await this.api('auth/password', { old: $q('#p_o').value, pwd: $q('#p_n').value }); await this.start(); } catch (x) { $q('#l_e').textContent = x.message; } }; },
  async start() { this.rev = ''; await this.load(); const p = await this.api('prefs'); ErpStore.remote = p.data; const wait = {}; ErpStore.push = (k, v) => { ErpStore.remote[k] = structuredClone(v); if (/^cbp2\.(ai|fx)/.test(k)) return false; clearTimeout(wait[k]); wait[k] = setTimeout(() => this.api('prefs', { key: k, value: v }).catch((e) => toast('核价草稿没有保存到服务器：' + e.message)), 800); return true; }; $q('#loginHost').hidden = true; $q('#loginHost').innerHTML = ''; $q('#shell').hidden = false; render(); clearInterval(this.t); this.t = setInterval(async () => { if (document.hidden || MODAL || BUSY || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || VIEW === 'pricing') return; try { await this.load(); render(); } catch (e) { /* 下次再试 */ } }, 60000); },
};
/* 服务器只发这个账号能看的数据，缺的集合补成空数组 */
const migrateView = (d) => { const v = d.view, x = migrate(d); x.view = v; return x; };

if (localStorage.getItem('erp.dark')) document.documentElement.classList.add('dark');
if (SERVER) {
  document.body.classList.add('inServer');
Vision.transport = (cfg, url, o) => { const base = String(cfg.base || Vision.PROVIDERS[cfg.provider].base).replace(/\/+$/, ''), beta = (o.headers || {})['anthropic-beta']; return fetch('api/ai?path=' + encodeURIComponent(url.slice(base.length)), { method: 'POST', headers: { ...(typeof o.body === 'string' ? { 'content-type': 'application/json' } : {}), ...(beta ? { 'x-beta': beta } : {}), 'x-erp': '1' }, body: o.body }); };
  Remote.api('auth/me').then((r) => (r.must ? Remote.first() : Remote.start())).catch(() => { if ($q('#loginHost').hidden) Remote.login(); });
} else {
  let d = null; try { d = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* 坏数据重新生成 */ }
  if (d && d.ver === DATA_VERSION && Array.isArray(d.users)) DB = migrate(d); else { SEEDING = true; DB = seed(); SEEDING = false; persist(); }
  const m = localStorage.getItem('erp.demo.me'); ME = m && user(m) && !user(m).off ? m : 'boss'; purge(); render();
}
