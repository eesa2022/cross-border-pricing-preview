// 数据库连接、版本升级。正式环境用 PostgreSQL；测试传入 PGlite（同一套 SQL）。
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = join(dirname(fileURLToPath(import.meta.url)), 'migrations');

/** 统一接口：query(sql, params) → rows；tx(fn) 在一个事务里执行 */
export async function pgDb(url = process.env.DATABASE_URL) {
  if (!url) throw new Error('没有设置 DATABASE_URL');
  const { default: pg } = await import('pg'), pool = new pg.Pool({ connectionString: url, max: 8 });
  pool.on('error', (e) => console.error('数据库连接中断：' + e.message));
  return {
    query: async (s, p) => (await pool.query(s, p)).rows,
    async tx(fn) { const c = await pool.connect(); let bad; try { await c.query('BEGIN'); const r = await fn({ query: async (s, p) => (await c.query(s, p)).rows, exec: (s) => c.query(s) }); await c.query('COMMIT'); return r; } catch (e) { bad = e; await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(bad && bad.code === undefined && /connection|terminated/i.test(bad.message)); } },
    close: () => pool.end(),
  };
}
export const liteDb = (lite) => ({ query: async (s, p) => (await lite.query(s, p)).rows, tx: (fn) => lite.transaction((t) => fn({ query: async (s, p) => (await t.query(s, p)).rows, exec: (s) => t.exec(s) })), close: () => lite.close() });

/** 按文件名顺序执行还没执行过的升级脚本。已执行的脚本被改动会报错，不会悄悄跳过 */
export async function migrate(db, log = console.log) {
  await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, sha text NOT NULL, at timestamptz NOT NULL DEFAULT now())');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(dir, f), 'utf8').replace(/\r\n/g, '\n'), sha = createHash('sha256').update(sql).digest('hex');
    await db.tx(async (t) => {
      await t.query('SELECT pg_advisory_xact_lock(7001)'); const [old] = await t.query('SELECT sha FROM schema_migrations WHERE name = $1', [f]);
      if (old) { if (old.sha !== sha) throw new Error(`升级脚本 ${f} 执行后被改过，请新建脚本而不是修改旧的`); return; }
      await t.exec(sql); await t.query('INSERT INTO schema_migrations (name, sha) VALUES ($1, $2)', [f, sha]); log('已执行 ' + f);
    });
  }
}
