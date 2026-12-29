/* ERP 插入的脚本，放在 workshop.js 之后、app.js 之前。
   核价软件启动时会把读取接口交给「生产货单」模块，这里同时留一份给 ERP，只读结果，不改方案。 */
(() => {
  const workshop = window.Workshop; let api = null;
  window.Workshop = (a) => { api = a; return workshop(a); };
  window.ErpBridge = () => {
    const S = window.U.clone(api.state()), first = api.inspect(S).result; if (first.block) return { error: first.block };
    const qty = first.pkg.qty; S.cut = { ...S.cut, qty };
    const { result: R, plan: P, html } = api.inspect(S, 'cut');
    if (P.fabrics.some((f) => f.failed)) return { error: '排料未完成，请核对裁片和门幅' };
    const c = R.cost, svgs = [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('svg')].filter((s) => s.querySelector('pattern')).map((s) => s.outerHTML);
    return JSON.parse(JSON.stringify({ name: S.name, qty: P.qty, sets: P.sets, procCost: c.procCost, procs: S.processes.map((p, i) => [p.name, R.procRows[i].sub]).filter((p) => p[1] > 0),
      c: { cost: c.cost, untaxed: c.untaxed, fabricCost: c.fabricCost, accCost: c.accCost, packCost: c.packCost, waste: c.waste }, pkg: { cartons: R.pkg.cartons, perCtn: R.pkg.perCtn },
      req: [...P.fabrics.filter((f) => f.totalM > 0).map((f) => ({ kind: '面料', name: f.fabric.name, unit: '米', per: f.totalM / qty, qty: Math.ceil(f.totalM * 10 - 1e-6) / 10, price: +f.fabric.price || 0, width: +f.fabric.width, gsm: +f.fabric.gsm })),
        ...P.req.map((r) => ({ kind: r.kind, name: r.name, spec: r.spec, unit: r.unit, per: r.per, qty: r.qty, price: +r.price || 0 }))],
      fabs: P.fabrics.map((f, i) => ({ f, svg: svgs[i] || '' })).filter(({ f }) => f.rows && f.rows.length).map(({ f, svg }) => ({ name: f.fabric.name, k: f.k, plyCm: f.plyCm, plies: f.plies, lays: f.lays.length, totalM: f.totalM, rolls: f.rolls ? f.rolls.n : 0, svg, rows: f.rows.map((r) => ({ code: r.code, name: r.name, cutA: r.cutA, cutB: r.cutB, perSet: r.perSet, cut: r.cut })) })) }));
  };
})();
