// Optional integration test. Requires playwright-core and local Chrome.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const {mkdtempSync}=require('node:fs');
const output=mkdtempSync(resolve(require('node:os').tmpdir(),'pattern-'));
console.log('Test output',output);
(async()=>{
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
const p=await browser.newPage({viewport:{width:1512,height:960}});p.setDefaultTimeout(4500);
const errors=[];p.on('pageerror',e=>{console.log(e.stack);errors.push(e.message)});
await p.goto(pathToFileURL(resolve(__dirname,'../index.html')).href);
const click=s=>p.click(s),field=k=>'[data-k="'+k+'"]',fill=(k,v)=>p.fill(field(k),String(v)),wait=()=>p.waitForTimeout(270);
await p.evaluate(()=>{window.print=()=>window.dispatchEvent(new Event('afterprint'))});
const type=t=>click('[data-type="'+t+'"]'),mode=m=>click('[data-mode-key="'+m+'"]');
const step=i=>click('#steps [data-step="'+i+'"]'),view=v=>click('button[data-view="'+v+'"]');
const check=async(name,tag='polygon')=>{
 await step(2);await wait();
 const info=await p.innerText('#packStats');console.log(name,info.replaceAll('\n',' '));
 assert(!info.includes('NaN'));assert(await p.locator('#packSvg .patternGuide .netPattern '+tag).count());assert(await p.locator('#packSvg > svg .netPattern '+tag).count());
 await p.locator('#packSvg').screenshot({path:resolve(output,name+'.png')});
 for(const i of [3,4,5])await step(i);
 assert.match(await p.locator('[data-o=plain]').first().textContent(),/¥[1-9]/);
 await view('cut');await wait();assert(await p.locator('#cutOut .patternGuide').count());
 await p.locator('[data-act=print-cut]:visible').first().click();
 await wait();assert(await p.locator('#print .netPattern').count());
 await view('price');await step(1)
};
await fill('pricing.orderQty',30);await type('irregular');await check('profileTest');await mode('chair');await check('chairTest');await mode('irregular');await check('teeTest');await mode('custom');
await click('#presetDraw');await click('[data-preset="六边形"]');await check('hexTest');
await click('#canvasTop [data-line="0"] text');await p.selectOption('#bendType','arc');await click('#okDraw');await check('arcTest');
await step(2);await p.locator('details:has(#pieces) > summary').click();
const weight=()=>p.locator('#packStats b').last().textContent();
const before=await weight();await fill('pieces.0.seam',1.25);await wait();assert.equal(await weight(),before);
await click('[data-act=menu-print]');const down=p.waitForEvent('download');await click('[data-act=xlsx]');await (await down).saveAs(resolve(output,'flow.xlsx'));
await click('[data-act=menu-print]');await click('[data-act=print-cost]');await wait();
assert(await p.locator('#print .netPattern polygon').count());
await click('[data-act=menu-print]');await click('[data-act=print-material]');await wait();
assert.match(await p.textContent('#print'),/配 料 单/);
await p.reload();await wait();await step(2);assert.equal(await weight(),before);await step(1);await type('round');await check('roundTest','ellipse');await fill('product.params.round.D',200);await wait();await check('splitTest','ellipse');
assert.deepEqual(errors,[]);console.log('PASS')
}finally{await browser.close()}})()
