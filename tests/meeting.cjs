const assert=require('node:assert/strict');
global.window=global;
for (const file of ['util','outline','sections','templates','packer','packing']) require('../js/'+file+'.js');
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,a+' vs '+b);
const pk={unit:{L:20,W:20,H:20},carton:{L:60,W:40,H:40,wall:.5}};
let result=Packing.analyze(pk,200,24);
assert.equal(result.perCtn,12);
assert.deepEqual(result.outer,[61,41,41]);
Object.assign(pk.carton,{outerL:63,outerW:43,outerH:42});
result=Packing.analyze(pk,200,24);
near(result.totalCbm,2*63*43*42/1e6);
assert.equal(result.perCtn,12);
assert.equal(result.fillRate,1);
for(const type of ['square','rect','round','profile','chair','irregular']){
  const params=Templates.DEFAULT_PARAMS[type];
  assert.equal(params.hem,4);
  const {pieces}=Templates.generate(type,params);
  assert.ok(pieces.some(p=>p.hemmed));
  assert.ok(pieces.some(p=>!p.hemmed));
  for(const pc of pieces){
    const seam=type==='round'?.5:1;
    Object.assign(pc,{seam,rotate:true});
    const [a,b]=Packer.expandPiece(pc,{},1000).orients;
    near(a.a,pc.l+2*seam);
    near(a.b,pc.w+(pc.hemmed?1:2)*seam);
    near(a.a,b.b);near(a.b,b.a);
  }
}
const split=Packer.expandPiece({l:220,w:180,seam:1,hemmed:true,rotate:false},{},100);
near(split.panels*split.orients[0].b,183);
const shape={mode:'custom',coords:'0,0;100,0;100,60;0,60',curves:[{kind:'arc',h:-50}],H:80,hem:4};
const m=Outline.measure(shape);
near(m.area,6000+1250*Math.PI);near(m.edges[0],50*Math.PI);
near(m.height,110);
assert.equal(Templates.generate('irregular',shape).pieces.length,5);
shape.curves[0]={kind:'bezier',h:15,shift:5};
near(Outline.measure(shape).area,5000);
shape.curves[0].h=70;
assert.throws(()=>Outline.measure(shape));

// A tap can split a straight edge before the new handle is dragged.
const splitShape={mode:'custom',coords:'0,0;50,0;100,0;100,60;0,60',H:70};
near(Outline.measure(splitShape).area,6000);
assert.equal(Outline.measure(splitShape).handles.length,5);
assert.throws(()=>Outline.measure({...splitShape,coords:'0,0;100,0;50,0;100,60;0,60'}));
const circleShape={mode:'custom',coords:'50,0;100,50;50,100;0,50',curves:Array(4).fill({kind:'arc',h:50*(Math.SQRT1_2-1)})};
near(Outline.measure(circleShape).area,2500*Math.PI);
console.log('PASS');
