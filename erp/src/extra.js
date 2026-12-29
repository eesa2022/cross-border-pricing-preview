'use strict';
/* ============ 合同审批、订单指派、手工采购、档案、工序报工、拣货打包、供应商发票、账号主体 ============ */
const clean=(s)=>(s||'').replace(/[<>&"'`|]/g,'').trim();
const ASG={mer:'跟单',buyer:'采购',qc:'质检',wh:'仓库'};
const onDuty=(r)=>DB.users.filter((u)=>u.role===r&&!u.off);
/* 新订单自动分给该岗位在手最少的人 */
function autoAsg(){const load=(r,id)=>DB.orders.filter((o)=>o.asg&&o.asg[r]===id&&!['done','void'].includes(o.stage)).length;return Object.fromEntries(Object.keys(ASG).map((r)=>{const l=onDuty(r);return [r,(SEEDING?l[0]:l.slice().sort((a,b)=>load(r,a.id)-load(r,b.id))[0]||{}).id];}));}
function asgSet(oid,v){if(!guard('asg'))return;const o=order(oid),ch=[];Object.keys(ASG).forEach((r)=>{if(v[r]&&v[r]!==o.asg[r]&&onDuty(r).some((u)=>u.id===v[r])){ch.push(ASG[r]+' '+(o.asg[r]?user(o.asg[r]).name:'无')+' → '+user(v[r]).name);o.asg[r]=v[r];}});if(ch.length){log('指派',o.no+' '+ch.join('，'));toast('已改派：'+ch.join('，'));}else toast('没有变化');}
/* 合同：待审批 → 已生效 / 已驳回；生效后改价格、交期要走变更审批，发货后不能再改 */
const ctMargin=(o,price=o.price)=>{const n=price/(1+o.tax/100);return n?(n-o.est.unit)/n:0;};
function ctOk(oid,ok,why){
  if(!guard('ct.ok'))return;const o=order(oid),c=o.contract,p=c.pending;if(!p&&c.status!=='待审批')return;
  if((p?p.by:c.by)===ME)return deny('ct.ok','不能审批自己提交的合同');if(!ok&&!why)return toast('请填写驳回原因');
  c.hist.push({ver:p?c.ver+1:c.ver,date:today(),by:ME,ok,text:(p?'变更：'+ctText(o,p):'首次签订')+(why?'；'+why:'')});
  if(p){delete c.pending;if(ok){c.ver++;o.price=p.price;o.q.price=p.price;o.amount=r2(p.price*o.qty);o.due=p.due;o.depositPct=p.dep;
      if(o.stage==='deposit'&&o.received>0&&o.received>=o.amount*o.depositPct/100-.005){o.stage=o.spot?'ship':'prep';if(!o.spot)mrp(o);}}}
  else{c.status=ok?'已生效':'已驳回';c.why=why;if(ok)o.stage=o.sample?'sample':'deposit';}
  log('合同',o.contractNo+(p?' 变更':'')+(ok?' 审批通过':' 驳回：'+why),ok);toast(ok?(p?'变更已生效':'合同已生效，转'+(o.sample?'打样':'收定金')):'已驳回，退回业务修改');
}
const ctText=(o,p)=>[p.price!==o.price?'单价 '+cny(o.price)+' → '+cny(p.price):'',p.due!==o.due?'交期 '+o.due+' → '+p.due:'',p.dep!==o.depositPct?'定金 '+o.depositPct+'% → '+p.dep+'%':''].filter(Boolean).join('，')||'条款不变';
function ctEdit(oid,v){
  if(!guard('ct.edit',oid))return;const o=order(oid),c=o.contract,p={price:r2(+v.price),due:v.due||o.due,dep:Math.max(0,Math.min(100,+v.dep||0)),why:(v.why||'').trim(),by:ME,date:today()};
  if(o.shipDate||o.stage==='void')return deny('ct.edit',o.no+' 已发货或作废，不能变更合同');if(!(p.price>0))return toast('请填写单价');if(r2(p.price*o.qty)<o.received-.005)return deny('ct.edit','变更后金额低于已收款，请走售后退款');
  if(o.stage==='contract'){o.price=p.price;o.q.price=p.price;o.amount=r2(p.price*o.qty);o.due=p.due;o.depositPct=p.dep;Object.assign(c,{status:'待审批',by:ME,why:''});log('合同',o.contractNo+' 修改后重新提交');return toast('已重新提交审批');}
  if(!p.why)return toast('请填写变更原因');if(ctText(o,p)==='条款不变')return toast('没有改动');c.pending=p;log('合同',o.contractNo+' 申请变更：'+ctText(o,p));toast('变更已提交，审批前按原合同执行，暂停发货');
}
/* 采购单：手工新建、修改草稿 */
function poSave(id,v){
  if(!guard(id?'po.submit':'po.new',id))return;const p=id?DB.pos.find((x)=>x.id===id):null;if(p&&p.status!=='草稿')return toast('只有草稿可以修改');
  const s=supplier(v.sup),M={};for(let i=0;i<12;i++){const m=v['m'+i],q=r2(+v['q'+i]);if(!m)continue;if(!(q>0))return toast('请填写「'+mat(m).name+'」的数量');if(v['p'+i]&&!(+v['p'+i]>0))return toast('单价要大于 0');const pr=v['p'+i]?r4(+v['p'+i]):r4(mat(m).price*(1+(s.rate||0)/100));if(M[m])M[m].qty=r2(M[m].qty+q);else M[m]={mat:m,qty:q,price:pr,recv:0};}
  const lines=Object.values(M);if(!lines.length)return toast('请至少选一种物料');if(lines.some((l)=>!(l.price>0)))return toast('有物料没有参考价，请填写单价');
  const x=p||{id:uid2('p'),no:no('PO'),date:today(),orderId:null,recvAmt:0,retAmt:0,status:'草稿'};Object.assign(x,{supplier:v.sup,rate:s.rate||0,lines,amount:r2(sum(lines,(l)=>l.qty*l.price)),lead:Math.max(0,days(today(),v.eta||plus(today(),s.lead||7))),eta:v.eta||plus(today(),s.lead||7),by:ME,why:v.why});
  lines.forEach((l)=>{const m=mat(l.mat);if(m.supplier==='待指定供应商')m.supplier=v.sup;});if(!p)DB.pos.unshift(x);
  log('采购',(p?'修改 ':'手工新建 ')+x.no+' '+v.sup+' '+cny(x.amount)+(v.why?'：'+v.why:''));toast(x.no+(p?' 已修改':' 已建为草稿，提交后走审批'));return x;
}
function poCancel(id){if(!guard('po.submit',id))return;const p=DB.pos.find((x)=>x.id===id);if(p.status!=='草稿')return;p.status='已作废';log('采购',p.no+' 草稿作废');toast(p.no+' 已作废'+(p.orderId?'，订单缺料仍在，系统会重新算料':''));if(p.orderId&&order(p.orderId).stage==='prep')mrp(order(p.orderId));}
/* 档案 */
function supSave(id,v){if(!guard('item'))return;const nme=clean(v.name),s=id&&DB.suppliers.find((x)=>x.name===id);if(!nme)return toast('请填写名称');if(DB.suppliers.some((x)=>x!==s&&x.name===nme))return toast('已有同名供应商');
  const d={type:v.type,contact:clean(v.contact),terms:clean(v.terms),rate:+v.rate||0,lead:Math.max(0,+v.lead||0),daily:+v.daily||0};if(s)Object.assign(s,d);else DB.suppliers.push({name:nme,price:12,...d});log('档案',(s?'修改':'新增')+'供应商 '+(s?s.name:nme));toast('已保存');return true;}
function matSave(id,v){if(!guard('item'))return;const nme=clean(v.name),m=id&&mat(id),pr=+v.price||0;if(!nme)return toast('请填写名称');if(DB.mats.some((x)=>x!==m&&x.name===nme))return toast('已有同名物料');if(!m&&!(pr>0))return toast('请填写参考单价');
  if(v.kind==='面料'&&!(+v.width>0&&+v.gsm>0))return toast('面料要填门幅和克重，核价才能用');const d={name:nme,safety:Math.max(0,+v.safety||0),supplier:v.sup,pack:Math.max(1,+v.pack||1),width:+v.width||undefined,gsm:+v.gsm||undefined};
  if(m){if(!m.stock&&pr>0)m.price=pr;Object.assign(m,d);}else DB.mats.push({id:uid2('M'),kind:v.kind,unit:clean(v.unit)||'个',price:pr,stock:0,value:0,reserved:0,hold:0,locs:{},since:today(),alias:[],...d});log('档案',(m?'修改':'新增')+'物料 '+nme);toast('已保存'+(m&&m.stock&&Math.abs(pr-r2(m.price))>.005?'。有库存的物料单价由入库自动计算，没有改动':''));return true;}
function prodSave(id,v){if(!guard('prod.edit'))return;const nme=clean(v.name),p=id&&DB.prods.find((x)=>x.id===id),bom=[];if(!nme)return toast('请填写产品名称');if(DB.prods.some((x)=>x!==p&&x.name===nme))return toast('已有同名产品');
  for(let i=0;i<8;i++){const m=v['m'+i],per=+v['q'+i];if(!m)continue;if(!(per>0))return toast('请填写「'+mat(m).name+'」的单件用量');if(bom.some((b)=>b.mat===m))return toast('「'+mat(m).name+'」重复了，请合并');bom.push({mat:m,per});}if(!bom.length)return toast('用料配方不能为空');
  const procs=[];for(const l of (v.procs||'').split(/\n+/).map((x)=>x.trim()).filter(Boolean)){const m=l.match(/^(.+?)[\s,，]+([\d.]+)$/);if(!m||!(+m[2]>0))return toast('工序写法不对：'+l+'。每行写「工序 工价」');procs.push([clean(m[1]),+m[2]]);}
  const d={name:nme,bom,procs,profit:Math.max(0,+v.profit||0),perCtn:Math.max(1,Math.round(+v.perCtn||1))};if(p)Object.assign(p,d);else DB.prods.unshift({id:uid2('PR'),code:'HW-'+String(DB.prods.length+1).padStart(3,'0'),...d});log('档案',(p?'修改':'新增')+'产品 '+nme+' 用料 '+bom.length+' 项');toast('已保存');return true;}
function prodCost(p,qty=1){const m=sum(p.bom,(b)=>b.per*mat(b.mat).price),pr=sum(p.procs,(x)=>x[1]);return {m,pr,waste:m*.03,cost:m*1.03+pr};}
function prodQuote(id,v){const p=DB.prods.find((x)=>x.id===id),qty=Math.round(+v.q||0),c=prodCost(p),un=c.cost*(1+Math.max(0,+v.p||0)/100);if(!(qty>0))return toast('请填写数量');
  return saveQuote({custId:v.c,storeId:v.s,type:'prod',qty,fabric:'',profit:+v.p,snap:{prod:id,name:p.name,qty,c:{cost:c.cost,untaxed:un,fabricCost:c.m,accCost:0,packCost:0,waste:c.waste},procCost:c.pr,procs:p.procs,pkg:{cartons:Math.ceil(qty/p.perCtn),perCtn:p.perCtn},bom:p.bom.map((b)=>{const t=b.per*qty*(mat(b.mat).kind==='包材'?1:1.03);return {mat:b.mat,per:b.per,total:/米|公斤/.test(mat(b.mat).unit)?Math.ceil(t*10)/10:Math.ceil(t-1e-9)};})}});}
/* 工序报工：后道不能超过前道已完成数，全部工序做齐才能报完工 */
const stepMax=(w,i,qty)=>r2((i?w.steps[i-1].done:qty)-w.steps[i].done);
const STEP_TEAM=[/裁|下料/,/车|缝|枣|锁边/];
const teamOf=(n)=>STEP_TEAM[0].test(n)?'t10':STEP_TEAM[1].test(n)?'t11':'t12';
function stepDo(wid,i,qty,who){
  if(!guard('step'))return;const w=DB.wos.find((x)=>x.id===wid),o=order(w.orderId);if(w.status!=='生产中')return;qty=Math.round(+qty||0);
  if(i==='all'){w.steps.forEach((s)=>{const q=o.qty-s.done;if(q>0){s.done=o.qty;s.logs.push({date:today(),qty:q,who:teamOf(s.name),by:ME});}});log('报工',w.no+' 补报全部剩余工序');return toast('全部工序已报齐，可以报完工');}
  const s=w.steps[+i],mx=stepMax(w,+i,o.qty);if(!(qty>0))return toast('请填写数量');if(qty>mx)return deny('step',w.no+'「'+s.name+'」最多还能报 '+mx+' 件'+(+i?'（上道工序只完成 '+w.steps[i-1].done+' 件）':''));
  s.done+=qty;s.logs.push({date:today(),qty,who:who||teamOf(s.name),by:ME});log('报工',w.no+' '+s.name+' '+qty+' 件');toast(s.name+' 已报 '+s.done+' / '+o.qty+' 件');
}
/* 拣货 → 复核（必须换一个人）→ 打包 */
function pickDo(oid){if(!guard('pick',oid))return;const o=order(oid);if(o.stage!=='ship'||(o.pack&&o.pack.status!=='待拣货'))return;o.pack={status:'待复核',pick:ME,at:today()};log('拣货',o.no+' 拣货 '+o.qty+' 件');toast('已拣货，请另一位同事复核');}
function checkDo(oid,qty){if(!guard('check'))return;const o=order(oid),k=o.pack;if(!k||k.status!=='待复核')return;if(k.pick===ME)return deny('check','拣货和复核不能是同一个人');k.check=ME;
  if(Math.round(+qty)!==o.qty){k.status='待拣货';log('复核',o.no+' 复核 '+qty+' 件，应发 '+o.qty+' 件，退回重拣',false);return toast('数量不符，退回重新拣货');}k.status='待打包';log('复核',o.no+' 复核无误');toast('复核无误，可以打包');}
function packDo(oid,n,kg){if(!guard('pack',oid))return;const o=order(oid),k=o.pack;if(!k||k.status!=='待打包')return;n=Math.round(+n||0);if(n<1||n>o.qty)return toast('请填写正确的箱数');if(!(+kg>0))return toast('请填写总重量');
  if(n!==o.cartons){o.perCtn=Math.ceil(o.qty/n);o.cartons=Math.ceil(o.qty/o.perCtn);}Object.assign(k,{status:'已打包',pack:ME,kg:+kg,at:today()});log('打包',o.no+' '+o.cartons+' 箱，'+kg+' 公斤');toast('已打包 '+o.cartons+' 箱');}
/* 供应商发票：专票税额转为可抵扣进项，普票和无票的税额计入费用 */
const billDoc=(id)=>DB.pos.find((x)=>x.id===id)||DB.outs.find((x)=>x.id===id);
const defEnt=(d)=>d&&d.orderId?order(d.orderId).entityId:(DB.entities.find((e)=>e.tax==='一般纳税人')||DB.entities[0]).id;
const billDue=(d)=>d.factory?outDue(d):poDue(d);
const billable=()=>[...DB.pos.filter((p)=>p.status==='已入库'),...DB.outs.filter((x)=>x.status==='待付加工费'&&!x.billed)];
function billNew(v){
  if(!guard('bill'))return;const code=(v.code||'').trim(),amt=r2(+v.amt),rate=v.type==='专票'?+v.rate||0:0,sup=(v.sup||'').trim();if(v.type!=='无票收据'&&!code)return toast('请填写发票号');if(!(amt>0)||!sup)return toast('请填写供应商和金额');if(code&&DB.bills.some((b)=>b.code===code&&b.status!=='已作废'))return deny('bill','发票号 '+code+' 已登记过，不能重复');
  const b={id:uid2('bl'),code:code||'收据',date:v.date||today(),sup,type:v.type,ent:v.ent||defEnt(),rate,amt,tax:r2(amt-netIn(amt,rate)),status:'待匹配',ref:''};DB.bills.unshift(b);log('进项发票',sup+' '+b.type+' '+b.code+' '+cny(amt));toast('已登记发票');return b;
}
function billMatch(bid,did){
  if(!guard('po.match'))return;const b=DB.bills.find((x)=>x.id===bid),d=billDoc(did);if(!b||!d||['已匹配','已作废'].includes(b.status))return;
  if((d.factory||d.supplier)!==b.sup)return deny('po.match','发票开票方「'+b.sup+'」与 '+d.no+' 的供应商不一致');
  if(d.factory){if(d.status!=='待付加工费'||d.billed)return;if(Math.abs(b.amt-outDue(d))>.01){b.status='有差异';b.ref=d.no;log('发票匹配',b.code+' '+cny(b.amt)+' 与 '+d.no+' 应付 '+cny(outDue(d))+' 不符',false);return toast('发票与应付加工费相差 '+cny(Math.abs(b.amt-outDue(d)))+'，不能付款');}d.billed=true;log('发票匹配',d.no+' 与发票 '+b.code+' 一致');toast(d.no+' 发票一致，质检合格后可以付款');}
  else if(!poMatch(did,b.amt)){if(d.diff){b.status='有差异';b.ref=d.no;}return;}
  b.status='已匹配';b.ref=d.no;const t=d.taxAmt||0,use=b.type==='专票'&&entity(b.ent).tax==='一般纳税人'?Math.min(b.tax,t):0;d.taxDone=true;b.use=r2(use);
  if(t>0)post((use?'进项税认证 ':'不可抵扣税额 ')+b.code,[['应交税费',use,0],['管理费用',t-use,0],['待认证进项税',0,t]],d.no);return true;
}
function billVoid(id){if(!guard('bill'))return;const b=DB.bills.find((x)=>x.id===id);if(b.status==='已匹配')return deny('bill','已匹配的发票不能作废');b.status='已作废';const p=DB.pos.find((x)=>x.no===b.ref);if(p)delete p.diff;log('进项发票',b.code+' 作废');toast('已作废，可以重新登记');}
function billImport(t){if(!guard('bill'))return;let n=0,k=0,bad=[];(t||'').split(/\n+/).filter((x)=>x.trim()).forEach((l)=>{const [code,sup,amt,type,rate,date]=l.split(/[,，\t]/).map((x)=>(x||'').trim());if(!/^[\d.]+$/.test(amt||'')){if(!/发票号/.test(l))bad.push(code);return;}
    const b=billNew({code,sup,amt,type:['专票','普票','无票收据'].includes(type)?type:'专票',rate:parseFloat(rate)||0,date:/^\d{4}-\d\d-\d\d$/.test(date)?date:today()});if(!b){bad.push(code);return;}n++;const c=billable().filter((d)=>(d.factory||d.supplier)===sup&&Math.abs(billDue(d)-b.amt)<.011);if(c.length===1){b.ent=defEnt(c[0]);if(billMatch(b.id,c[0].id))k++;}});
  toast('登记 '+n+' 张，自动匹配 '+k+' 张'+(bad.length?'，未登记：'+bad.join('、'):''));}
/* 账号与主体 */
const tmpCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(8)),(x)=>'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[x%31]).join('');
function userNew(v){if(!guard('cfg'))return;const n=clean(v.name),acc=(v.acc||'').trim().toLowerCase();if(!n||!/^[a-z0-9_]{3,}$/.test(acc))return toast('请填写姓名和账号（至少 3 位英文或数字）');if(DB.users.some((u)=>(u.acc||u.id)===acc||u.id===acc))return toast('账号已存在');if(DB.users.some((u)=>u.name===n&&!u.off))return toast('已有同名在职员工，请加以区分');
  DB.users.push({id:acc,acc,name:n,role:v.role,must:true});if(v.role!=='ext')DB.staff.push({id:uid2('t'),name:n,job:ROLE[v.role],base:Math.max(0,+v.base||0),...(v.role==='sales'?{user:acc}:{})});log('账号','开通 '+acc+'（'+ROLE[v.role]+' '+n+'）');return tmpCode();}
function userReset(id){if(!guard('cfg'))return;const u=user(id);u.must=true;log('账号','重置密码 '+u.name);return tmpCode();}
const openWork=(u)=>DB.orders.filter((o)=>!['done','void'].includes(o.stage)&&whoOf(o,u.role)===u.id);
function userOff(id){if(!guard('cfg'))return;const u=user(id);if(u.off){u.off=false;log('账号','恢复 '+u.name);return toast(u.name+' 已恢复');}if(id===ME)return toast('不能停用自己');if(onDuty(u.role).length<2)return deny('cfg',ROLE[u.role]+' 只有 '+u.name+' 一人，请先开通接手的账号');const c=u.role==='sales'?DB.customers.filter((x)=>x.owner===id).length:0;if(openWork(u).length||c)return deny('cfg',u.name+' 还有 '+openWork(u).length+' 张在手订单'+(c?'、'+c+' 个客户':'')+'，请先交接');
  u.off=true;DB.staff=DB.staff.filter((s)=>!(s.name===u.name&&!s.share));log('账号','停用 '+u.name);toast(u.name+' 已停用，历史记录保留');}
function entSave(id,v){if(!guard('cfg'))return;const n=clean(v.name),e=id&&entity(id),code=(v.code||'').trim().toUpperCase();if(!n)return toast('请填写主体名称');if(DB.entities.some((x)=>x!==e&&(x.name===n||(code&&x.code===code))))return toast('主体名称或信用代码重复');if(code&&!/^[0-9A-Z]{18}$/.test(code))return toast('统一社会信用代码应为 18 位');
  const d={name:n,tax:v.tax,code,bank:v.bank,addr:v.addr};if(e){if(e.tax!==v.tax)log('主体',n+' 纳税人类型改为 '+v.tax+'，只影响之后的报价');Object.assign(e,d);}else DB.entities.push({id:uid2('E'),...d});log('主体',(e?'修改 ':'新增 ')+n);toast('已保存');return true;}
