// 管理员忘记密码时在服务器上重置：node server/admin.mjs reset 账号
import { pgDb } from './db.mjs';
import { openStore } from './store.mjs';
import { auth } from './auth.mjs';
const [cmd, acc] = process.argv.slice(2), db = await pgDb();
try { const s = await openStore(db), u = cmd === 'reset' && acc ? await s.byAcc(acc) : null; if (!u) throw new Error('用法：node server/admin.mjs reset 账号（账号要存在）'); const pwd = await auth(db, s).setPwd(db, u.id, true); await s.note(u.id, '账号', '在服务器上重置了密码', false); console.log(`${acc} 的新初始密码：${pwd}`); } catch (e) { console.error(e.message); process.exitCode = 1; } finally { await db.close(); }
