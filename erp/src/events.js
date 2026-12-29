'use strict';
/* ============ 事件 ============ */
const val=(k)=>{const el=$('#m_'+k);return el?el.value:'';};
const run=(f)=>(id)=>{f(id);render();};
const myOpt=()=>myCusts().map((c)=>[c.id,c.name]);
const A={
  go(v){VIEW=v;OPEN=null;MODAL=null;render();window.scrollTo(0,0);},
  goClose(v){OPEN=null;VIEW=allowed(v)?v:VIEW;render();},goLot(){OPEN=null;TAB.prd='lot';VIEW=allowed('production')?'production':VIEW;render();},
  tab(x){const i=x.indexOf(':');TAB[x.slice(0,i)]=x.slice(i+1);render();},
  openOrder(id){OPEN=id;MODAL=null;render();},closeDrawer(){OPEN=null;render();},closeModal(){MODAL=null;render();},
  okModal(){const m=MODAL,v=Object.fromEntries((m.keys||[]).map((k)=>[k,val(k)]));MODAL=null;/* 没通过校验就保留填写的内容 */if(m.ok(v)===false&&!MODAL)ask(m.title,m.fields.map((f)=>({...f,v:v[f.k]})),m.ok,m.body);else render();},
  switchTo(id){ME=id;QF=null;const u=user(id);log('切换岗位','演示切换为 '+ROLE[u.role]+' '+u.name);if(!allowed(VIEW)&&!OPEN)VIEW='home';render();toast('已切换为「'+ROLE[u.role]+' '+u.name+'」，现在可以操作这一步');},
  reset(){ask('重置演示数据',[],()=>{seed();VIEW='home';OPEN=null;QF=null;},'<p>你在演示里做的操作会清空，恢复到初始示例。</p>');},
  print(){window.print();},copyModal(){copy($('#doc').innerText);},
  copyDiag(){copy('经营诊断 '+today()+'\n'+issues().map((i,n)=>`${n+1}. [${['','提示','一般','严重'][i.lv]}·${i.area}] ${i.title}\n   依据：${i.detail}\n   建议：${i.act}（${ROLE[i.role]}）`).join('\n'));},
  fixNew:run(fixNew),payerOk:run((n)=>{DB.receipts.find((r)=>r.no===n).seen=true;log('核实','代付关系已核实 '+n);toast('已标记核实');}),chatOk:run((id)=>{DB.customers.forEach((c)=>c.follows.forEach((f)=>{if(f.id===id)f.done=true;}));log('核实','沟通风险已核实');toast('已标记核实');}),
  /* 客户 */
  openCust(id){custCard(cust(id));},
  askCust(){ask('新建客户',[{k:'name',label:'客户名称',type:'text'},{k:'contact',label:'联系人',type:'text'},{k:'phone',label:'电话',type:'text'},{k:'city',label:'城市',type:'text'},...(role()==='sales'?[]:[{k:'owner',label:'负责业务',options:DB.users.filter((u)=>u.role==='sales').map((u)=>[u.id,u.name])}])],custSave,'<p class="small muted">保存时按名称和电话查重。</p>');},
  askImport(){ask('批量导入客户',[{k:'t',label:'每行一个：名称，联系人，电话，城市',area:7,ph:'无锡星辰家居，张经理，13900000001，无锡'}],(v)=>{let ok=0,bad=[];v.t.split(/\n+/).filter((x)=>x.trim()).forEach((l)=>{const [name,contact,phone,city]=l.split(/[,，\t]/).map((x)=>(x||'').trim());custSave({name,contact,phone,city})?ok++:bad.push(name);});toast('新建 '+ok+' 个'+(bad.length?'，疑似重复跳过：'+bad.join('、'):''));});},
  askFollow(id){ask('登记跟进 · '+esc(cust(id).name),[{k:'way',label:'方式',options:['微信','电话','拜访','平台消息']},{k:'next',label:'下次跟进',type:'date',v:D(7)},{k:'text',label:'内容（可直接粘贴聊天记录，系统会检查飞单风险词）',area:5}],(v)=>follow(id,v.way,v.text,v.next));},
  star:(id)=>{const c=cust(id);c.star=!c.star;custCard(c);},
  askLink(id){ask('添加平台链接',[{k:'n',label:'平台',options:['1688','阿里国际站','微信','WhatsApp','Facebook','独立站','其他']},{k:'u',label:'链接',type:'url',ph:'https://',wide:1}],(v)=>{if(!/^https?:\/\//i.test(v.u))return toast('链接要以 http:// 或 https:// 开头');cust(id).links.push(v);toast('已保存链接');});},
  askCredit(id){const c=cust(id);ask('信用额度 · '+esc(c.name),[{k:'credit',label:'额度 ¥（0 = 款到发货）',v:c.credit},{k:'term',label:'账期 天',v:c.term}],(v)=>{if(!guard('cfg'))return;c.credit=Math.max(0,+v.credit||0);c.term=Math.max(0,+v.term||0);log('信用',c.name+' 额度调整为 '+cny(c.credit)+'，账期 '+c.term+' 天');});},
  claimCust:run((id)=>{const c=cust(id);if(role()!=='sales'||lastTouch(c)<=c.protectDays)return;log('认领','从公海认领 '+c.name+'（原 '+nm(c.owner)+'）');c.owner=ME;follow(id,'平台消息','从公海认领客户',D(1));}),
  /* 报价 */
  saveQuote(){const q=saveQuote(QF);if(q){QF.found=null;render();}},
  askParse(){ask('粘贴客户消息',[{k:'t',label:'微信、旺旺、邮件里的需求原文',area:5,v:'鹿鸣户外要长方形桌罩 200×120×75，420D，300个，2月25号前要'}],(v)=>{const r=parseMsg(v.t);if(!r.found.length)return toast('没有识别到尺寸、数量等信息');const found=r.found;delete r.found;QF={...QF,...r,found};},'<p class="small muted">按规则识别款式、尺寸、数量、面料、客户和交期。图片识别用「完整核价软件」里的批量识别。</p>');},
  pwImport,
  askConvert(id){const q=DB.quotes.find((x)=>x.id===id),E=engine(q),day=E.procCost?schedule(E.procCost*q.qty/DB.cfg.wage).free:D(2),spot=q.snap&&q.snap.spot;ask('报价 '+q.no+' 转订单',[{k:'due',label:'交期',type:'date',v:plus(day,3)},{k:'dep',label:'定金比例 %',v:30},...(spot?[]:[{k:'sample',label:'需要先打样吗',options:['不需要','需要打样确认']}]),{k:'cur',label:'结算币种',options:['CNY','USD']},{k:'fx',label:'美元汇率',v:7.1}],(v)=>{const o=convert(id,v.due||plus(day,3),Math.max(0,Math.min(100,+v.dep||0)),{sample:v.sample==='需要打样确认',cur:v.cur,fx:v.cur==='USD'?v.fx:1});if(o){VIEW='orders';OPEN=o.id;if(o.due<day)toast('已转订单，但交期早于最快可出货日 '+day+'，请尽快安排插单或委外');}},`<p>${esc(cust(q.custId).name)} · ${esc(specOf(q))} × ${q.qty} 件 · 含税单价 ${cny(q.price)} · 金额 <b>${cny(q.price*q.qty)}</b></p><p class="muted small">按现有排产，最快 <b>${day}</b> 可出货。价格、用料清单和装箱数直接带入订单，同时生成合同。</p>`);},
  /* 订单 */
  sampleSend:run(sampleSend),askSample(id){ask('客户对样品的反馈',[{k:'r',label:'结果',options:['确认，可以做大货','需要修改']},{k:'n',label:'确认人或修改要求',type:'text',wide:1}],(v)=>sampleOk(id,v.r[0]==='确',v.n));},
  askCash(id){const o=order(id),dep=o.stage==='deposit';ask(o.no+' 确认'+(dep?'定金':'尾款')+'到账',[{k:'amt',label:'到账金额 ¥',v:r2(dep?o.amount*o.depositPct/100:o.amount-o.received)},{k:'payer',label:'付款户名',type:'text',v:cust(o.custId).name}],(v)=>cashIn(id,v.amt,dep?'定金':'尾款',v.payer),'<p class="muted small">请核对银行流水后确认。付款户名和客户不一致时照常入账，但会进入诊断待核实。</p>');},
  ctOk:run((id)=>ctOk(id,true)),askCtNo(id){ask('驳回 · '+order(id).contractNo,[{k:'w',label:'驳回原因',type:'text',wide:1}],(v)=>{if(!v.w.trim()){toast('请填写驳回原因');return false;}ctOk(id,false,v.w.trim());});},
  askCt(id){const o=order(id),first=o.stage==='contract';ask((first?'修改合同 · ':'变更合同 · ')+o.contractNo,[{k:'price',label:'含税单价 ¥',v:o.price},{k:'due',label:'交期',type:'date',v:o.due},{k:'dep',label:'定金比例 %',v:o.depositPct},...(first?[]:[{k:'why',label:'变更原因',type:'text',wide:1}])],(v)=>ctEdit(id,v),`<p class="small muted">${first?'保存后重新提交审批。':'数量和产品涉及用料，需要作废后重新报价。变更审批通过后合同升一版。'}</p>`);},
  askAsg(id){const o=order(id);ask('改派负责人 · '+o.no,Object.entries(ASG).map(([r,n])=>({k:r,label:n,v:o.asg[r],options:onDuty(r).map((u)=>[u.id,u.name+'（在手 '+openWork(u).length+'）'])})),(v)=>asgSet(id,v),'<p class="small muted">改派后，原负责人看不到这张订单。</p>');},
  askStep(x){const [id,i]=x.split('|'),w=DB.wos.find((y)=>y.id===id),o=order(w.orderId),s=w.steps[i],mx=stepMax(w,+i,o.qty);ask('报工 · '+esc(s.name),[{k:'q',label:'完成件数（最多 '+mx+'）',v:mx},{k:'w',label:'班组',v:teamOf(s.name),options:DB.staff.filter((t)=>t.share).map((t)=>[t.id,t.name])}],(v)=>stepDo(id,i,v.q,v.w));},stepAll:run((id)=>stepDo(id,'all')),
  pickDo:run(pickDo),askCheck(id){ask('发货复核 · '+order(id).no,[{k:'q',label:'实际点数 件'}],(v)=>checkDo(id,v.q),'<p class="small muted">请重新点数后填写。系统不显示应发数量，数量不符会退回重拣。</p>');},
  askPack(id){const o=order(id);ask('打包 · '+o.no,[{k:'n',label:'实际箱数',v:o.cartons},{k:'kg',label:'总重量 公斤'}],(v)=>{packDo(id,v.n,v.kg);return !!(o.pack&&o.pack.status==='已打包');},`<p>核价时计算每箱 ${o.perCtn} 件，共 ${o.cartons} 箱。</p>`);},
  /* 档案 */
  askSup(id){const s=DB.suppliers.find((x)=>x.name===id)||{};ask(id?'修改供应商 · '+esc(id):'新增供应商',[...(id?[]:[{k:'name',label:'名称',type:'text'}]),{k:'type',label:'类型',v:s.type,options:[...new Set(['面料','辅料','包材','加工厂',...DB.suppliers.map((x)=>x.type)])]},{k:'contact',label:'联系人和电话',type:'text',v:s.contact},{k:'terms',label:'结算方式',type:'text',v:s.terms||'月结 30 天'},{k:'rate',label:'开票税率',v:String(s.rate??13),options:[['13','13% 专票'],['3','3% 专票'],['1','1% 专票'],['0','不能开专票']]},{k:'lead',label:'交货天数',v:s.lead??7},{k:'daily',label:'日产件数（加工厂填）',v:s.daily}],(v)=>supSave(id,{...v,name:id||v.name})||false);},
  askMat(id){const m=id?mat(id):{};ask(id?'修改物料 · '+esc(m.name):'新增物料',[{k:'name',label:'名称',type:'text',v:m.name},{k:'kind',label:'类别',options:id?[m.kind]:['面料','辅料','包材']},{k:'unit',label:'单位',options:id?[m.unit]:['米','个','套','条','公斤','卷']},{k:'price',label:'参考单价 ¥（不含税）',v:id?r4(m.price):''},{k:'sup',label:'默认供应商',v:m.supplier,options:DB.suppliers.filter((s)=>s.type!=='加工厂').map((s)=>s.name)},{k:'safety',label:'安全库存',v:m.safety??0},{k:'pack',label:'起订倍数（按卷、按包）',v:m.pack||1},{k:'width',label:'门幅 cm（面料）',v:m.width},{k:'gsm',label:'克重 g/㎡（面料）',v:m.gsm}],(v)=>matSave(id,v)||false);},
  askProd(id){const p=DB.prods.find((x)=>x.id===id)||{bom:[],procs:[]},ms=[['','不选'],...DB.mats.filter((m)=>m.kind!=='成品').map((m)=>[m.id,m.name+'（'+m.unit+'）'])];ask(id?'修改产品 · '+esc(p.name):'新增产品',[{k:'name',label:'产品名称',type:'text',v:p.name,wide:1},{k:'profit',label:'利润加成 %',v:p.profit??35},{k:'perCtn',label:'每箱件数',v:p.perCtn??20},...Array.from({length:Math.min(8,Math.max(4,p.bom.length+1))},(_,i)=>{const x=p.bom[i]||{};return [{k:'m'+i,label:'物料 '+(i+1),options:ms,v:x.mat||''},{k:'q'+i,label:'单件用量',v:x.per??''}];}).flat(),{k:'procs',label:'工序和工价，每行一道',area:4,v:p.procs.map((x)=>x.join(' ')).join('\n'),ph:'裁剪 1.2\n车缝 5.6\n整理包装 1.2'}],(v)=>prodSave(id,v)||false);},
  askProdQ(id){const p=DB.prods.find((x)=>x.id===id);ask('报价 · '+esc(p.name),[{k:'c',label:'客户',options:myOpt()},{k:'s',label:'店铺',options:DB.stores.map((s)=>[s.id,s.name])},{k:'q',label:'数量',v:200},{k:'p',label:'利润加成 %',v:p.profit}],(v)=>{const q=prodQuote(id,v);if(!q)return false;VIEW='quotes';});},
  askUser(){ask('新增员工并开账号',[{k:'name',label:'姓名',type:'text'},{k:'acc',label:'登录账号（英文或数字）',type:'text'},{k:'role',label:'岗位',options:Object.entries(ROLE).filter(([k])=>k!=='boss')},{k:'base',label:'底薪 ¥',v:5000}],(v)=>{const c=userNew(v);if(!c)return false;tmpShow(clean(v.name),c);});},
  userReset(id){const c=userReset(id);if(c)tmpShow(user(id).name,c);},userOff:run(userOff),
  askEnt(id){const e=id?entity(id):{};ask(id?'修改主体':'新增主体',[{k:'name',label:'公司全称',type:'text',v:e.name,wide:1},{k:'tax',label:'纳税人类型',options:['小规模纳税人','一般纳税人'],v:e.tax},{k:'code',label:'统一社会信用代码',type:'text',v:e.code},{k:'bank',label:'开户行及账号',type:'text',v:e.bank,wide:1},{k:'addr',label:'注册地址',type:'text',v:e.addr,wide:1}],(v)=>entSave(id,v)||false);},
  creditPass:run(creditPass),askVoid(id){ask('作废 '+order(id).no,[{k:'r',label:'作废原因',type:'text',wide:1}],(v)=>voidOrder(id,v.r),'<p>作废后不能恢复。占用的库存会释放，未审批的采购单一起作废，已收款转财务退款。</p>');},
  askQc(id){const o=order(id);ask(o.no+' 质检',[{k:'d',label:'不合格件数（共 '+o.qty+' 件）',v:0}],(v)=>qcDo(id,v.d),'<p class="muted small">填 0 表示全部合格。有不合格会退回返工。</p>');},
  askShip(id){const o=order(id);ask(o.no+' 装箱发货',[{k:'c',label:'承运商',options:['德邦物流','顺丰速运','中通快运','安能物流']},{k:'f',label:'运费 ¥',v:Math.round(o.cartons*14)}],(v)=>ship(id,v.c,v.f),`<p>${o.qty} 件，每箱 ${o.perCtn} 件，共 <b>${o.cartons}</b> 箱。</p>`);},
  askInvoice(id){const o=order(id);ask(o.no+' 开票',[{k:'k',label:'发票类型',options:entity(o.entityId).tax==='一般纳税人'?['专票','普票','不开票']:['普票','不开票']}],(v)=>invoice(id,v.k),`<p>开票主体：${entity(o.entityId).name}（${entity(o.entityId).tax}） · 价税合计 ${cny(o.amount)}，税额 ${cny(o.amount-netOf(o))}</p>`);},
  closeOrder:run(closeOrder),cutSheet(id){cutSheet(order(id));},
  askAfter(id){ask('登记售后 · '+order(id).no,[{k:'t',label:'处理方式',options:['部分退款','退货退款']},{k:'a',label:'退款金额 ¥'},{k:'d',label:'责任方',options:['生产','质检','物流','供应商','客户原因']},{k:'r',label:'原因',type:'text',wide:1}],(v)=>afterNew(id,v.t,v.a,v.d,v.r));},afterOk:run(afterOk),afterPay:run(afterPay),
  /* 采购、委外、验布 */
  poSubmit:run(poSubmit),poApprove:run(poApprove),poPay:run(poPay),
  askRecv(id){const p=DB.pos.find((x)=>x.id===id);ask(p.no+' 收货',p.lines.map((l,i)=>({k:'l'+i,label:mat(l.mat).name+'（未到 '+r2(l.qty-(l.recv||0))+mat(l.mat).unit+'）',v:r2(l.qty-(l.recv||0))})),(v)=>poReceive(id,p.lines.map((l,i)=>v['l'+i])),'<p class="muted small">按实际到货数填写，可以分批收。面料入库后先锁定，质检验布合格才能领用。</p>');},
  askPo(id){const p=id&&DB.pos.find((x)=>x.id===id),L=p?p.lines:DB.mats.filter((m)=>m.kind!=='成品'&&free(m)<m.safety).slice(0,1).map((m)=>({mat:m.id,qty:Math.ceil((m.safety*2-free(m))/(m.pack||1))*(m.pack||1)})),n=Math.min(12,Math.max(4,L.length+1)),ms=[['','不选'],...DB.mats.filter((m)=>m.kind!=='成品').map((m)=>[m.id,m.name+'（可用 '+fmt(free(m),0)+m.unit+'）'])];
    ask(p?'修改采购单 '+p.no:'手工新建采购单',[{k:'sup',label:'供应商',v:p?p.supplier:L[0]&&mat(L[0].mat).supplier,options:DB.suppliers.filter((s)=>s.type!=='加工厂').map((s)=>s.name)},{k:'eta',label:'要求到货',type:'date',v:p?p.eta:''},{k:'why',label:'采购原因',type:'text',v:p?p.why||'':'安全库存补货',wide:1},...Array.from({length:n},(_,i)=>{const l=L[i]||{};return [{k:'m'+i,label:'物料 '+(i+1),options:ms,v:l.mat||''},{k:'q'+i,label:'数量',v:l.qty??''},{k:'p'+i,label:'含税单价 ¥',v:l.price??'',ph:'不填按参考价'}];}).flat()],(v)=>poSave(id,v)?true:false,p||!L.length?'':'<p class="small muted">已带出一种低于安全库存的物料，可以修改。</p>');},
  poCancel:run(poCancel),
  askBill(id){const d=id&&billDoc(id),S=[...new Set([...DB.suppliers.map((s)=>s.name)])],sup=d&&(d.factory||d.supplier),rate=d?d.rate||0:13;
    ask(d?'登记发票并匹配 · '+d.no:'登记供应商发票',[{k:'code',label:'发票号',type:'text'},{k:'date',label:'开票日期',type:'date',v:today()},{k:'sup',label:'供应商',options:d?[sup]:S,v:sup},{k:'ent',label:'发票抬头',options:DB.entities.map((e)=>[e.id,e.name+'（'+e.tax+'）']),v:defEnt(d)},{k:'type',label:'类型',options:['专票','普票','无票收据'],v:rate?'专票':'普票'},{k:'rate',label:'税率 %（专票填）',v:rate},{k:'amt',label:'价税合计 ¥',v:d?billDue(d):''}],(v)=>{const x=billNew(v);if(!x)return false;if(d)billMatch(x.id,d.id);return true;},d?`<p>系统应付 <b>${cny(billDue(d))}</b>${d.factory?'':'（采购 '+cny(d.amount)+'，入库 '+cny(d.recvAmt)+(d.retAmt?'，退货 '+cny(d.retAmt):'')+'）'}</p><p class="muted small">金额不一致会拦截付款，发票留在「进项发票」待处理。</p>`:'<p class="muted small">先登记，再在列表里匹配到采购单或委外单。</p>');},
  askBillMatch(id){const x=DB.bills.find((y)=>y.id===id),L=billable().filter((d)=>(d.factory||d.supplier)===x.sup);if(!L.length)return toast('「'+x.sup+'」没有待收票的单据');ask('匹配发票 '+x.code,[{k:'d',label:'对应单据',wide:1,options:L.map((d)=>[d.id,d.no+' 应付 '+cny(billDue(d))])}],(v)=>{billMatch(id,v.d);},`<p>${esc(x.sup)}，价税合计 ${cny(x.amt)}</p>`);},billVoid:run(billVoid),
  askBillIn(){ask('批量导入供应商发票',[{k:'t',label:'每行一张：发票号，供应商，价税合计，类型，税率，日期',area:7,ph:'24330001，吴江恒丰纺织，5200，专票，13，'+today()}],(v)=>billImport(v.t),'<p class="small muted">可以直接从 Excel 复制粘贴。供应商和金额唯一对应时自动匹配。</p>');},
  askLot(id){const l=DB.lots.find((x)=>x.id===id);ask('验布 · '+l.no,[{k:'m',label:'抽检米数',v:Math.min(100,l.qty)},{k:'p',label:'疵点分合计（四分制）',v:12},{k:'d',label:'色差 ΔE',v:.6}],(v)=>lotQc(id,v.m,v.p,v.d),`<p>${esc(mat(l.mat).name)} ${l.qty} 米</p><p class="muted small">每百米不超过 20 分且 ΔE 不超过 1 为合格。</p>`);},lotReturn:run(lotReturn),
  askOut(id){const w=DB.wos.find((x)=>x.id===id),o=order(w.orderId);ask('安排委外 · '+o.no,[{k:'f',label:'加工厂',options:DB.suppliers.filter((s)=>s.type==='加工厂').map((s)=>[s.name,s.name+'（日产约 '+s.daily+' 件）'])},{k:'p',label:'加工费 元/件',v:r2(o.est.proc*1.05)},{k:'l',label:'允许面料损耗 %',v:1}],(v)=>outNew(id,v.f,v.p,v.l),`<p>${esc(o.name)} × ${o.qty} 件${sees('buy')?'，自产人工成本约 '+cny(o.est.proc)+' / 件':''}</p>`);},
  askBack(id){const x=DB.outs.find((y)=>y.id===id),o=order(x.orderId),f=outFab(o),rest=x.qty-x.back;ask(x.no+' 登记回货',[{k:'q',label:'本次回货件数（还差 '+rest+'）',v:rest},{k:'l',label:'退回余料 米（回齐时填）',v:f?r2(Math.max(0,f.issued-outStd(x,o))):0}],(v)=>outBack(id,v.q,v.l),f?`<p class="muted small">发出面料 ${fmt(f.issued,1)} 米，标准用布 ${fmt(outStd(x,o),1)} 米。回齐时实际用布超出标准的部分自动扣款。</p>`:'');},outPay:run(outPay),
  woIssue(id){const w=DB.wos.find((x)=>x.id===id);woIssue(id);if(w.out&&w.status==='委外中')DB.outs.find((x)=>x.id===w.out.id).status='委外中';render();},woFinish:run(woFinish),
  /* 仓储 */
  askMove(x){const [id,k]=x.split('|'),m=mat(id);ask('调拨 · '+esc(m.name),[{k:'t',label:'目标库位',type:'text',ph:'如 A-05'},{k:'q',label:'数量（'+k+' 有 '+fmt(m.locs[k],1)+m.unit+'）',v:m.locs[k]}],(v)=>moveLoc(id,k,v.t,v.q));},
  askCount(){if(!guard('count.new'))return;const L=DB.mats.map((m)=>({mat:m.id,book:m.stock}));ask('盘点录入',L.map((l,i)=>({k:'c'+i,label:mat(l.mat).name+'（账面 '+fmt(l.book,1)+mat(l.mat).unit+'）',v:l.book})),(v)=>countNew(L.map((l,i)=>({...l,real:Math.max(0,+v['c'+i]||0)}))),'<p class="muted small">填实际数量。有差异会先送审，不会直接改库存。</p>');},countOk:run(countOk),
  askHold(id){const m=mat(id),h=DB.holds.find((x)=>x.mat===id&&x.owner===ME);ask('预留现货 · '+esc(m.name),[{k:'q',label:'预留件数（最多 '+fmt(sellable(m,ME),0)+'，填 0 取消）',v:h?h.qty:50}],(v)=>holdNew(id,v.q));},
  askSpot(id){const m=mat(id);ask('卖现货 · '+esc(m.name),[{k:'c',label:'客户',options:myOpt()},{k:'s',label:'店铺',options:DB.stores.map((s)=>[s.id,s.name])},{k:'q',label:'数量（可卖 '+fmt(sellable(m,ME),0)+'）',v:50},{k:'p',label:'含税单价 ¥',v:m.ask}],(v)=>{const q=spotQuote(id,v.c,v.s,v.q,v.p);if(q){VIEW='quotes';toast('已生成现货报价 '+q.no+'，转订单后跳过生产直接发货');}});},
  /* 财务 */
  askClaim(){ask('提交报销',[{k:'t',label:'类型',options:['差旅费','招待费','推广费','办公费','维修费','其他']},{k:'a',label:'金额 ¥'},{k:'b',label:'票据',options:['有发票','无发票']},{k:'n',label:'事由',type:'text',wide:1}],(v)=>claimNew(v.t,v.a,v.n,v.b));},claimOk:run((id)=>claimOk(id,true)),claimNo:run((id)=>claimOk(id,false)),claimPay:run(claimPay),
  askBank(){ask('导入银行流水',[{k:'t',label:'每行一条：日期 摘要 金额（支出写负数）',area:7,ph:today()+' 某某公司 转账 5000'}],(v)=>{bankImport(v.t);bankMatch();});},bankMatch:run(bankMatch),
  askClaimBank(id){const x=DB.bank.find((y)=>y.id===id),os=DB.orders.filter((o)=>['deposit','prep','make','qc','rework','ship','collect'].includes(o.stage)&&o.amount-o.received>.01),hit=os.find((o)=>x.memo.includes(cust(o.custId).name))||os[0];if(!hit)return toast('没有待收款的订单');ask('认领到账 '+cny(x.in),[{k:'o',label:'对应订单',v:hit.id,wide:1,options:os.map((o)=>[o.id,o.no+' '+cust(o.custId).name+' 未收 '+cny(o.amount-o.received)])},{k:'p',label:'付款户名',type:'text',v:x.memo.replace(/\s*转账.*$/,'')}],(v)=>{const o=order(v.o);if(x.in>o.amount-o.received+.01)return toast('到账金额大于订单未收金额，请先核对');cashIn(v.o,x.in,o.stage==='deposit'?'定金':'货款',v.p,id);},`<p>${esc(x.memo)}，${x.date}</p>`);},
  payRun:run(payRun),payOk:run(payOk),payPay:run(payPay),
  lockMonth:run(()=>{const d=new Date();d.setDate(0);lockMonth(d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'));}),
  mkCopy(){copy(mkRows().map((r)=>r.join('\t')).join('\n'));},mkCsv(){const u=URL.createObjectURL(new Blob(['\ufeff'+mkRows().map((r)=>r.map((x)=>'"'+String(x).replace(/"/g,'""').replace(/^([=+@])/,"'$1")+'"').join(',')).join('\r\n')],{type:'text/csv'})),a=document.createElement('a');a.href=u;a.download=SRC[MK.src].n+today()+'.csv';a.click();URL.revokeObjectURL(u);},
  /* 系统 */
  askCfg(){const c=DB.cfg;ask('产能和放假',[{k:'people',label:'生产人数',v:c.people},{k:'hours',label:'每天小时',v:c.hours},{k:'eff',label:'效率 %',v:c.eff},{k:'wage',label:'每分钟人工 ¥',v:c.wage},{k:'comm',label:'提成比例 %',v:c.comm},{k:'hol1',label:'放假开始',type:'date',v:c.hol1},{k:'hol2',label:'放假结束',type:'date',v:c.hol2}],(v)=>{if(!guard('cfg'))return;if(!(+v.people>0&&+v.hours>0&&+v.eff>0&&+v.wage>0))return toast('人数、小时、效率、人工都要大于 0');['people','hours','eff','wage','comm'].forEach((k)=>c[k]=+v[k]||0);c.hol1=v.hol1;c.hol2=v.hol2;log('参数','调整产能和放假');toast('已更新，排产重新计算');});},
  askStores(){ask('批量新增店铺',[{k:'e',label:'归属主体',options:DB.entities.map((e)=>[e.id,e.name])},{k:'p',label:'平台',options:['1688','拼多多','淘宝','抖音','Amazon','阿里国际站']},{k:'t',label:'店铺名，一行一个',area:6}],(v)=>{let n=0;v.t.split(/\n+/).map((x)=>x.trim()).filter(Boolean).forEach((x)=>{if(DB.stores.some((s)=>s.name===x))return;DB.stores.push({id:uid2('S'),entity:v.e,name:x,platform:v.p});n++;});log('店铺','批量新增 '+n+' 家');toast('新增 '+n+' 家店铺，重名的已跳过');});},
  askHand(id){const u=user(id);if(ASG[u.role]){const os=openWork(u);return ask('交接 · '+u.name,[{k:'to',label:'交给',options:onDuty(u.role).filter((x)=>x.id!==id).map((x)=>[x.id,x.name])}],(v)=>{if(!guard('cfg'))return;if(!v.to){toast('没有其他在职的'+ROLE[u.role]+'，请先开通账号');return false;}os.forEach((o)=>o.asg[u.role]=v.to);log('交接',u.name+' 的 '+os.length+' 张在手订单交给 '+nm(v.to));toast('已交接 '+os.length+' 张订单给 '+nm(v.to));},`<p>将转移 ${os.length} 张在手订单，已结案的不变。</p>`);}
    const cs=DB.customers.filter((c)=>c.owner===id),os=DB.orders.filter((o)=>o.owner===id&&!['done','void'].includes(o.stage));ask('交接 · '+u.name,[{k:'to',label:'交给',options:onDuty('sales').filter((x)=>x.id!==id).map((x)=>[x.id,x.name])}],(v)=>{if(!v.to)return;cs.forEach((c)=>c.owner=v.to);os.forEach((o)=>o.owner=v.to);DB.quotes.filter((q)=>q.owner===id&&q.status==='已报价').forEach((q)=>q.owner=v.to);DB.holds=DB.holds.filter((h)=>h.owner!==id);log('交接',u.name+' 的 '+cs.length+' 个客户、'+os.length+' 张在手订单交给 '+nm(v.to));toast('交接完成，已结案订单的业绩仍归 '+u.name);},`<p>将转移 ${cs.length} 个客户、${os.length} 张在手订单和未成交报价，并释放现货预留。已结案订单和提成不变。</p>`);},
  doc(x){const i=x.indexOf('|'),[t,h]=docHtml(x.slice(0,i),x.slice(i+1));show(t,h,true);},
  askDoc(){ask('上传资料',[{k:'f',label:'文件',type:'file'},{k:'t',label:'分类',options:['订单图','合同回签','客户图纸','发票','物流单','检测报告','其他']},{k:'o',label:'挂到订单',options:[['','不挂订单'],...myOrders().map((o)=>[o.id,o.no+' '+cust(o.custId).name])]}],()=>{});MODAL.ok=null;MODAL.file=true;},
  viewDoc(id){const d=DB.docs.find((x)=>x.id===id);show(esc(d.name),`<img src="${d.img}" alt="${esc(d.name)}" style="max-width:100%;border-radius:8px">`,true);},
};
const tmpShow=(n,c)=>show('临时密码',`<p>${esc(n)} 的临时密码：<b class="mono" style="font-size:20px">${c}</b></p><p class="small muted">只显示这一次，系统不保存原文。首次登录必须修改。原型里没有真正的登录，这里演示流程。</p>`);
const okBase=A.okModal;
A.okModal=()=>{if(!MODAL.file)return okBase();
  const f=$('#m_f').files[0],t=val('t'),o=val('o');if(!f)return toast('请先选择文件');MODAL=null;
  const done=(img)=>{DB.docs.unshift({id:uid2('d'),name:f.name,type:t,orderId:o||null,by:ME,date:today(),img});log('资料','上传 '+f.name+(o?' 到 '+order(o).no:''));render();toast('已归档'+(img?'':'（原型只登记文件名，正式版保存原件）'));};
  if(!/^image\/(png|jpe?g|webp|gif)$/.test(f.type))return done('');
  const im=new Image(),u=URL.createObjectURL(f);im.onload=()=>{const k=Math.min(1,900/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=im.width*k;c.height=im.height*k;c.getContext('2d').drawImage(im,0,0,c.width,c.height);URL.revokeObjectURL(u);done(c.toDataURL('image/jpeg',.7));};im.onerror=()=>done('');im.src=u;};
function search(k){
  const R=[],hit=(s)=>k.split(/\s+/).every((w)=>s.toLowerCase().includes(w)),add=(n,t,a,id,s)=>hit(s||t)&&R.push([n,t,a,id]);
  const os=myOrders();
  if(allowed('customers'))myCusts().forEach((c)=>add('客户',c.name,'openCust',c.id,c.name+c.phone+c.contact+c.city));
  os.forEach((o)=>{add('订单',o.no+' '+cust(o.custId).name+' '+o.name,'openOrder',o.id,o.no+' '+o.name+' '+cust(o.custId).name+' '+o.contractNo+' '+o.quoteNo);
    const id=o.id,from=(n,l,f)=>l.filter((x)=>x.orderId===id).forEach((x)=>add(n,f(x)+' → '+o.no,'openOrder',id,f(x)));
    from('发货',DB.ships,(x)=>x.no+' '+x.carrier+' '+x.track);from('工单',DB.wos,(x)=>x.no);from('委外',DB.outs,(x)=>x.no+' '+x.factory);from('资料',DB.docs,(x)=>x.name);if(sees('sale')){from('收款',DB.receipts,(x)=>x.no+' '+x.payer);from('发票',DB.invoices,(x)=>x.no+' '+x.kind);}});
  if(allowed('purchase'))DB.pos.filter((p)=>seeRef(p.orderId)).forEach((p)=>add('采购',p.no+' '+p.supplier+' '+p.lines.map((l)=>mat(l.mat).name).join('、'),'go','purchase'));
  if(allowed('inventory'))DB.mats.forEach((m)=>add('物料',m.name+'　可用 '+fmt(free(m),0)+m.unit,'go','inventory',m.name+' '+Object.keys(m.locs).join(' ')));
  if(allowed('items'))DB.prods.forEach((p)=>add('产品',p.code+' '+p.name,'go','items'));
  if(allowed('finance'))DB.vouchers.forEach((v)=>add('凭证',v.no+' '+v.desc,'go','finance'));
  return R;
}
document.addEventListener('click',(e)=>{
  const el=e.target.closest('[data-a]');
  if(el&&A[el.dataset.a]){if(el.tagName==='TR'&&e.target.closest('button'))return;A[el.dataset.a](el.dataset.id,el);}
  if(!e.target.closest('.search'))$('#hits').innerHTML='';
});
document.addEventListener('input',(e)=>{
  const el=e.target;
  if(el.dataset.q){QF[el.dataset.q]=el.value;if(el.dataset.re)render();else $('#qres').innerHTML=quoteResult();}
  if(el.dataset.mk){MK[el.dataset.mk]=el.value;if(el.dataset.mk==='src'){MK.off=[];render();}else $('#mk').innerHTML=mkTable(mkRows());}
  if(el.dataset.mkf){const i=+el.dataset.mkf;MK.off=el.checked?MK.off.filter((x)=>x!==i):[...MK.off,i];$('#mk').innerHTML=mkTable(mkRows());}
  if(el.id==='q'){const k=el.value.trim().toLowerCase(),R=k?search(k):[];
    $('#hits').innerHTML=R.length?`<div class="hits">${R.slice(0,14).map((r)=>`<button data-a="${r[2]}" data-id="${r[3]}"><em>${r[0]}</em>${esc(r[1])}</button>`).join('')}${R.length>14?`<button>还有 ${R.length-14} 条，请多输几个字</button>`:''}</div>`:k?'<div class="hits"><button>没有找到，或不在你的权限范围内</button></div>':'';}
});
document.addEventListener('change',(e)=>{if(e.target.id==='who'){ME=e.target.value;QF=null;OPEN=OPEN&&myOrders().some((o)=>o.id===OPEN)?OPEN:null;MODAL=null;render();}});
document.addEventListener('keydown',(e)=>{if(e.key==='Escape'){if(MODAL)A.closeModal();else if(OPEN)A.closeDrawer();}if(e.key==='/'&&!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)){e.preventDefault();$('#q').focus();}});

/* ============ 本机保存与启动 ============ */
const KEY='erp-proto-v2';
function persist(){try{localStorage.setItem(KEY,JSON.stringify({DB,ME,VIEW}));}catch(e){}}
function start(saved){
  const good=(x)=>x&&x.DB&&x.DB.ver===3;let s=good(saved)?saved:null;
  if(!s)try{s=JSON.parse(localStorage.getItem(KEY));}catch(e){}
  if(good(s)){DB=s.DB;ME=s.ME||'boss';VIEW=s.VIEW||'home';}else seed();
  render();
}
if(window.claude&&window.claude.hot&&window.claude.hot.ready){window.claude.hot.snapshot(()=>({DB,ME,VIEW}));window.claude.hot.ready(start);}else start();
