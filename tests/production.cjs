// Run with node tests/production.cjs. All measurements in centimetres.
const assert=require('node:assert/strict');
global.window=global;
for(const name of ['util','outline','sections','templates','packer','cutplan','pricing','packing'])require('../js/'+name+'.js');
const near=(a,b,t=1e-6)=>assert.ok(Math.abs(a-b)<t,a+' vs '+b);
const fabric={id:'main',width:150,selvedge:2,price:9.8,gsm:105,shrinkL:3,shrinkW:1,endLoss:2};
const opts={qty:30,spare:2,bedM:12,maxPly:40,plyLoss:4,rollM:100};
const outline={mode:'custom',coords:'30,0;90,0;120,50;90,100;30,100;0,50',curves:[{kind:'arc',h:-7.5}],H:70,hem:4};
function audit(type,p){
 const gen=Templates.generate(type,p);
 const pieces=gen.pieces.map((q,i)=>({...q,id:'p'+i,seam:type==='round'?.5:1,rotate:true}));
 const pk=Packer.packFabric(fabric,pieces,3);
 assert.equal(pk.panelsPerSet*3,pk.placements.length);
 near(pk.length/300,pk.perUnitM);
 near(pk.netRatio,pk.netArea/(pk.perUnitM*100*fabric.width));
 assert(pk.netRatio<=pk.utilization && pk.utilization<=1);
 for(const [i,a] of pk.placements.entries()){
  assert(a.y+a.b<=pk.usable+1e-6&&a.x+a.a<=pk.markerLen+1e-6);
  for(const b of pk.placements.slice(0,i))assert(a.x+a.a<=b.x+1e-6||b.x+b.a<=a.x+1e-6||a.y+a.b<=b.y+1e-6||b.y+b.b<=a.y+1e-6);
 }
 const plan=CutPlan.plan({fabrics:[fabric],pieces},opts);
 const f=plan.fabrics[0];
 assert.equal(plan.sets,31);
 assert(f.cutSets>=31);
 near(f.totalM,f.plies*(f.pk.markerLen+4)/100);
 for(const r of f.rows){
  assert.equal(r.need,31*r.perSet);assert.equal(r.cut,r.perMarker*f.plies);
  assert.equal(r.sizes.reduce((n,s)=>n+s.count,0),r.perMarker);
  for(const a of f.pk.placements.filter(a=>a.id===r.id)){
   const size=r.sizes.find(z=>z.rot===a.rot);near(size.a,a.a);near(size.b,a.b);
  }
 }
 for(const q of pieces.filter(q=>q.outline)){
  const area=q.outline.reduce((v,[x,y],i,pts)=>{const [u,w]=pts[(i+1)%pts.length];return v+x*w-u*y;},0);
  near(Math.abs(area/2),q.netArea,Math.max(.001,q.netArea*.001));
 }
 return {pk,gen,pieces};
}
for(const name of ['rect','square','chair','profile','irregular','round'])audit(name,Templates.DEFAULT_PARAMS[name]);
const {pk,gen,pieces}=audit('irregular',outline);
const theta=4*Math.atan(.25),radius=63.75;
const perimeter=120+4*Math.hypot(30,50)-60+radius*theta;
near(gen.hints.binding,perimeter);
near(pieces[1].l,radius*theta);
near(pk.netArea,9000+radius**2*(theta-Math.sin(theta))/2+perimeter*74);
assert.equal(pk.panelsPerSet,7);
assert.equal(audit('irregular',{...outline,H:0}).pk.panelsPerSet,1);
near(Packer.netPieceArea({...pieces[0],locked:true,matchesTemplate:true}),pieces[0].netArea);
const round=audit('round',{D:200,H:70,hem:4});
assert.equal(round.pk.panelsPerSet,3);
near(round.pk.netArea,Math.PI*10000+(Math.PI*200+3)*74);
const material=Pricing.accessoryRows([{auto:'binding',autoOn:true,on:true,unit:'米',price:1,weight:3}],gen.hints)[0];
near(material.sub,Math.ceil(perimeter*1.05)/100);
const work=Pricing.processRows([{on:true,mode:'piece',rate:2}],{panels:pk.panelsPerSet})[0];
near(work.sub,14);
const grams=pk.netArea/10000*fabric.gsm+material.usage*3;
const pack=Packing.analyze({unit:{L:30,W:20,H:10,g:100,price:1},carton:{L:60,W:40,H:20,kg:1,price:6,mode:'manual',perCtn:8}},grams,30);
assert.equal(pack.cartons,4);assert.equal(pack.lastCtn,6);
near(pack.totalKg,4+(grams+100)*30/1000);
near(pack.perUnitCost*30,30+4*6);
const cost=Pricing.price(pk.perUnitM*fabric.price,material.sub,work.sub,pack.perUnitCost,{profitValue:20,plainRate:1,vatRate:10,freight:2});
near(cost.plain,(pk.length/300*9.8+material.sub+14+1.8)*1.2*1.01);
near(cost.vat,cost.base*1.2*1.1+2);
console.log('PASS production');
