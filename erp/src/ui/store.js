'use strict';
/* 核价页在 ERP 里的本机存储：键名加前缀，和独立核价网址的数据互不影响。
 * 生产货单等业务数据在服务器模式下同步到后端（见 boot.js 的 ErpStore.sync）。 */
function ErpStore(base) {
  const key = (k) => 'erp.' + (ErpStore.user ? ErpStore.user + '.' : '') + k;
  return { get(k, d) { if (ErpStore.remote && k in ErpStore.remote) return structuredClone(ErpStore.remote[k]); return base.get(key(k), d); }, set(k, v) { if (ErpStore.push && ErpStore.push(k, v)) return true; return base.set(key(k), v); } };
}
