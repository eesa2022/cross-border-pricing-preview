const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
(async()=>{
  const b=await chromium.launch({channel:'chrome'});
  try{
    const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    p.setDefaultTimeout(3000);
    p.on('dialog',d=>d.accept());
    const errors=[];
    p.on('pageerror',x=>{console.error(x);errors.push(x.message)});
    await p.route('https://**',r=>r.abort());
    await p.goto(pathToFileURL(require('node:path').resolve(__dirname,'../index.html')).href);
    await p.evaluate(()=>window.print=()=>window.dispatchEvent(new Event('afterprint')));
    const open=()=>p.click('nav [data-view="work"]');
    const act=k=>p.click('[data-work="'+k+'"]');
    const fill=(k,v)=>p.fill('[data-work-field="'+k+'"]',v);
    await open();
    await act('build');
    assert.match(await p.textContent('#toast'),/数量/);
    await p.selectOption('[data-work-field=type]','rect');
    await act('add.panels');await act('add.supplies');await act('add.jobs');
    for(const [k,v] of Object.entries({no:'001',name:'测试罩',qty:'17',unit:'件',mark:'001-A',qc:'查缝线',L:'100',W:'80',H:'60',
      'panels.0.name':'补片','panels.0.l':'20','panels.0.w':'12','panels.0.qty':'4',
      'supplies.0.name':'扣具','supplies.0.qty':'2','supplies.0.unit':'个','supplies.0.price':'1',
      'jobs.0.name':'测试缝制','jobs.0.qty':'1','jobs.0.price':'5'}))await fill(k,v);
    await act('build');await open();
    await fill('issues','需要核对样品');
    await act('freeze');
    assert.equal(await p.locator('#workVersion').count(),0);
    await fill('resolution','已确认');
    await act('freeze');
    await p.waitForSelector('#workVersion');
    for(const [k,t] of Object.entries({cut:'补片',materials:'扣具',process:'测试缝制'})){
      await act(k);await p.waitForTimeout(140);
      assert.ok((await p.textContent('#print')).includes(t));
    }
    for(const [k,v] of Object.entries({passed:'17',defects:'0',capacity:'8',inspector:'检验员',income:'800',labor:'100',materials:'300',other:'50'}))await fill('actual.'+k,v);
    assert.match(await p.textContent('#workTotals'),/尾箱 1 .*350/s);
    await act('labels');await p.waitForTimeout(140);
    assert.equal(await p.locator('#print h1').count(),3);
    await p.reload();await open();
    assert.match(await p.textContent('#workTotals'),/350/);
    await act('revise');await open();
    // 新版本不沿用上一版的核对结论
    assert.equal(await p.inputValue('[data-work-field=resolution]'),'');
    await fill('resolution','V2 已核对');await act('freeze');
    assert.equal(await p.locator('#workVersion option').count(),2);
    await act('settings');
    await p.fill('#aiKey','sk-test');
    await p.fill('#hubModel','gemini-test');
    await open();
    let body;
    await p.route('https://aihubmix.com/v1/chat/completions',async route=>{
      body=route.request().postDataJSON();
      const content=JSON.stringify({name:'组合包',no:'00017',issues:'100套与267套冲突',qty:'100或267',supplies:[{name:'垫片',price:'999'}]});
      await route.fulfill({json:{choices:[{message:{content}}]}});
    });
    await p.setInputFiles('#workFile',{name:'test.png',mimeType:'image/png',buffer:await p.screenshot()});
    await act('ai');
    await p.waitForFunction(()=>document.querySelector('[data-work-field=no]').value==='00017');
    assert.equal(body.model,'gemini-test');
    assert.equal(await p.inputValue('[data-work-field=qty]'),'');
    assert.equal(await p.inputValue('[data-work-field="supplies.0.price"]'),'');
    assert.deepEqual(errors,[]);
    console.log('PASS workshop');
  }finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
