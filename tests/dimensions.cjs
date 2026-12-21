const assert = require('node:assert/strict');
global.window=global;
for(const f of ['util','sections','outline','templates','dimensions'])require('../js/'+f+'.js');
const row=[[0,0],[0,0],[0,0],[0,0]];
function change(type,p,label,v){
  const model=type==='irregular'?{...Outline.measure(p),H:p.H}:{};
  const dims=CoverDimensions(type,p,model,pt=>pt,[row,row,row],1);
  const item=dims.find(d=>d.label===label);
  assert.ok(item,label);
  const q=structuredClone(p);
  item.set(q,v);
  return q;
}
const defaults=Templates.DEFAULT_PARAMS;
const chair=change('chair',{...defaults.chair,F:30,H:60},'斜长',50);
assert.equal(chair.L,40);
assert.throws(()=>change('chair',chair,'斜长',15));
const profile=change('profile',defaults.profile,'宽2',85);
assert.equal(profile.W,85);
assert.equal(Sections.stations(profile)[0][1],60);
const tee=change('irregular',defaults.irregular,'右伸',45);
assert.equal(tee.L,125);
const poly={...tee,mode:'custom',coords:'0,0;100,0;100,60;0,60',curves:[{kind:'arc',h:-15}]};
assert.ok(Math.abs(Outline.measure(change('irregular',poly,'弧1',116)).edges[0]-116)<1e-6);
console.log('PASS');
