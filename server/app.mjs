// HTTP 服务。只用 Node 自带模块；每个接口先验登录，再验权限。
import { createServer } from 'node:http';
import { createReadStream, readFileSync, existsSync, mkdirSync, writeFileSync, statSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { gzipSync, constants } from 'node:zlib';
import { join, resolve, extname, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bad } from './store.mjs';
import { auth, HOURS } from './auth.mjs';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), MB = 1048576, sha = (b) => createHash('sha256').update(b).digest('hex');
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.wasm': 'application/wasm', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8' };
const AI_PATH = { '/chat/completions': 'openai', '/v1/messages': 'claude', '/v1/tools/ocr': 'openai' }, AI_BASE = { aihubmix: 'https://aihubmix.com/v1', claude: 'https://api.anthropic.com', deepseek: 'https://api.deepseek.com' };

export function createApp({ db, store, cfg = {}, doFetch = fetch }) {
  const a = auth(db, store), files = resolve(cfg.dataDir || './data', 'files'), secure = !!cfg.secure, COOKIE = (secure ? '__Host-' : '') + 'erp'; mkdirSync(files, { recursive: true });
  const ai = cfg.ai && cfg.ai.key ? { provider: cfg.ai.provider || 'aihubmix', model: cfg.ai.model, base: String(cfg.ai.base || AI_BASE[cfg.ai.provider || 'aihubmix']).replace(/\/+$/, ''), key: cfg.ai.key } : null, used = new Map();
  /* 页面启动时注入「服务器模式」标记。内联脚本按哈希放行，其他内联脚本一律不执行 */
  const conf = '<script>window.ERP_SERVER = {};</script>', html = readFileSync(join(root, 'erp/index.html'), 'utf8').replace('<!--SERVER-CONFIG-->', conf), hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`).join(' '), page = gzipSync(html);
  const CSP = `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob: ${hashes}; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`;
  const send = (rq, rs, code, body, head = {}) => { let b = Buffer.from(JSON.stringify(body)); const h = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...head }; if (b.length > 1400 && /gzip/.test(rq.headers['accept-encoding'] || '')) { b = gzipSync(b, { level: constants.Z_BEST_SPEED }); h['content-encoding'] = 'gzip'; } rs.writeHead(code, { ...h, 'content-length': b.length }).end(b); };
  const body = (rq, max) => new Promise((ok, no) => { if (+rq.headers['content-length'] > max) return no(new Bad(`内容超过 ${Math.round(max / MB)}MB`, 413)); const L = []; let n = 0; rq.on('data', (c) => { n += c.length; if (n > max) { no(new Bad(`内容超过 ${Math.round(max / MB)}MB`, 413)); rq.destroy(); } else L.push(c); }); rq.on('end', () => ok(Buffer.concat(L))); rq.on('error', no); });
  const json = async (rq, max = 6 * MB) => { if (!/^application\/json/.test(rq.headers['content-type'] || '')) throw new Bad('请求格式不正确', 415); try { const v = JSON.parse((await body(rq, max)).toString('utf8')); if (v && typeof v === 'object') return v; } catch (e) { if (e instanceof Bad) throw e; } throw new Bad('请求格式不正确'); };
  const cookie = (rq) => ((rq.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(COOKIE + '=')) || '').slice(COOKIE.length + 1), setCookie = (v, age) => ({ 'set-cookie': `${COOKIE}=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? '; Secure' : ''}` });
  const ip = (rq) => (cfg.trustProxy && String(rq.headers['x-forwarded-for'] || '').split(',').pop().trim()) || rq.socket.remoteAddress || '';
  const boss = (s) => { if (s.role !== 'boss') throw new Bad('只有老板可以这样做', 403); };

  async function api(rq, rs, url) {
    const p = url.pathname.replace(/^\/(erp\/)?api\//, ''), post = rq.method === 'POST'; if (!post && rq.method !== 'GET') throw new Bad('不支持的请求', 405);
    if (p === 'health') { await db.query('SELECT 1'); return send(rq, rs, 200, { ok: true }); }
    /* 自定义请求头加同源检查：别的网站发不出带这个头的跨站请求 */
    if (post) { const o = rq.headers.origin; if (rq.headers['x-erp'] !== '1' || (o && new URL(o).host !== rq.headers.host)) throw new Bad('请求来源不正确', 403); }
    if (p === 'auth/login' && post) { const v = await json(rq, 4096), r = await a.login(v.acc, v.pwd, ip(rq), rq.headers['user-agent']); return send(rq, rs, 200, { must: r.must }, setCookie(r.token, HOURS * 3600)); }
    const token = cookie(rq), s = await a.session(token); if (!s) throw new Bad('请重新登录', 401);
    if (p === 'auth/logout' && post) { await a.logout(token); return send(rq, rs, 200, { ok: true }, setCookie('', 0)); }
    if (p === 'auth/me') return send(rq, rs, 200, { me: s.uid, must: s.must }); if (p === 'auth/password' && post) { const v = await json(rq, 4096); await a.change(s.uid, v.old, v.pwd, token); return send(rq, rs, 200, { say: '密码已修改' }); }
    if (s.must) throw new Bad('请先修改初始密码', 403);
    if (p === 'auth/reset' && post) { boss(s); const v = await json(rq, 4096), u = await store.user(String(v.id)); if (!u || u.off) throw new Bad('没有这个在用账号'); if (u.id === s.uid) throw new Bad('修改自己的密码请用「修改密码」'); const pwd = await a.setPwd(db, u.id, true); await store.note(s.uid, '账号', `重置 ${u.name} 的密码`); return send(rq, rs, 200, { pwd, say: '已重置' }); }
    if (p === 'state') return send(rq, rs, 200, { ...await store.state(s.uid, url.searchParams.get('rev')), ai: ai ? { provider: ai.provider, model: ai.model } : null });
    if (p === 'cmd' && post) {
      const v = await json(rq); if (v.name === 'docAdd' && v.args && v.args[0] && v.args[0].file) await ownFile(s, v.args[0].file); if (v.name === 'inboxAdd' && v.args && v.args[0] && v.args[0].file) await ownFile(s, v.args[0].file);
      const r = await store.command(s.uid, v.name, v.args, v.key, async (q, res) => { if (v.name === 'userNew' && res && res.id) return { pwd: await a.setPwd(q, res.id, true) }; if (v.name === 'userOff' && res) await q.query('DELETE FROM sessions WHERE user_id = $1', [String(v.args[0])]); return null; }); return send(rq, rs, 200, r);
    }
    if (p === 'prefs') { if (!post) return send(rq, rs, 200, { data: Object.fromEntries((await db.query('SELECT key, value FROM prefs WHERE user_id = $1', [s.uid])).map((r) => [r.key, r.value])) }); const v = await json(rq, 20 * MB); if (!/^cbp2\.[\w.-]{1,60}$/.test(v.key || '') || /ai|key/i.test(v.key.slice(5))) throw new Bad('不能保存这一项'); await db.query('INSERT INTO prefs (user_id, key, value) VALUES ($1, $2, $3::json) ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value, at = now()', [s.uid, v.key, JSON.stringify(v.value ?? null)]); return send(rq, rs, 200, { ok: true }); }
    if (p === 'file' && post) { const b = await body(rq, 20 * MB); if (!b.length) throw new Bad('文件是空的'); const [{ n }] = await db.query("SELECT count(*)::int AS n FROM files WHERE by_user = $1 AND at > now() - interval '1 day'", [s.uid]); if (n >= 500) throw new Bad('今天上传的文件太多了', 429); let name = '文件'; try { name = decodeURIComponent(rq.headers['x-name'] || '文件').slice(0, 200); } catch (e) { /* 用默认名 */ } const id = 'f' + randomUUID().replace(/-/g, ''); writeFileSync(join(files, id), b, { mode: 0o600 }); await db.query('INSERT INTO files (id, name, mime, size, sha256, by_user) VALUES ($1, $2, $3, $4, $5, $6)', [id, name, String(rq.headers['x-type'] || '').slice(0, 100), b.length, sha(b), s.uid]); return send(rq, rs, 200, { id }); }
    if (/^file\/f[0-9a-f]{32}$/.test(p)) { const id = p.slice(5), [f] = await db.query('SELECT * FROM files WHERE id = $1', [id]); if (!f || !existsSync(join(files, id)) || !await store.fileOk(s.uid, id, f.by_user)) throw new Bad('没有这个文件，或没有权限', 404); rs.writeHead(200, { 'content-type': /^(image\/(png|jpeg|webp|gif)|application\/pdf)$/.test(f.mime) ? f.mime : 'application/octet-stream', 'content-length': f.size, 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`, 'cache-control': 'private, no-store', 'content-security-policy': "default-src 'none'; sandbox" }); return createReadStream(join(files, id)).pipe(rs); }
    if (p === 'backup') { boss(s); const b = await store.read((D) => { D.me = s.uid; return JSON.parse(JSON.stringify(D.eval('backupData')())); }); await store.note(s.uid, '备份', '下载了全部业务数据'); return send(rq, rs, 200, b); }
    if (p === 'ai' && post) {
      if (!ai) throw new Bad('管理员还没有配置模型接口', 503); const path = url.searchParams.get('path'), kind = AI_PATH[path]; if (!Object.hasOwn(AI_PATH, path) || (kind === 'claude') !== (ai.provider === 'claude')) throw new Bad('不允许的接口'); if (['ext', 'prod', 'qc', 'express'].includes(s.role)) throw new Bad('当前岗位不能使用识别接口', 403);
      const hour = Math.floor(Date.now() / 36e5), k = s.uid + hour, n = (used.get(k) || 0) + 1; if (used.size > 2000) used.clear(); used.set(k, n); if (n > (cfg.aiHourly || 120)) throw new Bad('本小时识别次数已用完，请稍后再试', 429);
      const type = rq.headers['content-type'] || '', raw = await body(rq, 30 * MB); let out = raw; if (/^application\/json/.test(type)) { let v; try { v = JSON.parse(raw); } catch (e) { throw new Bad('请求格式不正确'); } v.model = ai.model; v.max_tokens = Math.min(+v.max_tokens || 4096, 16000); delete v.stream; delete v.tools; out = JSON.stringify(v); } else if (!/^multipart\/form-data; boundary=/.test(type)) throw new Bad('请求格式不正确', 415);
      let r; try { r = await doFetch(ai.base + path, { method: 'POST', headers: { 'content-type': type, ...(kind === 'claude' ? { 'x-api-key': ai.key, 'anthropic-version': '2023-06-01', ...(/^[\w-]{1,80}$/.test(rq.headers['x-beta'] || '') ? { 'anthropic-beta': rq.headers['x-beta'] } : {}) } : { authorization: 'Bearer ' + ai.key }) }, body: out, redirect: 'error', signal: AbortSignal.timeout(180000) }); } catch (e) { throw new Bad('连不上模型服务，请稍后再试', 502); }
      const t = (await r.text()).split(ai.key).join('***'); let j; try { j = JSON.parse(t); } catch (e) { throw new Bad('模型服务返回内容无法解析', 502); } return send(rq, rs, r.ok ? 200 : r.status === 401 || r.status === 403 ? 502 : r.status, j);
    }
    throw new Bad('没有这个接口', 404);
  }
  const ownFile = async (s, id) => { const [f] = await db.query('SELECT by_user FROM files WHERE id = $1', [String(id)]); if (!f || !await store.fileOk(s.uid, String(id), f.by_user)) throw new Bad('附件不存在或没有权限', 403); };
  /* 静态文件只开放这几个目录，源码、配置、备份都访问不到 */
  const OPEN = { '/ocr/': 'ocr', '/pricing/css/': 'css', '/pricing/js/': 'js', '/pricing/ocr/': 'ocr' };
  function statics(rq, rs, path) {
    if (path === '/') return rs.writeHead(302, { location: '/erp/' }).end(); if (path === '/erp') return rs.writeHead(302, { location: '/erp/' }).end(); if (path === '/pricing') return rs.writeHead(302, { location: '/pricing/' }).end();
    if (path === '/erp/' || path === '/erp/index.html') { const z = /gzip/.test(rq.headers['accept-encoding'] || ''); return rs.writeHead(200, { 'content-type': TYPE['.html'], 'cache-control': 'no-cache', 'content-security-policy': CSP, ...(z ? { 'content-encoding': 'gzip' } : {}) }).end(z ? page : html); }
    let f = null; if (path === '/pricing/') f = join(root, 'index.html'); else for (const [pre, d] of Object.entries(OPEN)) if (path.startsWith(pre)) { const base = join(root, d) + sep, x = resolve(base, '.' + sep + path.slice(pre.length)); if (x.startsWith(base)) f = x; }
    if (!f || !existsSync(f) || !statSync(f).isFile()) return rs.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('没有这个页面'); rs.writeHead(200, { 'content-type': TYPE[extname(f)] || 'application/octet-stream', 'cache-control': 'public, max-age=3600', 'content-length': statSync(f).size }); createReadStream(f).pipe(rs);
  }
  const server = createServer(async (rq, rs) => {
    rs.setHeader('x-content-type-options', 'nosniff'); rs.setHeader('referrer-policy', 'same-origin'); rs.setHeader('x-frame-options', 'DENY'); rs.setHeader('permissions-policy', 'camera=(self), geolocation=(), microphone=()'); if (secure) rs.setHeader('strict-transport-security', 'max-age=31536000');
    try { const url = new URL(rq.url, 'http://x'), path = decodeURIComponent(url.pathname); if (path.includes('\u0000')) throw new Bad('地址不正确'); if (/^\/(erp\/)?api\//.test(path)) await api(rq, rs, url); else if (rq.method === 'GET' || rq.method === 'HEAD') statics(rq, rs, path); else throw new Bad('不支持的请求', 405); }
    catch (e) { const known = e instanceof Bad; if (!known && !(e instanceof URIError)) console.error(rq.method, rq.url.split('?')[0], e.stack || e); if (!rs.headersSent) send(rq, rs, known ? e.status : e instanceof URIError ? 400 : 500, { error: known ? e.message : '服务器出错，数据没有改动' }); else rs.destroy(); }
  }); server.requestTimeout = 200000; server.headersTimeout = 20000; return { server, auth: a, files };
}
