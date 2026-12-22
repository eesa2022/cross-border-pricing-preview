// Independent browser profile. Optional URL for checking a published preview.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const url=process.argv[2]||pathToFileURL(require('node:path').resolve(__dirname,'../index.html')).href;
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const p=await browser.newPage(),errors=[];
    p.on('pageerror',x=>errors.push(x.message));
    p.on('dialog',x=>x.accept());
    await p.route('https://**',r=>r.request().url().startsWith('https://eesa2022.github.io/')?r.continue():r.abort());
    await p.goto(url,{timeout:45000});
    p.setDefaultTimeout(4500);
    const edit=async (k,v)=>{
      await p.evaluate(([k,v])=>{
        const input=document.querySelector('[data-k="'+k+'"]');
        input.value=v;input.dispatchEvent(new Event('input',{bubbles:true}));
      },[k,v]);
      await p.waitForTimeout(230);
    };
    const read=s=>p.locator(s).first().textContent();
    const seam=()=>read('[data-o=seamM]');
    await p.click('[data-type=square]');
    await p.click('[data-seg="product.params.square.mode"] [data-v=flat]');
    await edit('product.params.square.L',100);
    await edit('pricing.orderQty',10);
    assert.equal(await read('#pieces [data-o^="cut-"]'),'108 × 108');
    assert.equal(await seam(),'4.00');
    // 10 件交付，2% 备品取整为 11 件。每层头尾共 4 cm。
    await edit('cut.bedM',1.5);
    assert.match(await read('#packStats'),/1\.232 米/);
    await edit('cut.qty',3);
    assert.match(await read('#packStats'),/1\.232 米/);
    await edit('pricing.usageBasis','nest');
    assert.match(await read('#packStats'),/1\.080 米/);
    await edit('product.params.square.L',200);
    assert.equal(await seam(),'10.08'); // 8 m 折边 + 2.08 m 拼缝
    await edit('packaging.carton.maxKg',0.1);
    assert.match(await read('#quoteBlock'),/装箱不可行/);
    assert.equal(await read('[data-o=plain]'),'待核对');
    await edit('packaging.carton.maxKg',25);
    assert.match(await read('[data-o=plain]'),/¥/);
    await edit('product.params.square.L',100);
    await p.waitForTimeout(550);
    const legacy=await p.evaluate(()=>JSON.parse(localStorage['cbp2.current']));
    delete legacy.pricing.usageBasis;
    Object.assign(legacy.pieces[0],{l:100,w:100,seam:1,flat:false});
    const old=await browser.newPage();
    await old.addInitScript(st=>localStorage.setItem('cbp2.current',JSON.stringify(st)),legacy);
    await old.route('https://**',r=>r.request().url().startsWith('https://eesa2022.github.io/')?r.continue():r.abort());
    old.on('dialog',x=>x.accept());
    await old.goto(url,{timeout:45000});
    assert.equal(await old.inputValue('[data-k="pricing.usageBasis"]'),'nest');
    assert.ok(await old.isVisible('#legacyNote'));
    await old.click('[data-act=rule-upgrade]',{timeout:4500});
    assert.equal(await old.textContent('#pieces [data-o^="cut-"]'),'108 × 108');
    assert.deepEqual(errors,[]);
    console.log('PASS costing',url);
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
