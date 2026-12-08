/* 通用工具：数值、格式化、DOM、存储 */
(function (g) {
  'use strict';

  const num = (v, d = 0) => {
    const n = typeof v === 'number' ? v : parseFloat(v);
    return Number.isFinite(n) ? n : d;
  };
  const pos = (v, d = 0) => Math.max(0, num(v, d));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const r1 = (n) => Math.round((n + Number.EPSILON) * 10) / 10;

  const fmt = (n, d = 2) =>
    Number.isFinite(n)
      ? n.toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d })
      : '—';
  const cny = (n, d = 2) => (Number.isFinite(n) ? (n < 0 ? '-¥' : '¥') + fmt(Math.abs(n), d) : '—');
  const usd = (n, d = 2) => (Number.isFinite(n) ? (n < 0 ? '-$' : '$') + fmt(Math.abs(n), d) : '—');
  const pct = (n, d = 1) => (Number.isFinite(n) ? fmt(n * 100, d) + '%' : '—');
  const cm = (n) => (Number.isFinite(n) ? (Math.round(n * 10) / 10).toString() : '—');

  let seq = 0;
  const uid = (p = 'id') => p + '_' + Date.now().toString(36) + '_' + (seq++).toString(36);

  const esc = (s) =>
    String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function debounce(fn, ms) {
    let t;
    return function (...a) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, a), ms);
    };
  }

  const clone = (o) => JSON.parse(JSON.stringify(o));

  /* 按 "a.b.0.c" 路径读写 */
  function getPath(obj, path) {
    return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
  }
  function setPath(obj, path, val) {
    const ks = path.split('.');
    let o = obj;
    for (let i = 0; i < ks.length - 1; i++) {
      if (o[ks[i]] == null) o[ks[i]] = {};
      o = o[ks[i]];
    }
    o[ks[ks.length - 1]] = val;
  }

  const store = {
    get(key, d) {
      try {
        const v = localStorage.getItem(key);
        return v == null ? d : JSON.parse(v);
      } catch (e) {
        return d;
      }
    },
    set(key, v) {
      try {
        localStorage.setItem(key, JSON.stringify(v));
        return true;
      } catch (e) {
        return false;
      }
    },
  };

  function median(arr) {
    const a = arr.filter(Number.isFinite).slice().sort((x, y) => x - y);
    if (!a.length) return NaN;
    const m = a.length >> 1;
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }

  function download(name, blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
  }

  g.U = { num, pos, clamp, r1, r2, fmt, cny, usd, pct, cm, uid, esc, $, $$, debounce, clone, getPath, setPath, store, median, download };
})(window);
