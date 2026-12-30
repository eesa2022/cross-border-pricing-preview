// 测试用服务器：内嵌 PGlite（PostgreSQL 编译版），端口随机，数据全在内存和临时目录
import { PGlite } from '@electric-sql/pglite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { liteDb, migrate } from '../../server/db.mjs';
import { openStore } from '../../server/store.mjs';
import { createApp } from '../../server/app.mjs';
export async function boot({ seed = true, cfg = {}, doFetch } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'erp-')), lite = new PGlite(), db = liteDb(lite); await migrate(db, () => {}); const store = await openStore(db), app = createApp({ db, store, cfg: { dataDir: dir, ...cfg }, doFetch }), pwd = {};
  if (seed) await store.write('test', '测试数据', async (q) => { store.D.seed(); for (const u of store.D.db.users) pwd[u.id] = await app.auth.setPwd(q, u.id, false); return true; });
  await new Promise((ok) => app.server.listen(0, '127.0.0.1', ok)); const url = `http://127.0.0.1:${app.server.address().port}`; let n = 0;
  const client = () => { let jar = ''; const go = async (path, body, head = {}) => { const r = await fetch(url + '/api/' + path, { method: body === undefined ? 'GET' : 'POST', headers: { ...(body === undefined ? {} : { 'content-type': 'application/json', 'x-erp': '1' }), cookie: jar, ...head }, body: body === undefined ? undefined : Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body) }), c = r.headers.get('set-cookie'); if (c) jar = c.split(';')[0]; const t = await r.text(); let j; try { j = JSON.parse(t); } catch (e) { j = t; } return { s: r.status, j, h: r.headers }; };
    return Object.assign(go, { cookie: () => jar, login: (acc, p) => go('auth/login', { acc, pwd: p }), cmd: (name, args = [], key = 'test-key-' + n++) => go('cmd', { name, args, key }), db: async () => (await go('state')).j.db }); };
  return { dir, db, store, app, pwd, url, client, as: async (u) => { const c = client(); await c.login((await store.user(u)).acc || u, pwd[u]); return c; }, stop: async () => { app.server.closeAllConnections(); await new Promise((ok) => app.server.close(ok)); await db.close(); rmSync(dir, { recursive: true, force: true }); } };
}
