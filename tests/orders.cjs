// 生产货单 P1 回归：货单与方案一致性、旧样复用、辅料工序合并、改版、多标签页
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const page0=pathToFileURL(path.resolve(__dirname,'../index.html')).href;
const RECT={no:'001',name:'测试罩',qty:'100',unit:'件',color:'黑色',mark:'M',qc:'查线',L:'100',W:'80',H:'60'};
const PANEL={name:'补片',l:'20',w:'12',qty:'4'};

const cases={
  async '删除最后一项后不再计费，成本和版本记录正确'(h){
    await h.order(RECT);
    for(const k of ['supplies','jobs']){
      await h.act('add.'+k);
      await h.row(k,0,{name:k==='jobs'?'附加工时':'橡胶脚垫',qty:'4',price:'2',...(k==='jobs'?{}:{unit:'个'})});
    }
    await h.build();await h.open();await h.fill('resolution','核实');await h.act('freeze');
    await h.act('revise');await h.open();
    await h.act('del.supplies.0');await h.act('del.jobs.0');
    await h.build();await h.open();
    const approval=await h.text('#approval');
    assert.match(approval,/删除 辅料 橡胶脚垫/);
    assert.match(approval,/删除 工序 附加工时/);
    await h.act('freeze');
    const [now,old]=await h.versions();
    for(const [group,name] of [['accessories','橡胶脚垫'],['processes','附加工时']]){
      assert.ok(old.st[group].some(x=>x.name===name&&x.on));
      assert.ok(!now.st[group].some(x=>x.name===name&&x.on));
    }
    assert.ok(old.cost-now.cost>=1599.99);
    await h.act('materials');await h.page.waitForTimeout(160);
    assert.ok(!(await h.text('#print')).includes('橡胶脚垫'));
    await h.act('process');await h.page.waitForTimeout(160);
    assert.ok(!(await h.text('#print')).includes('附加工时'));
  },
  async '辅料用量与工价冲突分别核对，保留改价和差异'(h){
    await h.order(RECT);await h.act('add.supplies');
    await h.row('supplies',0,{name:'橡胶脚垫',unit:'个',qty:'4',price:'2'});
    await h.act('add.jobs');await h.row('jobs',0,{name:'附加工时',qty:'4',price:'2'});
    await h.build();await h.open();await h.fill('resolution','核实');await h.act('freeze');
    await h.act('revise');const st=await h.scheme();
    await h.page.click('[data-step="3"]');
    await h.price('accessories.'+st.accessories.findIndex(x=>x.name==='橡胶脚垫')+'.usage',8);
    await h.price('processes.'+st.processes.findIndex(x=>x.name==='附加工时')+'.rate',3);
    await h.open();await h.fill('resolution','复核');await h.act('freeze');
    assert.equal((await h.versions()).length,1);
    await h.act('use.order.supplies-0');await h.act('use.plan.jobs-0');
    assert.match(await h.text('#approval'),/修改 工序 附加工时/);
    await h.act('freeze');const [v]=await h.versions();
    assert.equal(v.order.jobs[0].price,'3');
    assert.equal(v.st.accessories.find(a=>a.name==='橡胶脚垫').usage,4);
  },
  async '核价页改尺寸或换款式后不能确认，可逐项选择'(h){
    await h.order(RECT);await h.build();
    await h.price('product.params.rect.L',200);await h.open();
    assert.match(await h.text('#approval'),/长 \/ 深：货单 100 · 方案 200/);
    await h.act('freeze');assert.equal((await h.versions()).length,0);
    await h.act('use.order.L');
    assert.equal((await h.scheme()).product.params.rect.L,100);
    await h.price('product.params.rect.L',150);await h.open();
    await h.act('use.plan.L');
    assert.equal(await h.value('L'),'150');
    assert.match(await h.text('#approval'),/固定用量辅料未随尺寸变化：插扣/);
    await h.fill('resolution','用量已核对');await h.act('freeze');
    const [v]=await h.versions();
    assert.equal(+v.order.L,v.st.product.params.rect.L);
    assert.match(v.order.log[0],/货单 100，按方案 150/);
    await h.page.evaluate(()=>document.querySelector('[data-type="round"]').click());
    await h.open();await h.act('freeze');
    assert.equal((await h.versions()).length,1);
    assert.match(await h.text('#approval'),/款式：货单 长方形罩子 · 方案 圆形罩子/);
    await h.act('use.order.type');
    const st=await h.scheme();
    assert.equal(st.product.type,'rect');assert.equal(st.product.params.rect.L,150);
  },
  async '复用旧样带入新单尺寸、颜色、主料，没填的必须确认'(h){
    await h.order(RECT);await h.panel(PANEL);await h.build();
    // 手改过的模板裁片，换尺寸后不能沿用旧尺寸
    await h.page.evaluate(()=>{const e=document.querySelector('[data-k="pieces.0.l"]');e.value=111;e.dispatchEvent(new Event('input',{bubbles:true}));});
    await h.open();await h.act('freeze');assert.equal((await h.versions()).length,1);
    await h.act('new');
    await h.order({...RECT,no:'002',color:'红色',fabric:'600D 牛津布 PU 涂层',L:'200',W:'150',H:''});
    await h.page.selectOption('#workSource','0');await h.build();
    let st=await h.scheme();const f=st.fabrics[0];
    assert.deepEqual([st.product.params.rect.L,st.product.params.rect.W,f.color,f.name,f.price,f.gsm],[200,150,'红色','600D 牛津布 PU 涂层',13.5,230]);
    assert.deepEqual([st.pieces[0].l,st.pieces[0].w],[200,150]);
    await h.open();const box=await h.text('#approval');
    assert.match(box,/高 \/ 厚：货单 未填 · 方案 60/);
    assert.match(box,/手改过的模板裁片已重新生成：顶面/);
    assert.match(box,/方案保留的附加裁片：补片/);
    await h.fill('resolution','已核对');await h.act('freeze');assert.equal((await h.versions()).length,1);
    await h.act('use.plan.H');await h.act('freeze');
    const [v]=await h.versions();
    assert.equal(v.order.no,'002');assert.equal(v.order.H,'60');
    await h.act('process');await h.page.waitForTimeout(150);
    const sheet=await h.text('#print');
    assert.ok(sheet.includes('红色')&&!sheet.includes('黑色'));
  },
  async '面料库没有的主料要提示核实'(h){
    await h.order({...RECT,fabric:'1680D 加厚牛津布'});await h.build();await h.open();
    assert.match(await h.text('#approval'),/面料库没有「1680D 加厚牛津布」/);
    await h.act('freeze');assert.equal((await h.versions()).length,0);
    await h.fill('resolution','已改单价');await h.act('freeze');assert.equal((await h.versions()).length,1);
  },
  async '包边条随尺寸计算'(h){
    await h.order({...RECT,L:'300',W:'200'});await h.build();
    const st=await h.scheme();
    const use=await h.page.evaluate(s=>Pricing.accessoryRows(s.accessories,Templates.generate('rect',s.product.params.rect).hints)[0].usage,st);
    assert.equal(use,10.5);
  },
  async '只列一道工序时保留其余工序，同类不重复计价'(h){
    await h.order(RECT);
    await h.act('add.jobs');await h.row('jobs',0,{name:'印 Logo',qty:'1',price:'1.5'});
    await h.act('add.jobs');await h.row('jobs',1,{name:'平车缝合',qty:'1',price:'5'});
    await h.act('add.supplies');await h.row('supplies',0,{name:'包边条',unit:'米',qty:'4'});
    await h.build();const st=await h.scheme();
    const on=st.processes.filter(p=>p.on).map(p=>p.name);
    for(const n of ['印 Logo','平车缝合','下料 / 裁剪费','剪线 / 质检 / 整烫'])assert.ok(on.includes(n),n);
    assert.ok(!on.includes('车缝人工')&&!on.includes('印花 / 刺绣 / Logo'));
    const a=st.accessories.find(x=>x.name==='包边条');
    assert.deepEqual([a.usage,a.autoOn,a.price,a.weight],[4,false,.25,4]);
    assert.ok(st.accessories.find(x=>x.name==='插扣 / 扣子').on);
    await h.open();assert.match(await h.text('#approval'),/方案保留的工序：.*裁剪费/);
    await h.act('freeze');assert.equal((await h.versions()).length,0);
  },
  async '改版改数量、加部件都保留已调整的内容'(h){
    await h.order(RECT);await h.panel(PANEL);await h.build();
    await h.price('pricing.profitValue',50);await h.price('fabrics.0.price',20);
    await h.open();await h.act('freeze');assert.equal((await h.versions()).length,1);
    await h.act('revise');await h.open();
    await h.fill('qty','200');await h.act('freeze');
    let [v]=await h.versions();
    assert.deepEqual([v.order.qty,v.st.pricing.orderQty,v.st.pricing.profitValue,v.st.fabrics[0].price],['200',200,50,20]);
    await h.act('revise');await h.open();
    await h.fill('panels.0.qty','6');
    assert.equal(await h.page.inputValue('#workSource').catch(()=>''),'current');
    await h.build();const st=await h.scheme();
    assert.deepEqual(st.pieces.filter(p=>p.name==='补片').map(p=>p.qty),[6]);
    assert.deepEqual([st.pricing.profitValue,st.fabrics[0].price],[50,20]);
    await h.price('pieces.'+st.pieces.findIndex(p=>p.name==='补片')+'.qty',9);await h.open();
    assert.match(await h.text('#approval'),/附加裁片 补片：货单 20×12×6 · 方案 20×12×9/);
    await h.act('use.plan.panels-0');assert.equal(await h.value('panels.0.qty'),'9');
    // 货单删掉附加裁片后重新生成，方案里也去掉
    await h.act('del.panels.0');await h.build();
    assert.ok(!(await h.scheme()).pieces.some(p=>p.name==='补片'));
  },
  async '两个标签页不互相覆盖版本和质检记录'(h){
    const other=await h.tab();await other.click('nav [data-view="work"]');
    await h.order(RECT);await h.build();await h.open();await h.act('freeze');
    await h.fill('actual.inspector','甲');
    await other.fill('[data-work-field="no"]','B');
    assert.equal((await h.versions()).length,1);
    await other.waitForSelector('#workVersion');
    await other.fill('[data-work-field="actual.passed"]','100');
    await h.fill('actual.defects','0');
    const db=await h.db(),rec=db.records[db.versions[0].id];
    assert.deepEqual([rec.inspector,rec.passed,rec.defects],['甲','100','0']);
  }
};

