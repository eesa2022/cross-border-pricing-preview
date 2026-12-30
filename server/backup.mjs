// 备份和恢复。用法：
//   node server/backup.mjs                 立即备份到 BACKUP_DIR（默认 ./backups），保留最近 BACKUP_KEEP 份
//   node server/backup.mjs check 文件      只检查备份能不能用，不改数据
//   node server/backup.mjs restore 文件 --yes   恢复。会先自动备份当前数据，再在一个事务里整体替换
import { mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, existsSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pgDb, migrate } from './db.mjs';
import { openStore, Bad } from './store.mjs';
const sha = (b) => createHash('sha256').update(b).digest('hex'), TABLES = { credentials: 'user_id, hash, must_change', prefs: 'user_id, key, value', files: 'id, name, mime, size, sha256, by_user, at' };

/** 文件名用本地时间，和「今天备份过没有」的判断保持一致 */
export const stamp = () => new Date().toLocaleString('sv-SE').replace(/[-:]/g, '').replace(' ', '-');
export async function dump(store, db, fileDir) {
  const data = await store.read((D) => JSON.parse(JSON.stringify(D.db))), body = { app: 'erp', full: 1, ver: data.ver, at: new Date().toISOString(), data, tables: {}, blobs: {} }; delete data.view;
  data.audit = (await db.query('SELECT data FROM audit ORDER BY seq DESC')).map((r) => r.data); for (const [t, c] of Object.entries(TABLES)) body.tables[t] = await db.query(`SELECT ${c} FROM ${t}`);
  for (const f of body.tables.files) { const p = join(fileDir, f.id); if (existsSync(p)) body.blobs[f.id] = readFileSync(p).toString('base64'); } return body;
}
export async function backup(store, db, { fileDir, dir, keep = 30, tag = '' }) {
  mkdirSync(dir, { recursive: true }); const body = await dump(store, db, fileDir), raw = Buffer.from(JSON.stringify(body)), z = gzipSync(Buffer.from(JSON.stringify({ sha: sha(raw), body: raw.toString('utf8') }))), name = `erp-${stamp()}-${String(process.hrtime.bigint() % 1000n).padStart(3, '0')}${tag}.json.gz`, p = join(dir, name);
  writeFileSync(p + '.tmp', z, { mode: 0o600 }); readBackup(p + '.tmp'); renameSync(p + '.tmp', p); // 写完先读回来核对，再改成正式文件名
  const old = readdirSync(dir).filter((f) => /^erp-[\d-]+\.json\.gz$/.test(f)).sort().reverse().slice(keep); old.forEach((f) => unlinkSync(join(dir, f))); return p;
}
export function readBackup(file) { let w; try { w = JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')); } catch (e) { throw new Bad('备份文件损坏，打不开'); } if (sha(Buffer.from(w.body)) !== w.sha) throw new Bad('备份内容和校验值不符，文件可能被改过'); return JSON.parse(w.body); }
/** 不写库，只验证：结构完整、账实一致、附件没坏 */
export function verify(D, b) {
  const e = D.eval('backupCheck')(b); if (e) throw new Bad(e); const keep = [D.db, D.me]; try { D.db = D.migrate(JSON.parse(JSON.stringify(b.data))); D.me = D.db.users.find((u) => u.role === 'boss' && !u.off).id; const bad = D.eval('checks')().filter((c) => !c[4]).map((c) => c[0]); if (bad.length) throw new Bad('备份数据账实不符：' + bad.join('、')); } finally { [D.db, D.me] = keep; }
  for (const f of (b.tables || {}).files || []) { const x = (b.blobs || {})[f.id]; if (!/^[\w-]+$/.test(f.id)) throw new Bad('附件编号不正确'); if (x && sha(Buffer.from(x, 'base64')) !== f.sha256) throw new Bad('附件损坏：' + f.name); } return { at: b.at, orders: b.data.orders.length, users: b.data.users.length, files: Object.keys(b.blobs || {}).length };
}
export async function restore(store, db, b, { fileDir, dir }) {
  if (!b.full) throw new Bad('这是网页下载的数据备份，不含账号和附件，不能用来恢复服务器'); const saved = await backup(store, db, { fileDir, dir, keep: 1e9, tag: '-before-restore' });
  await store.write('system', '恢复备份', async (q) => {
    const info = verify(store.D, b), D = store.D, cur = await q.query('SELECT id FROM audit'), had = new Set(cur.map((x) => x.id)); D.db = D.migrate(JSON.parse(JSON.stringify(b.data))); for (const a of [...D.db.audit].reverse()) if (!had.has(a.id)) await q.query('INSERT INTO audit (id, at, who, act, ok, data) VALUES ($1, $2, $3, $4, $5, $6::json)', [a.id, a.at || b.at, a.who || '', a.act || '', a.ok !== false, JSON.stringify(a)]); D.db.audit = []; // 审计只补不删
    await q.query('DELETE FROM sessions'); await q.query('DELETE FROM idempotency'); for (const [t, c] of Object.entries(TABLES)) { await q.query('DELETE FROM ' + t); const cols = c.split(', '); for (const r of b.tables[t] || []) await q.query(`INSERT INTO ${t} (${c}) VALUES (${cols.map((k, i) => '$' + (i + 1) + (k === 'value' ? '::json' : '')).join(', ')})`, cols.map((k) => (k === 'value' ? JSON.stringify(r[k]) : r[k]))); }
    mkdirSync(fileDir, { recursive: true }); for (const [id, x] of Object.entries(b.blobs || {})) writeFileSync(join(fileDir, id), Buffer.from(x, 'base64'), { mode: 0o600 });
    D.me = D.db.users.find((u) => u.role === 'boss' && !u.off).id; D.eval('log')('备份', `服务器从备份恢复，备份时间 ${b.at}，订单 ${info.orders} 张`, false); return true;
  }); store.refresh(); return saved;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd = 'now', file, yes] = process.argv.slice(2), opt = { fileDir: resolve(process.env.DATA_DIR || './data', 'files'), dir: resolve(process.env.BACKUP_DIR || './backups'), keep: +process.env.BACKUP_KEEP || 30 };
  const db = await pgDb(); try { await migrate(db); const store = await openStore(db); if (cmd === 'now') console.log('已备份 ' + await backup(store, db, opt)); else { const b = readBackup(file), info = await store.read((D) => verify(D, b)); console.log('备份可用：', info); if (cmd === 'restore') { if (yes !== '--yes') throw new Error('恢复会替换全部现有数据，确认请在命令最后加 --yes'); console.log('恢复前的数据已另存为 ' + await restore(store, db, b, opt) + '\n恢复完成，请重启 ERP 服务，所有人需要重新登录'); } } } catch (e) { console.error(e.message); process.exitCode = 1; } finally { await db.close(); }
}
