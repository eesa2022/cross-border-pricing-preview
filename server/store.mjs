// 业务数据的读写。业务规则全部在 erp/src/domain，这里只负责：排队、事务、防重复、按记录落库、按岗位裁剪。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url)), { load } = createRequire(import.meta.url)('../erp/domain.cjs');
const KEEP_AUDIT = 2000, META = ['cfg', 'seq', 'ver'];
export class Bad extends Error { constructor(m, status = 400) { super(m); this.status = status; } }

export async function openStore(db) {
  const D = load(); D.eval(readFileSync(join(here, 'view.js'), 'utf8') + '\nglobalThis.viewFor = viewFor; globalThis.fileOk = fileOk;');
  const kinds = D.COLLECTIONS.filter((k) => k !== 'audit'); let rev = -1, seen = new Map(), chain = Promise.resolve(); // seen：上次落库时每条记录的文本，用来找出这次改了什么
  const key = (k, id) => k + '\u0000' + id, lock = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };

  async function pull(q) {
    const d = {}; for (const k of D.COLLECTIONS) d[k] = []; seen = new Map();
    for (const r of await q.query('SELECT kind, id, ord, data FROM records ORDER BY ord')) { (d[r.kind] = d[r.kind] || []).push(r.data); seen.set(key(r.kind, r.id), { t: JSON.stringify(r.data), ord: r.ord }); }
    for (const r of await q.query('SELECT key, value FROM meta')) if (META.includes(r.key)) { d[r.key] = r.value; seen.set(key('_', r.key), { t: JSON.stringify(r.value) }); }
    d.audit = (await q.query('SELECT data FROM audit ORDER BY seq DESC LIMIT ' + KEEP_AUDIT)).map((r) => r.data); auditIds = new Set(d.audit.map((a) => a.id)); D.db = D.migrate(d); rev = await revOf(q);
  }
  let auditIds = new Set(); const revOf = async (q) => { const [r] = await q.query("SELECT value FROM meta WHERE key = 'rev'"); return r ? +r.value : 0; };
  const fresh = async (q) => { if (rev < 0 || await revOf(q) !== rev) await pull(q); };

  /* 只写变化的记录；旧内容进 record_history */
  async function push(q, who, action) {
    const d = D.db, next = new Map(), put = []; for (const k of kinds) { const L = d[k], known = L.map((x) => seen.get(key(k, x.id)));
      let first = known.find(Boolean), last = first ? first.ord : 0; if (!first) last = 0; const head = known.findIndex(Boolean);
      L.forEach((x, i) => { if (!x.id) throw new Error(k + ' 有记录没有编号'); const id = key(k, x.id); if (next.has(id)) throw new Error(k + ' 编号重复：' + x.id); const o = known[i], t = JSON.stringify(x); let ord; if (o) { ord = o.ord; last = Math.max(last, ord); } else ord = head > i ? first.ord - (head - i) : ++last; next.set(id, { t, ord }); if (!o || o.t !== t) put.push([k, x.id, ord, t, !!o]); }); }
    const gone = [...seen.keys()].filter((id) => !id.startsWith('_\u0000') && !next.has(id)).map((id) => id.split('\u0000'));
    for (const [k, id] of [...put.filter((x) => x[4]), ...gone]) await q.query('INSERT INTO record_history (kind, id, version, data, by_user, action) SELECT kind, id, version, data, $3, $4 FROM records WHERE kind = $1 AND id = $2', [k, id, who, action]);
    for (const [k, id] of gone) await q.query('DELETE FROM records WHERE kind = $1 AND id = $2', [k, id]);
    for (const [k, id, ord, t] of put) await q.query('INSERT INTO records (kind, id, ord, data, updated_by) VALUES ($1, $2, $3, $4::json, $5) ON CONFLICT (kind, id) DO UPDATE SET data = excluded.data, ord = excluded.ord, version = records.version + 1, updated_at = now(), updated_by = excluded.updated_by', [k, id, ord, t, who]);
    for (const k of META) { const t = JSON.stringify(d[k]), o = seen.get(key('_', k)); next.set(key('_', k), { t }); if (!o || o.t !== t) await q.query('INSERT INTO meta (key, value) VALUES ($1, $2::json) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [k, t]); }
    const logs = d.audit.filter((a) => !auditIds.has(a.id)).reverse(); for (const a of logs) await q.query('INSERT INTO audit (id, at, who, act, ok, data) VALUES ($1, $2, $3, $4, $5, $6::json)', [a.id, a.at || new Date().toISOString(), a.who || '', a.act || '', a.ok !== false, JSON.stringify(a)]);
    if (put.length || gone.length || logs.length) { await q.query("INSERT INTO meta (key, value) VALUES ('rev', '1') ON CONFLICT (key) DO UPDATE SET value = to_json((meta.value)::text::bigint + 1)"); }
    return { next, logs, rev: await revOf(q) };
  }
  /* 一次写操作：排队 → 取锁 → 确认内存是最新 → 执行 → 落库。任何一步失败都整体作废，下次重新读库 */
  const write = (who, action, fn) => lock(async () => { try { let done; const out = await db.tx(async (q) => { await q.query('SELECT pg_advisory_xact_lock(7002)'); await fresh(q); const r = await fn(q); if (r && r.skip) return r.value; done = await push(q, who, action); return r; }); if (done) { seen = done.next; rev = done.rev; done.logs.forEach((a) => auditIds.add(a.id)); if (D.db.audit.length > KEEP_AUDIT) { D.db.audit.length = KEEP_AUDIT; auditIds = new Set(D.db.audit.map((a) => a.id)); } } return out; } catch (e) { rev = -1; throw e; } });
  const read = (fn) => lock(async () => { await fresh(db); return fn(D); });

  return {
    D, read, write, refresh: () => { rev = -1; },
    state: (uid, have) => read(() => (String(rev) === String(have || '') ? { same: true } : { rev: String(rev), me: uid, db: D.eval('viewFor')(uid) })),
    fileOk: (uid, id, by) => read(() => D.eval('fileOk')(uid, id, by)), user: (uid) => read(() => D.db.users.find((u) => u.id === uid)), byAcc: (acc) => read(() => D.db.users.find((u) => (u.acc || u.id) === acc)),
    /** 执行一个业务动作。after(q, result, D) 和业务数据在同一个事务里 */
    command: (uid, name, args, idem, after) => write(uid, name, async (q) => {
      if (!Object.prototype.hasOwnProperty.call(D.COMMANDS, name)) throw new Bad('没有这个动作'); if (!Array.isArray(args) || args.length > 12) throw new Bad('参数不正确');
      if (typeof idem !== 'string' || idem.length < 8 || idem.length > 100) throw new Bad('缺少提交编号'); const [old] = await q.query('SELECT name, response FROM idempotency WHERE user_id = $1 AND key = $2', [uid, idem]); if (old) { if (old.name !== name) throw new Bad('提交编号重复'); return { skip: true, value: { ...old.response, again: true } }; }
      const say = []; D.onSay((m) => { say.push(String(m)); }); let r; try { r = D.exec(name, args, uid); } catch (e) { const m = String(e.message || ''); if (/[\u4e00-\u9fa5]/.test(m)) throw new Bad(m); console.error(name, e.stack || e); throw new Bad('这个操作没有完成，数据没有改动'); } finally { D.onSay(() => {}); }
      const res = r && typeof r === 'object' ? { id: r.id, no: r.no, name: r.name } : r === undefined ? null : r, more = after ? await after(q, r, D) : null, out = { result: more ? { ...res, ...more } : res, say };
      await q.query('INSERT INTO idempotency (user_id, key, name, response) VALUES ($1, $2, $3, $4::json)', [uid, idem, name, JSON.stringify({ result: res, say })]); return out;
    }),
    /** 审计里补一条登录、备份等系统事件 */
    note: (uid, act, text, ok = true) => write(uid, act, () => { D.me = uid; D.eval('log')(act, text, ok); return true; }),
  };
}
