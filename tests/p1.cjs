// P1 修复的回归测试：node tests/p1.cjs（单位 cm）
const assert = require('node:assert/strict');
global.window = global;
for (const f of ['util', 'outline', 'sections', 'templates', 'packer', 'pricing', 'packing']) require('../js/' + f + '.js');
const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) < t, a + ' vs ' + b);

// 平面盖布：四周各加一道折边
const flat = Templates.generate('square', { L: 100, H: 70, hem: 4, mode: 'flat' }).pieces;
assert.equal(flat.length, 1);
near(flat[0].l, 108); near(flat[0].w, 108);
assert.equal(flat[0].hemmed, false);
assert.equal(flat[0].flat, true);
// 立体方罩不受影响
const box = Templates.generate('square', { L: 100, H: 70, hem: 4, mode: '3d' }).pieces;
near(box[0].l, 100); near(box[1].w, 74);

// 异形罩高 0 = 平面盖布：外接矩形加折边，轮廓随之平移
const shape = { mode: 'custom', coords: '0,0;100,0;100,60;0,60', H: 0, hem: 4 };
const top = Templates.generate('irregular', shape).pieces;
assert.equal(top.length, 1);
near(top[0].l, 108); near(top[0].w, 68);
assert.deepEqual(top[0].outline[0], [4, 4]);
near(top[0].netArea, 6000);
near(Packer.netPieceArea(top[0]),108*68);
// 有罩高时顶面不加折边
near(Templates.generate('irregular', { ...shape, H: 70 }).pieces[0].l, 100);

// 外箱：自动装箱按毛重上限减件
const heavy = Packing.analyze({ unit: { L: 20, W: 20, H: 20, g: 0 }, carton: { L: 60, W: 40, H: 40, wall: .5, kg: 1, maxKg: 10, mode: 'auto', price: 6 } }, 2000, 100);
assert.equal(heavy.auto.n, 12);
assert.equal(heavy.perCtn, 4);           // (10 − 1) kg ÷ 2 kg = 4 件
assert.ok(heavy.weightLimited);
assert.ok(heavy.grossKg <= 10);
assert.equal(heavy.cartons, 25);
near(heavy.cartonShare, 25 * 6 / 100);
assert.ok(heavy.warnings.some((w) => w.includes('已按重量改为每箱 4 件')));
// 不超重时与按尺寸一致
const light = Packing.analyze({ unit: { L: 20, W: 20, H: 20, g: 0 }, carton: { L: 60, W: 40, H: 40, wall: .5, kg: 1, maxKg: 25, mode: 'auto' } }, 500, 100);
assert.equal(light.perCtn, 12); assert.ok(!light.weightLimited);
// 手填件数保持用户的值，只提示
const manual = Packing.analyze({ unit: { L: 20, W: 20, H: 20, g: 0 }, carton: { L: 60, W: 40, H: 40, wall: .5, kg: 1, maxKg: 10, mode: 'manual', perCtn: 12 } }, 2000, 100);
assert.equal(manual.perCtn, 12);
assert.ok(manual.warnings.some((w) => w.includes('超过上限')));
// 空箱加一件就超重
const over = Packing.analyze({ unit: { L: 20, W: 20, H: 20, g: 0 }, carton: { L: 60, W: 40, H: 40, wall: .5, kg: 1, maxKg: 2, mode: 'auto' } }, 2000, 10);
assert.equal(over.perCtn, 0); assert.equal(over.cartons, 0);

// 工序：按车缝长度计价
const seam = Pricing.processRows([{ on: true, mode: 'seam', rate: 0.45 }, { on: true, mode: 'piece', rate: 0.3 }], { panels: 5, seamM: 15.12 });
near(seam[0].sub, 6.804); near(seam[1].sub, 1.5);
assert.ok(Pricing.PROC_MODES.seam);


// 验证实际占布，不能只看模板净尺寸。
const fabric={id:'main',width:150,selvedge:2};
const same=Templates.generate('irregular',{...shape,coords:'0,0;100,0;100,100;0,100'}).pieces[0];
for(const pc of [same,flat[0]]){
  const pack=Packer.packFabric(fabric,[{...pc,id:'test',seam:1}],1);
  near(pack.placements[0].a,108);near(pack.placements[0].b,108);
  near(pc.netArea,10000);near(pack.netArea,11664);
  const split=Packer.expandPiece({...pc,seam:0,spliceSeam:1},fabric,80);
  assert.equal(split.panels,2);near(split.orients[0].b,55);
}
assert.equal(Templates.generate('square',{mode:'flat',L:0,hem:0}).pieces.length,0);
assert.equal(Templates.generate('irregular',{...shape,hem:0}).pieces[0].flat,true);
assert.ok(manual.invalid&&over.invalid&&!heavy.invalid);
console.log('PASS p1');
