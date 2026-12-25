const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
 const p=await browser.newPage({viewport:{width:844,height:390},hasTouch:true});
 p.setDefaultTimeout(5000);
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.goto(process.argv[2]||require('node:url').pathToFileURL(require('node:path').resolve('index.html')).href);
 const click=s=>p.locator(s).first().evaluate(b=>b.click());
 await click('[data-type="irregular"]');await click('[data-mode-key="irregular"]');
 await click('#teeTurns [data-turn="1"]');
 assert.equal(await p.$eval('#schemSvg',el=>el.angle),Math.PI/2);
 await click('[data-mode-key="custom"]');await click('#presetDraw');await click('[data-preset="六边形"]');
 await click('#expandDraw');await p.waitForTimeout(350);
 const session=await p.context().newCDPSession(p);
 async function drag(selector,dx){
 const b=await p.locator(selector).first().boundingBox();
 const x=b.x+b.width/2,y=b.y+b.height/2;
 for(const [type,touchPoints] of [['touchStart',[{x,y}]],['touchMove',[{x:x+dx,y}]],['touchEnd',[]]])
 await session.send('Input.dispatchTouchEvent',{type,touchPoints});
 await p.waitForTimeout(150);
 }
 const stats=()=>p.textContent('#drawStats'),before=await stats();
 await drag('[data-spin]',60);
 assert.notEqual(await p.textContent('#planAngle'),'0°');
 assert.equal(await stats(),before);
 await click('#fitDraw');assert.equal(await p.textContent('#planAngle'),'0°');
 await click('#turnRight');assert.equal(await p.textContent('#planAngle'),'90°');
 await drag('#canvasTop [data-node="0"]',25);
 assert.notEqual(await stats(),before);
 await p.tap('#canvasTop [data-line="0"] text');await p.selectOption('#bendType','arc');await click('#okDraw');
 const arc=await stats();await drag('#canvasTop [data-bend="0"]',-25);assert.notEqual(await stats(),arc);
 await click('#expandDraw');await click('#steps [data-step="2"]');await click('#packSvg > .openPlan');
 assert(await p.isVisible('dialog.planViewer svg'));assert.deepEqual(errors,[]);
 console.log('PASS rotation');
 }finally{await browser.close();}
})();