(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  const names=Object.keys(cases);let next=0;
  const worker=async()=>{
    while(next<names.length){
      const name=names[next++],ctx=await browser.newContext(),errors=[];
      const tab=async()=>{
        const p=await ctx.newPage();p.setDefaultTimeout(5000);
        p.on('dialog',x=>x.accept());p.on('pageerror',x=>errors.push(x.message));
        await p.route('https://**',r=>r.abort());await p.goto(page0);
        await p.evaluate(()=>{window.print=()=>window.dispatchEvent(new Event('afterprint'));});
        return p;
      };
      try{
        const page=await tab();
        const h={page,tab,
          open:()=>page.click('nav [data-view="work"]'),
          act:k=>page.click('[data-work="'+k+'"]'),
          build:()=>page.click('[data-work="build"]'),
          fill:(k,v)=>page.fill('[data-work-field="'+k+'"]',v),
          value:k=>page.inputValue('[data-work-field="'+k+'"]'),
          text:async s=>(await page.textContent(s)).replace(/\s+/g,' ').trim(),
          db:()=>page.evaluate(()=>JSON.parse(localStorage['cbp2.orders.v1']||'{"versions":[]}')),
          versions:async()=>(await h.db()).versions,
          scheme:async()=>{await page.waitForTimeout(550);return page.evaluate(()=>JSON.parse(localStorage['cbp2.current']));},
          price:async(k,v)=>{
            await page.evaluate(([k,v])=>{const e=document.querySelector('[data-k="'+k+'"]');e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));},[k,v]);
            await page.waitForTimeout(200);
          },
          row:async(g,i,o)=>{for(const [k,v] of Object.entries(o))await h.fill(`${g}.${i}.${k}`,v);},
          panel:async o=>{await h.act('add.panels');await h.row('panels',0,o);},
          order:async o=>{await h.open();await page.selectOption('[data-work-field=type]','rect');for(const [k,v] of Object.entries(o))await h.fill(k,v);}
        };
        await cases[name](h);
        assert.deepEqual(errors,[]);
        console.log('ok   '+name);
      }catch(err){process.exitCode=1;console.error('FAIL '+name+'\n'+(err.stack||err)+(errors.length?'\n页面报错：'+errors.join(' | '):''));}
      await ctx.close();
    }
  };
  try{await Promise.all([worker(),worker(),worker()]);}finally{await browser.close();}
  if(!process.exitCode)console.log('PASS orders');
})();
