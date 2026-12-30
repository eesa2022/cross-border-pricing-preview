// 只升级数据库结构：node server/migrate.mjs。服务启动时也会自动执行。
import { pgDb, migrate } from './db.mjs';
const db = await pgDb(); try { await migrate(db); console.log('数据库已是最新结构'); } finally { await db.close(); }
