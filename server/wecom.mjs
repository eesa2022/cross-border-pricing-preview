// 企业微信群机器人：把新出现的严重问题推到群里。只发标题，不发金额明细。
export async function pushIssues(store, db, hook, doFetch = fetch) {
  try {
    if (!/^https:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?key=[\w-]+$/.test(hook)) throw new Error('WECOM_WEBHOOK 不是企业微信群机器人地址');
    const L = await store.read((D) => { const b = D.db.users.find((u) => u.role === 'boss' && !u.off); D.me = b.id; return D.eval('issues')().filter((i) => i.lv === 3).map((i) => ({ key: i.key, t: `${i.area}：${i.title}`.replace(/[¥$€]\s?[\d,.]+/g, '＊') })); }), [m] = await db.query("SELECT value FROM meta WHERE key = 'wecom'"), sent = new Set(m ? m.value : []), fresh = L.filter((i) => !sent.has(i.key)); if (!fresh.length) return 0;
    const r = await doFetch(hook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msgtype: 'text', text: { content: `ERP 新增 ${fresh.length} 项严重问题\n` + fresh.slice(0, 10).map((i) => '· ' + i.t).join('\n') + '\n请登录系统处理' } }), signal: AbortSignal.timeout(15000) }), j = await r.json(); if (j.errcode) throw new Error('企业微信返回 ' + j.errcode);
    await db.query("INSERT INTO meta (key, value) VALUES ('wecom', $1::json) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [JSON.stringify(L.map((i) => i.key))]); return fresh.length;
  } catch (e) { console.error('企业微信推送失败：' + e.message); return -1; }
}
