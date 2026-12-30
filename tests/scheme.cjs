// 核价引擎基准：fixtures 由抽取前的页面代码算出，scheme.js 必须逐项得到同样的数字。node tests/scheme.cjs
const assert = require('node:assert/strict');
global.window = global;
for (const f of ['util', 'outline', 'sections', 'templates', 'packer', 'cutplan', 'pricing', 'packing', 'market', 'scheme']) require('../js/' + f + '.js');
const strip = (k, v) => (k === 'id' || k === 'placements' || k === 'catalogId' ? undefined : typeof v === 'number' ? +v.toPrecision(12) : v);
const cases = require('./fixtures/scheme-golden.json');
for (const c of cases) {
  const st = structuredClone(c.input), R = Scheme.calc(st, false), P = Scheme.cutPlan(st, R);
  const out = JSON.parse(JSON.stringify({
    cost: R.cost, seamM: R.seamM, panels: R.panels, productG: R.productG, pkg: R.pkg, order: R.order, block: R.block || '',
    per: R.fabrics.map((f) => [f.perUnitM, f.cost, f.pack.utilization, f.pack.netRatio]),
    plan: P.fabrics.map((f) => [f.k, f.plyCm, f.plies, f.totalM, f.cutSets, f.rolls && f.rolls.n, (f.rows || []).map((r) => [r.code, r.name, r.cutA, r.cutB, r.cut])]),
    req: P.req, sets: P.sets,
  }, strip));
  // 旧基准保留原始成本与单价，仅替换本次有意更改的总额。
  const expected = structuredClone(c.out), order = expected.order;
  for (const k of ['untaxed','plain','vat'])
    order[k] = Math.round((expected.cost[k] + Number.EPSILON) * 100) * order.qty / 100;
  order.profit = +(order.untaxed - R.order.cost).toPrecision(12);
  assert.deepEqual(out, expected, c.key);
}
// 存盘再打开，结果不变
for (const c of cases) {
  const a = Scheme.calc(structuredClone(c.input), false).cost, b = Scheme.calc(Scheme.normalize(structuredClone(c.input)), false).cost;
  assert.deepEqual(b, a, c.key + ' 重新打开后');
}
// 默认规则：正/长方形缝份 1，圆形 0.5，底边折边 4
const S = Scheme.defaults();
assert.equal(S.product.seam, 1);
Scheme.switchType(S.product, 'round'); assert.equal(S.product.seam, 0.5);
for (const [k, p] of Object.entries(S.product.params)) if ('hem' in p && !['bag', 'cushion', 'storage'].includes(k)) assert.equal(p.hem, 4, k);
console.log('PASS scheme', cases.length, '组');
