// 正式服务器入口：node server/index.mjs。配置全部来自环境变量，见 .env.example
import { resolve, join } from 'node:path';
import { readdirSync, existsSync } from 'node:fs';
import { pgDb, migrate } from './db.mjs';
import { openStore } from './store.mjs';
import { auth, firstUser } from './auth.mjs';
import { createApp } from './app.mjs';
import { backup, stamp } from './backup.mjs';
import { pushIssues } from './wecom.mjs';
const E = process.env, dataDir = resolve(E.DATA_DIR || './data'), dir = resolve(E.BACKUP_DIR || './backups');
if ((E.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone) !== 'Asia/Shanghai') console.warn('注意：时区不是 Asia/Shanghai，单据日期可能差一天。请设置 TZ=Asia/Shanghai');
const db = await pgDb(); for (let i = 0; ; i++) { try { await db.query('SELECT 1'); break; } catch (e) { if (i >= 30) throw e; await new Promise((ok) => setTimeout(ok, 1000)); } }
await migrate(db); const store = await openStore(db); await firstUser(store, auth(db, store));
const { server } = createApp({ db, store, cfg: { dataDir, secure: E.COOKIE_SECURE !== '0', trustProxy: E.TRUST_PROXY === '1', aiHourly: +E.AI_HOURLY || 120, ai: { provider: E.AI_PROVIDER, model: E.AI_MODEL, base: E.AI_BASE, key: E.AI_KEY } } });
server.listen(+E.PORT || 8080, E.HOST || '127.0.0.1', () => console.log(`ERP 已启动 http://${E.HOST || '127.0.0.1'}:${+E.PORT || 8080}/erp/`));
/* 每小时检查一次：过了备份时间且今天还没备份就备份 */
const daily = async () => { try { const now = new Date(), day = stamp().slice(0, 8); if (now.getHours() < (+E.BACKUP_HOUR || 2) || (existsSync(dir) && readdirSync(dir).some((f) => new RegExp(`^erp-${day}-[\\d-]+\\.json\\.gz$`).test(f)))) return; console.log('自动备份 ' + await backup(store, db, { fileDir: join(dataDir, 'files'), dir, keep: +E.BACKUP_KEEP || 30 })); await db.query("DELETE FROM idempotency WHERE at < now() - interval '7 days'"); } catch (e) { console.error('自动备份失败：' + e.message); } };
const timers = [setInterval(daily, 36e5), setTimeout(daily, 60000), ...(E.WECOM_WEBHOOK ? [setInterval(() => pushIssues(store, db, E.WECOM_WEBHOOK), 6e5)] : [])];
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { timers.forEach(clearInterval); server.close(async () => { await db.close(); process.exit(0); }); setTimeout(() => process.exit(1), 10000).unref(); });
