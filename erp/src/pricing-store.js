/* ERP 插入的脚本，放在 util.js 之后。
   内嵌的核价软件单独存一份数据，不改动独立使用的核价软件的方案库和面料库；第一次打开时读取已有方案。 */
(() => {
  const st = window.U.store, get = st.get, set = st.set, NONE = {};
  st.get = (key, d) => {
    let v = get('erp.' + key, NONE); if (v === NONE) v = get(key, NONE);
    if (key !== 'cbp2.fabricLibrary') return v === NONE ? d : v;
    const lib = v === NONE ? d : v;
    (window.ERP_FABRICS || []).forEach((e) => { const f = lib.find((x) => x.name === e.name); if (f) Object.assign(f, e); else lib.unshift({ ...e }); });
    return lib;
  };
  st.set = (key, v) => set('erp.' + key, v);
})();
