// 密码和会话。密码用 scrypt 加盐；会话令牌只存哈希，数据库泄露也不能直接登录。
import { randomBytes, scrypt, timingSafeEqual, createHash, randomInt } from 'node:crypto';
import { promisify } from 'node:util';
import { Bad } from './store.mjs';
const kdf = promisify(scrypt), P = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }, sha = (s) => createHash('sha256').update(s).digest('hex');
export async function hashPwd(pwd) { const salt = randomBytes(16); return `s1$${salt.toString('base64')}$${(await kdf(String(pwd).normalize('NFKC'), salt, 32, P)).toString('base64')}`; }
export async function checkPwd(pwd, stored) { const [v, salt, h] = String(stored).split('$'); if (v !== 's1') return false; const a = await kdf(String(pwd).normalize('NFKC'), Buffer.from(salt, 'base64'), 32, P), b = Buffer.from(h, 'base64'); return a.length === b.length && timingSafeEqual(a, b); }
const AB = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; export const newPwd = () => Array.from({ length: 14 }, () => AB[randomInt(AB.length)]).join('');
const DUMMY = await hashPwd('x'); export const HOURS = 12;

export function auth(db, store) {
  const ips = new Map(); // 同一地址 15 分钟内最多失败 30 次
  const ipBad = (ip) => { const x = ips.get(ip); if (x && x.until < Date.now()) ips.delete(ip); return x && x.until >= Date.now() ? x.n : 0; }, ipHit = (ip) => { if (ips.size > 5000) ips.clear(); const x = ips.get(ip); if (!x || x.until < Date.now()) ips.set(ip, { n: 1, until: Date.now() + 9e5 }); else x.n++; };
  const self = {
    async setPwd(q, uid, must) { const pwd = newPwd(); await q.query('INSERT INTO credentials (user_id, hash, must_change) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO UPDATE SET hash = excluded.hash, must_change = excluded.must_change, fails = 0, locked_until = NULL, changed_at = now()', [uid, await hashPwd(pwd), must]); await q.query('DELETE FROM sessions WHERE user_id = $1', [uid]); return pwd; },
    async login(acc, pwd, ip, agent) {
      acc = String(acc || '').trim().toLowerCase(); if (typeof pwd !== 'string' || pwd.length > 200) throw new Bad('账号或密码不正确', 401); if (ipBad(ip) >= 30) throw new Bad('尝试次数过多，请 15 分钟后再试', 429);
      const u = await store.byAcc(acc), [c] = u ? await db.query('SELECT hash, must_change, fails, locked_until > now() AS locked FROM credentials WHERE user_id = $1', [u.id]) : [];
      const ok = await checkPwd(pwd, c ? c.hash : DUMMY); // 账号不存在也做同样的计算，不让人从耗时猜账号
      if (c && c.locked) throw new Bad('账号已锁定，请 15 分钟后再试或找管理员重置', 429);
      if (!ok || !c || u.off) { ipHit(ip); if (c) { const [r] = await db.query("UPDATE credentials SET fails = fails + 1, locked_until = CASE WHEN fails + 1 >= 6 THEN now() + interval '15 minutes' ELSE locked_until END WHERE user_id = $1 RETURNING fails", [u.id]); if (r.fails >= 6) { await db.query('UPDATE credentials SET fails = 0 WHERE user_id = $1', [u.id]); await store.note(u.id, '登录', '连续输错密码，账号锁定 15 分钟', false); } } throw new Bad('账号或密码不正确', 401); }
      const token = randomBytes(32).toString('base64url'); await db.query('UPDATE credentials SET fails = 0, locked_until = NULL WHERE user_id = $1', [u.id]); await db.query('DELETE FROM sessions WHERE expires_at < now()');
      await db.query(`INSERT INTO sessions (token_hash, user_id, expires_at, ip, agent) VALUES ($1, $2, now() + interval '${HOURS} hours', $3, $4)`, [sha(token), u.id, ip, String(agent || '').slice(0, 200)]); await store.note(u.id, '登录', '登录成功'); return { token, must: c.must_change };
    },
    async session(token) { if (!token) return null; const [s] = await db.query('SELECT s.user_id, c.must_change FROM sessions s JOIN credentials c USING (user_id) WHERE token_hash = $1 AND expires_at > now()', [sha(token)]); if (!s) return null; const u = await store.user(s.user_id); return u && !u.off ? { uid: u.id, role: u.role, must: s.must_change } : null; },
    logout: (token) => db.query('DELETE FROM sessions WHERE token_hash = $1', [sha(token || '')]),
    async change(uid, old, pwd, token) {
      const [c] = await db.query('SELECT hash FROM credentials WHERE user_id = $1', [uid]); if (!await checkPwd(String(old || ''), c.hash)) { throw new Bad('原密码不正确'); } if (typeof pwd !== 'string' || pwd.length < 10 || pwd.length > 200) throw new Bad('新密码至少 10 位'); if (pwd === old) throw new Bad('新密码不能和原密码相同'); if (/^(.)\1+$/.test(pwd) || /^(0?123456789|1234567890|password|qwertyuiop)/i.test(pwd)) throw new Bad('新密码太简单');
      await db.query('UPDATE credentials SET hash = $2, must_change = false, changed_at = now() WHERE user_id = $1', [uid, await hashPwd(pwd)]); await db.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [uid, sha(token)]); await store.note(uid, '账号', '修改了自己的密码');
    },
  };
  return self;
}
/** 新数据库里建第一个老板账号；已有账号时什么都不做 */
export async function firstUser(store, a, log = console.log) {
  const has = await store.read((D) => D.db.users.length); if (has) return null; let pwd;
  await store.write('system', '初始化', async (q) => { store.D.db = store.D.emptyDB(); store.D.db.users.push({ id: 'boss', acc: 'admin', name: '管理员', role: 'boss', stores: [] }); store.D.db.staff.push({ id: 'st_boss', name: '管理员', job: '老板', base: 0, user: 'boss', join: '' }); pwd = await a.setPwd(q, 'boss', true); return true; });
  log(`已创建管理员账号 admin，初始密码 ${pwd}（只显示这一次，首次登录必须修改）`); return pwd;
}
