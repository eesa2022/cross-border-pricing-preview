'use strict';
/* ============ 打样、委外、验布、盘点、现货预留、售后、作废、报销、工资、银行、排产、诊断 ============ */
const supplier=(n)=>DB.suppliers.find((s)=>s.name===n)||{name:n,lead:7,rate:0,terms:'月结 30 天',type:'供应商'};
const days=(a,b)=>Math.round((new Date(b+'T00:00')-new Date(a+'T00:00'))/864e5);
const plus=(d,n)=>{const x=new Date(d+'T00:00');x.setDate(x.getDate()+n);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
const uid2=(p)=>p+Date.now()+Math.random();
const acct=(m)=>m.kind==='成品'?'库存商品':'原材料';

function sampleSend(oid){if(!guard('sample',oid))return;const o=order(oid);o.sample.status='待客户确认';o.sample.sent=today();log('打样',o.no+' 第 '+o.sample.round+' 轮样品已寄出');toast('样品已寄出，等客户确认');}
function sampleOk(oid,ok,note){if(!guard('sample.ok',oid))return;const o=order(oid);if(ok){o.sample.status='已确认';o.sample.date=today();o.sample.note=note;o.stage='deposit';log('打样',o.no+' 客户确认样品'+(note?'：'+note:''));toast('样品已确认，转收定金');}
  else{o.sample.round++;o.sample.status='待寄样';o.sample.note=note;log('打样',o.no+' 客户要求改样：'+(note||'未填写'),false);toast('已登记改样要求，退回跟单重做');}}
function voidOrder(oid,reason){
  if(!guard('void'))return;const o=order(oid),w=DB.wos.find((x)=>x.orderId===oid);
  if(!reason)return toast('请填写作废原因');
  if(!['contract','sample','deposit','prep','make','ship'].includes(o.stage)||(o.stage==='make'&&w.status!=='待领料')||(o.stage==='ship'&&!o.spot))return deny('void',o.no+' 已领料或已发货，不能作废，只能走售后');
  o.bom.forEach((b)=>{const m=mat(b.mat);m.reserved=r2(m.reserved-b.reserved);b.reserved=0;});
  if(w)w.status='已作废';DB.pos.filter((p)=>p.orderId===oid&&['草稿','待审批'].includes(p.status)).forEach((p)=>p.status='已作废');
  if(o.pack&&o.pack.status!=='已打包')o.pack=null;o.stage='void';o.voidWhy=reason;log('作废',o.no+' 作废：'+reason+'，已释放占用库存',false);
  if(o.received>0)DB.afters.unshift({id:uid2('as'),no:no('AS'),date:today(),orderId:oid,type:'作废退款',amt:o.received,duty:'—',reason,status:'待退款'});
  waiting().forEach(mrp);toast(o.no+' 已作废'+(o.received>0?'，已收款 '+cny(o.received)+' 转财务退款':''));
}
/* 委外：发料走领料，回货分批入账，超耗从加工费里扣 */
function outNew(wid,factory,fee,loss=1){
  if(!guard('out.new',wid))return;const w=DB.wos.find((x)=>x.id===wid),o=order(w.orderId);fee=r2(+fee);if(!(fee>0))return toast('请填写加工费');
  const x={id:uid2('ow'),no:no('WW'),date:today(),orderId:o.id,woId:wid,factory,fee,rate:taxIn(factory),taxAmt:0,loss:Math.max(0,+loss||0),qty:o.qty,back:0,left:0,deduct:0,status:'待发料',log:[]};DB.outs.unshift(x);w.out={id:x.id,factory};
  log('委外',x.no+' '+o.no+' 委托 '+factory+' 加工，'+cny(fee)+'/件');toast('已安排委外，等仓库发料');
}
const outFab=(o)=>o.bom.find((b)=>mat(b.mat).kind==='面料');
const outStd=(x,o)=>{const b=outFab(o);return r2(b.per*o.qty*(1+x.loss/100));};
const outDue=(x)=>r2(x.fee*x.back-x.deduct);
function outBack(id,qty,left){
  if(!guard('out.back',id))return;const x=DB.outs.find((y)=>y.id===id),o=order(x.orderId),w=DB.wos.find((y)=>y.id===x.woId);qty=Math.max(0,Math.min(x.qty-x.back,Math.round(+qty||0)));if(!qty)return toast('请填写回货件数');
  const fee=r2(x.fee*qty),fn=netIn(fee,x.rate);x.back+=qty;x.log.push({date:today(),qty});o.actual.labor=r2(o.actual.labor+fn);x.taxAmt=r2(x.taxAmt+fee-fn);post('委外加工费 '+x.no,[['生产成本',fn,0],['待认证进项税',fee-fn,0],['应付账款',0,fee]],o.no);
  if(x.back>=x.qty){const b=outFab(o);if(b){const m=mat(b.mat);left=r2(Math.max(0,Math.min(b.issued,+left||0)));
      if(left>0){const v=r2(left*m.price);stockIn(m,left,v,'委外退料',x.no);voucher('委外退回余料 '+x.no,'原材料','生产成本',v,o.no);o.actual.material=r2(o.actual.material-v);}
      const used=r2(b.issued-left),std=outStd(x,o),over=r2(Math.max(0,used-std));x.left=left;x.used=used;x.std=std;
      if(over>0){x.deduct=r2(over*m.price);const dn=netIn(x.deduct,x.rate);o.actual.labor=r2(o.actual.labor-dn);x.taxAmt=r2(x.taxAmt-(x.deduct-dn));post('委外超耗扣款 '+x.no,[['应付账款',x.deduct,0],['生产成本',0,dn],['待认证进项税',0,x.deduct-dn]],o.no);}}
    x.status='待付加工费';x.done=today();o.stage='qc';w.status='待质检';waiting().forEach(mrp);
    log('委外',x.no+' 回齐 '+x.qty+' 件，应付加工费 '+cny(outDue(x))+(x.deduct?'（已扣超耗 '+cny(x.deduct)+'）':''));toast('已回齐，转质检'+(x.deduct?'；超耗扣款 '+cny(x.deduct):''));
  }else{x.status='部分回货';log('委外',x.no+' 回货 '+qty+' 件，剩 '+(x.qty-x.back));toast('已回货 '+qty+' 件，还差 '+(x.qty-x.back)+' 件');}
}
function outPay(id){if(!guard('po.pay'))return;const x=DB.outs.find((y)=>y.id===id);if(x.status!=='待付加工费')return;if(['qc','rework'].includes(order(x.orderId).stage))return deny('po.pay',x.no+' 成品还没质检合格，不能付加工费');if(!x.billed)return deny('po.pay',x.no+' 还没登记加工费发票，不能付款');
  x.status='已付款';paid(x.no+' 加工费 '+x.factory,outDue(x));voucher('支付加工费 '+x.no,'应付账款','银行存款',outDue(x),x.no);log('付款',x.no+' 加工费 '+cny(outDue(x)));toast('已付加工费');}
/* 验布：四分制，每百米不超过 20 分且色差不超过 1 为合格；不合格的布锁住，不能领用 */
function lotQc(id,m,pts,de){
  if(!guard('lot.qc',id))return;const l=DB.lots.find((x)=>x.id===id),f=mat(l.mat);if(l.status!=='待验')return;if(!(+m>0))return toast('请填写抽检米数');
  l.m=+m;l.pts=+pts||0;l.de=+de||0;l.per=r2(l.pts/l.m*100);l.by=ME;
  if(l.per<=20&&l.de<=1){l.status='合格';f.hold=r2(f.hold-l.qty);log('验布',l.no+' '+f.name+' 合格（'+l.per+' 分/百米，色差 '+l.de+'）');waiting().forEach(mrp);toast('验布合格，已放行使用');}
  else{l.status='不合格';log('验布',l.no+' '+f.name+' 不合格（'+l.per+' 分/百米，色差 '+l.de+'），已锁定',false);toast('验布不合格，这批布已锁定，等采购退货');}
}
function lotReturn(id){
  if(!guard('lot.return',id))return;const l=DB.lots.find((x)=>x.id===id),m=mat(l.mat),p=DB.pos.find((x)=>x.id===l.poId),v=r2(l.qty*l.price),nv=netIn(v,l.rate||0);if(l.status!=='不合格')return;
  m.hold=r2(m.hold-l.qty);stockOut(m,l.qty,'不合格退货',l.no,nv);l.status='已退货';p.retAmt=r2((p.retAmt||0)+v);p.taxAmt=r2(p.taxAmt-(v-nv));post('退货冲应付 '+l.no,[['应付账款',v,0],['原材料',0,nv],['待认证进项税',0,v-nv]],p.no);
  log('退货',l.no+' 退回 '+p.supplier+' '+l.qty+' 米，冲减应付 '+cny(v),false);if(p.orderId&&order(p.orderId).stage==='prep')mrp(order(p.orderId));toast('已退货并冲减应付，缺料已重新生成采购草稿');
}
function moveLoc(id,from,to,qty){if(!guard('move.loc'))return;const m=mat(id);qty=r2(+qty);to=(to||'').trim();if(!(qty>0)||!to||to===from)return toast('请填写不同的目标库位和数量');if(qty>(m.locs[from]||0))return toast(from+' 只有 '+fmt(m.locs[from]||0,1)+m.unit);
  m.locs[from]=r2(m.locs[from]-qty);if(m.locs[from]<=0)delete m.locs[from];m.locs[to]=r2((m.locs[to]||0)+qty);log('调拨',m.name+' '+qty+m.unit+'：'+from+' → '+to);toast('已调拨');}
function countNew(lines){if(!guard('count.new'))return;if(DB.counts.some((c)=>c.status==='待审批'))return toast('还有一张盘点单没审批');const diff=lines.filter((l)=>Math.abs(l.real-l.book)>0.005);
  const c={id:uid2('ct'),no:no('CT'),date:today(),by:ME,lines:diff,all:lines.length,status:diff.length?'待审批':'账实相符'};DB.counts.unshift(c);log('盘点',c.no+' 盘 '+lines.length+' 项，差异 '+diff.length+' 项',!diff.length);toast(diff.length?'盘出 '+diff.length+' 项差异，等老板或财务审批后才调账':'账实相符');}
function countOk(id){if(!guard('count.ok'))return;const c=DB.counts.find((x)=>x.id===id);if(c.by===ME)return deny('count.ok','不能审批自己录入的盘点');
  c.lines.forEach((l)=>{const m=mat(l.mat),d=r2(l.real-l.book),v=r2(Math.abs(d)*m.price);if(d>0){stockIn(m,d,v,'盘盈',c.no,Object.keys(m.locs)[0]);voucher('盘盈 '+m.name,acct(m),'管理费用',v,c.no);}else{const a=stockOut(m,-d,'盘亏',c.no);voucher('盘亏 '+m.name,'管理费用',acct(m),a,c.no);}});
  const hit=c.lines.flatMap((l)=>unreserve(mat(l.mat)));waiting().forEach(mrp);
  c.status='已调整';c.ok=ME;log('盘点',c.no+' 差异已审批并调账'+(hit.length?'，'+hit.join('、')+' 因盘亏退回备料':''));toast('已按实盘调整库存并生成凭证'+(hit.length?'；'+[...new Set(hit)].join('、')+' 物料不足，已退回备料并重新算料':''));}
/* 盘亏后实物少于占用：从交期最晚、还没领料的订单开始释放占用，退回备料重新算 */
function unreserve(m){let over=r2(m.reserved+(m.hold||0)-m.stock);const hit=[];
  DB.orders.filter((o)=>o.bom.some((b)=>b.mat===m.id&&b.reserved>0)).sort((a,z)=>z.due.localeCompare(a.due)).forEach((o)=>{if(over<=0)return;const b=o.bom.find((x)=>x.mat===m.id&&x.reserved>0),t=Math.min(over,b.reserved);b.reserved=r2(b.reserved-t);m.reserved=r2(m.reserved-t);over=r2(over-t);
    if(o.stage==='make'){const w=DB.wos.find((x)=>x.orderId===o.id);DB.wos=DB.wos.filter((x)=>x!==w);DB.outs=DB.outs.filter((x)=>x.woId!==w.id);log('算料',w.no+' 因盘亏缺料撤回');o.stage='prep';hit.push(o.no);}
    else if(o.stage==='ship'){o.stage='prep';o.pack=null;hit.push(o.no);}});return hit;}
/* 现货预留：同一货号大家共用，业务员只预留数量，15 天不成交自动释放 */
const liveHold=(h)=>days(h.date,today())<15&&h.qty>0;
const heldBy=(m,not)=>sum(DB.holds.filter((h)=>h.mat===m.id&&h.owner!==not&&liveHold(h)),(h)=>h.qty);
const sellable=(m,who)=>Math.max(0,r2(free(m)-heldBy(m,who)));
function holdNew(id,qty){if(!guard('hold'))return;const m=mat(id),h=DB.holds.find((x)=>x.mat===id&&x.owner===ME);qty=Math.round(+qty||0);if(qty<0||qty>sellable(m,ME))return deny('hold','最多可预留 '+fmt(sellable(m,ME),0)+' 件');
  if(h){h.qty=qty;h.date=today();}else DB.holds.push({id:uid2('h'),mat:id,owner:ME,qty,date:today()});log('预留',m.name+' 预留 '+qty+' 件');toast(qty?'已预留 '+qty+' 件，15 天内未成交自动释放':'已取消预留');}
function spotQuote(id,custId,storeId,qty,price){if(!guard('quote'))return;const m=mat(id);qty=Math.round(+qty||0);price=r2(+price);if(!(qty>0)||!(price>0))return toast('请填写数量和单价');if(qty>sellable(m,cust(custId).owner))return toast('可售只有 '+fmt(sellable(m,cust(custId).owner),0)+' 件');
  const per=m.perCtn||10,t=taxOf({storeId});
  const q=saveQuote({custId,storeId,type:'spot',qty,fabric:'',profit:0,snap:{spot:true,name:m.name,qty,c:{cost:m.price,untaxed:price/(1+t/100),fabricCost:m.price,accCost:0,packCost:0,waste:0},procCost:0,procs:[],bom:[{mat:id,per:1,total:qty}],pkg:{cartons:Math.ceil(qty/per),perCtn:per}}});
  if(q){q.price=price;}return q;}
/* 售后 */
function afterNew(oid,type,amt,duty,reason){if(!guard('after.new'))return;const o=order(oid);amt=r2(+amt);if(!(amt>0)||amt>o.received)return toast('退款金额要大于 0 且不超过已收款 '+cny(o.received));if(!reason)return toast('请填写原因');
  DB.afters.unshift({id:uid2('as'),no:no('AS'),date:today(),orderId:oid,type,amt,duty,reason,status:'待审批',by:ME});log('售后',o.no+' '+type+' '+cny(amt)+'，责任：'+duty,false);toast('已提交，等老板审批');}
function afterOk(id){if(!guard('after.ok'))return;const a=DB.afters.find((x)=>x.id===id);a.status='待退款';log('售后',a.no+' 审批通过');toast('已批准，转财务退款');}
function afterPay(id){if(!guard('after.pay'))return;const a=DB.afters.find((x)=>x.id===id),o=order(a.orderId);if(a.status!=='待退款')return;
  if(a.type==='作废退款'){voucher('作废订单退款 '+o.no,'预收账款','银行存款',a.amt,o.no);o.received=r2(o.received-a.amt);}
  else{const n=r2(a.amt/(1+o.tax/100));post('售后退款 '+o.no,[['主营业务收入',n,0],['应交税费',a.amt-n,0],['银行存款',0,a.amt]],o.no);o.actual.after=r2((o.actual.after||0)+n);}
  a.status='已退款';paid(o.no+' '+a.type,a.amt);log('售后',a.no+' 已退款 '+cny(a.amt));toast(a.type==='作废退款'?'已退款':'已退款，并计入该订单利润');}
/* 报销 */
function claimNew(type,amt,note,bill){amt=r2(+amt);if(!(amt>0)||!note)return toast('请填写金额和事由');DB.claims.unshift({id:uid2('cl'),no:no('BX'),date:today(),by:ME,type,amt,note,bill,status:'待审批'});log('报销',type+' '+cny(amt)+'：'+note);toast('已提交报销');}
function claimOk(id,ok){if(!guard('claim.ok'))return;const c=DB.claims.find((x)=>x.id===id);c.status=ok?'待付款':'已驳回';log('报销',c.no+(ok?' 批准':' 驳回'),ok);toast(ok?'已批准':'已驳回');}
function claimPay(id){if(!guard('claim.pay'))return;const c=DB.claims.find((x)=>x.id===id);if(c.status!=='待付款')return;c.status='已付款';paid(c.no+' 报销 '+user(c.by).name,c.amt);voucher('报销 '+c.type+' '+c.no,/差旅|招待|推广/.test(c.type)?'销售费用':'管理费用','银行存款',c.amt,c.no);log('报销',c.no+' 已付款');toast('已付款入账');}
/* 工资：计件取自报完工，提成只算已收齐货款订单的实际毛利 */
const bal=(a)=>r2(sum(DB.vouchers,(v)=>sum(v.lines.filter((l)=>l[0]===a),(l)=>l[1]-l[2])));
function commOrders(uid,month){return DB.orders.filter((o)=>o.owner===uid&&!o.comm&&['bill','done'].includes(o.stage)&&(month?lastPay(o)<=month+'-31':true));}
const lastPay=(o)=>DB.receipts.filter((r)=>r.orderId===o.id).map((r)=>r.date).sort().pop()||'9';
const pieceLogs=()=>DB.wos.filter((w)=>!['待领料','生产中','已作废'].includes(w.status)).flatMap((w)=>(w.steps||[]).flatMap((s)=>s.logs.filter((l)=>!l.paid).map((l)=>Object.assign(l,{rate:s.rate}))));
function payRun(month){
  if(!guard('pay.run'))return;if(DB.payrolls.some((p)=>p.month===month))return toast(month+' 已核算过');
  const pool=-bal('应付职工薪酬'),wk=(s)=>sum(pieceLogs().filter((l)=>l.who===s.id),(l)=>l.qty*l.rate),real=sum(DB.staff,wk)>0,wt=(s)=>real?wk(s):s.share,shares=sum(DB.staff.filter((s)=>s.share),wt);let used=0;const ws=DB.staff.filter((s)=>s.share);
  const rows=DB.staff.map((s)=>{let piece=0;if(s.share){piece=s===ws[ws.length-1]?r2(pool-used):r2(pool*wt(s)/shares);used=r2(used+piece);}
    const os=s.user?commOrders(s.user,month):[],comm=r2(sum(os,(o)=>Math.max(0,profitOf(o).profit))*DB.cfg.comm/100),gross=r2(s.base+piece+comm),ssi=s.base?r2(s.base*.105):0,tax=r2(Math.max(0,gross-ssi-5000)*.03);
    return {id:s.id,name:s.name,job:s.job,base:s.base,piece,comm,os:os.map((o)=>o.no),gross,ssi,tax,net:r2(gross-ssi-tax)};});
  DB.payrolls.unshift({id:uid2('py'),month,date:today(),rows,status:'待审批',by:ME});log('工资',month+' 工资核算 '+rows.length+' 人，应发 '+cny(sum(rows,(r)=>r.gross)));toast('工资表已生成，等老板审批');
}
function payOk(id){if(!guard('pay.ok'))return;const p=DB.payrolls.find((x)=>x.id===id);if(p.status!=='待审批')return;p.status='待发放';const add=r2(sum(p.rows,(r)=>r.base+r.comm));voucher('计提工资提成 '+p.month,'管理费用','应付职工薪酬',add,p.month);p.rows.forEach((r)=>r.os.forEach((n)=>{DB.orders.find((o)=>o.no===n).comm=p.month;}));pieceLogs().forEach((l)=>l.paid=p.month);log('工资',p.month+' 工资审批通过');toast('已审批并计提，提成订单已标记，不会重复计算');}
function payPay(id){if(!guard('pay.pay'))return;const p=DB.payrolls.find((x)=>x.id===id);if(p.status!=='待发放')return;p.status='已发放';const f=(k)=>r2(sum(p.rows,(r)=>r[k]));post('发放工资 '+p.month,[['应付职工薪酬',f('gross'),0],['银行存款',0,f('net')],['其他应付款',0,f('ssi')],['应交税费',0,f('tax')]],p.month);paid(p.month+' 工资',f('net'));log('工资',p.month+' 已发放 '+cny(f('net')));toast('工资已发放并生成凭证');}
/* 银行流水：导入后按金额和日期配对，配不上的就是漏记或错记 */
function bankImport(t){let k=0;(t||'').split(/\n+/).forEach((l)=>{const m=l.trim().match(/^(\d{4}-\d{1,2}-\d{1,2})[\s,，\t]+(.+?)[\s,，\t]+([+-]?[\d.]+)$/);if(!m||!+m[3])return;const v=r2(+m[3]);DB.bank.unshift({id:uid2('b'),date:m[1].replace(/-(\d)(?=-|$)/g,'-0$1'),memo:m[2],in:v>0?v:0,out:v<0?-v:0,match:''});k++;});if(!k)return toast('没有识别到流水，格式：日期 摘要 金额（支出写负数）');log('银行流水','导入 '+k+' 条');toast('已导入 '+k+' 条');}
function bankMatch(){let k=0;const used=new Set(DB.bank.map((b)=>b.match));DB.bank.filter((b)=>!b.match).forEach((b)=>{const src=b.in?DB.receipts:DB.payments,amt=b.in||b.out;const c=src.filter((x)=>!used.has(x.no)&&Math.abs(x.amt-amt)<0.01&&Math.abs(days(x.date,b.date))<=7);if(c.length===1){b.match=c[0].no;used.add(c[0].no);k++;}});log('银行流水','自动配对 '+k+' 条');toast('配对 '+k+' 条，剩余 '+DB.bank.filter((b)=>!b.match).length+' 条需要人工认领');}
/* 账实核对：业务数据和总账各算一遍，必须相等 */
function checks(){
  const un=DB.orders.filter((o)=>!o.shipDate),sh=DB.orders.filter((o)=>o.shipDate);
  return [
    ['借贷平衡','全部凭证借方 − 贷方',0,r2(sum(DB.vouchers,(v)=>sum(v.lines,(l)=>l[1]-l[2])))],
    ['原材料','仓库面料、辅料、包材金额',r2(sum(DB.mats.filter((m)=>m.kind!=='成品'),(m)=>m.value)),bal('原材料')],
    ['库存商品','成品仓 + 待发货订单成本',r2(sum(DB.mats.filter((m)=>m.kind==='成品'),(m)=>m.value)+sum(DB.orders.filter((o)=>o.stage==='ship'&&!o.spot),(o)=>o.actual.material+o.actual.labor)),bal('库存商品')],
    ['在产成本','生产中、质检中订单已投入',r2(sum(DB.orders.filter((o)=>['make','qc','rework'].includes(o.stage)),(o)=>o.actual.material+o.actual.labor)),bal('生产成本')],
    ['应收账款','已发货订单未收金额',r2(sum(sh,(o)=>o.amount-o.received)),bal('应收账款')],
    ['预收账款','未发货订单已收金额',r2(sum(un,(o)=>o.received)),r2(-bal('预收账款'))],
    ['待认证进项税','已入库、已回货但发票还没认证的税额',r2(sum(DB.pos.filter((p)=>!p.taxDone),(p)=>p.taxAmt||0)+sum(DB.outs.filter((x)=>!x.taxDone),(x)=>x.taxAmt)),bal('待认证进项税')],
    ['应付账款','采购未付 + 加工费未付',r2(sum(DB.pos.filter((p)=>['部分到货','已入库','已对账'].includes(p.status)),poDue)+sum(DB.outs.filter((x)=>x.status!=='已付款'),outDue)),r2(-bal('应付账款'))],
  ].map((r)=>[...r,Math.abs(r[2]-r[3])<0.02]);
}
function lockMonth(m){if(!guard('lock'))return;const bad=checks().filter((c)=>!c[4]);if(bad.length)return deny('lock','账实核对有 '+bad.length+' 项不符，不能锁账');const wait=DB.orders.filter((o)=>o.stage==='bill'&&!o.invoiced&&o.shipDate.slice(0,7)<=m);if(wait.length)return deny('lock',m+' 还有 '+wait.length+' 张已收款订单没处理开票，不能锁账');DB.cfg.locked=m;log('锁账',m+' 已锁账');toast(m+' 已锁账');}

/* ============ 排产：按工序人工折算工时，跳过周日和放假，逐日排满 ============ */
const capDay=()=>DB.cfg.people*DB.cfg.hours*60*DB.cfg.eff/100;
const minsOf=(o)=>o.est.proc*o.qty/DB.cfg.wage;
const offDay=(d)=>new Date(d+'T00:00').getDay()===0||(DB.cfg.hol1&&d>=DB.cfg.hol1&&d<=DB.cfg.hol2);
const nextWork=(d)=>{let i=0;while(offDay(d)&&i++<90)d=plus(d,1);return d;};
function schedule(extra=0){
  let day=nextWork(today()),left=capDay();const use=(mins,from)=>{let s=null;if(from>day){day=nextWork(from);left=capDay();}while(mins>0.5){if(left<=0.5){day=nextWork(plus(day,1));left=capDay();}s=s||day;const t=Math.min(left,mins);left-=t;mins-=t;}return [s||day,day];};
  const own=DB.orders.filter((o)=>!o.spot&&['contract','sample','deposit','prep','make','rework'].includes(o.stage)&&!(DB.wos.find((w)=>w.orderId===o.id)||{}).out);
  const run=(o)=>(DB.wos.find((w)=>w.orderId===o.id)||{}).status==='生产中'?0:o.stage==='make'?1:2;
  own.sort((a,b)=>run(a)-run(b)||a.due.localeCompare(b.due));
  const rows=own.map((o)=>{const w=DB.wos.find((x)=>x.orderId===o.id);let mins=minsOf(o);if(o.stage==='rework')mins=o.defect*o.est.proc*.5/DB.cfg.wage;else if(w&&w.start)mins=Math.max(1,sum(w.steps,(s)=>s.rate*Math.max(0,o.qty-s.done))/DB.cfg.wage);
    const eta=DB.pos.filter((p)=>p.orderId===o.id&&['草稿','待审批','待到货','部分到货'].includes(p.status)).map((p)=>p.eta).sort().pop()||today();
    const base={contract:plus(today(),4),sample:plus(today(),7),deposit:plus(today(),2)}[o.stage]||today();const [s,e]=use(mins,[eta,base].sort().pop());const out=plus(e,2);return {o,mins,s,e,out,late:out>o.due};});
  DB.outs.filter((x)=>['待发料','部分回货','委外中'].includes(x.status)||x.back<x.qty).forEach((x)=>{const o=order(x.orderId),per=supplier(x.factory).daily||120,s=x.date,e=plus(today(),Math.ceil((x.qty-x.back)/per));if(o.stage!=='void')rows.push({o,out:plus(e,2),s,e,mins:0,fac:x.factory,late:plus(e,2)>o.due});});
  const next=extra?use(extra,plus(today(),3)):null;return {rows,free:next?plus(next[1],2):day};
}

/* ============ 经营诊断：规则直接读业务数据，问题消失后整改任务自动关闭 ============ */
const AREAS=['经营','财务','合规','生产','供应链','库存','客户','团队'];
const RISKY=['私单','私下','别开票','不开票便宜','个人卡','个人微信收','私人账户','返点','回扣','绕过公司','不走公司','别告诉你老板'];
function issues(){
  const L=[],add=(key,area,lv,title,detail,act,r)=>L.push({key,area,lv,title,detail,act,role:r});
  const live=DB.orders.filter((o)=>!['done','void'].includes(o.stage)),sh=DB.orders.filter((o)=>o.shipDate);
  const rev=sum(sh,netOf),gp=sum(sh,(o)=>profitOf(o).profit);
  if(rev&&gp/rev<.2)add('gp','经营',gp/rev<.12?3:2,'整体毛利率 '+pct(gp/rev),'低于 20% 时，材料涨价或返工很容易亏本','先查利润复盘里成本差异最大的订单，再调整报价加成','boss');
  sh.forEach((o)=>{const c=profitOf(o).cost-o.actual.freight-(o.actual.after||0);if(c>o.est.total*1.08)add('cost'+o.id,'经营',2,o.no+' 实际成本超报价 '+pct(c/o.est.total-1),'预计 '+cny(o.est.total)+'，实际 '+cny(c),'核对领料、返工和委外费，更新报价损耗率','prod');});
  const by={};DB.orders.filter((o)=>o.stage!=='void').forEach((o)=>by[o.custId]=(by[o.custId]||0)+o.amount);const top=Object.entries(by).sort((a,b)=>b[1]-a[1])[0],all=sum(Object.values(by));if(top&&top[1]/all>.5)add('top','经营',2,cust(top[0]).name+' 占订单额 '+pct(top[1]/all),'客户过于集中，一家流失影响很大','安排业务员开发新客户','sales');
  sh.filter((o)=>o.amount-o.received>.01).forEach((o)=>{const d=days(o.shipDate,today());if(d>(cust(o.custId).term||30))add('ar'+o.id,'财务',d>60?3:2,cust(o.custId).name+' 逾期 '+(d-(cust(o.custId).term||30))+' 天','未收 '+cny(o.amount-o.received)+'，订单 '+o.no,'发对账单催收，逾期期间不再放新账期','sales');});
  DB.bank.filter((b)=>!b.match&&days(b.date,today())>=1).forEach((b)=>add('bk'+b.id,'财务',2,'银行'+(b.in?'到账 ':'支出 ')+cny(b.in||b.out)+' 没有对应单据',b.date+' '+b.memo,'在银行对账里认领或补单','fin'));
  checks().filter((c)=>!c[4]).forEach((c)=>add('ck'+c[0],'财务',3,c[0]+' 账实不符','业务数据 '+cny(c[2])+'，总账 '+cny(c[3]),'逐笔核对凭证来源','fin'));
  DB.receipts.filter((r)=>r.odd&&!r.seen).forEach((r)=>add('py'+r.no,'合规',3,'付款户名与客户不一致',order(r.orderId).no+' 由「'+r.payer+'」付款 '+cny(r.amt),'向客户核实代付关系并留存证明','fin'));
  sh.filter((o)=>!o.invoiced&&days(o.shipDate,today())>10).forEach((o)=>add('iv'+o.id,'合规',2,o.no+' 发货 '+days(o.shipDate,today())+' 天未处理开票',cny(o.amount)+' 收入还没有开票或登记未开票','开票，或登记为未开票收入一并申报','fin'));
  DB.customers.forEach((c)=>(c.follows||[]).filter((f)=>f.hit&&!f.done).forEach((f)=>add('ch'+f.id,'合规',3,'沟通记录命中「'+f.hit+'」',c.name+' · '+user(f.by).name+' · '+f.date,'老板或运营核实是否存在飞单、私收款','boss')));
  schedule().rows.filter((r)=>r.late).forEach((r)=>add('late'+r.o.id,'生产',r.out>plus(r.o.due,5)?3:2,r.o.no+' 预计 '+r.out.slice(5)+' 才能出货，交期 '+r.o.due.slice(5),r.fac?'委外 '+r.fac:'按当前产能和物料到货日推算','提前插单、安排委外，或和客户重新确认交期','mer'));
  DB.orders.filter((o)=>(o.qcLog||[]).some((q)=>q.defect/o.qty>.03)).forEach((o)=>add('qc'+o.id,'生产',1,o.no+' 首检不合格超过 3%',o.qcLog.filter((q)=>q.defect).map((q)=>q.defect+' 件').join('、')+' 返工','查工序和面料批次，更新作业要求','prod'));
  DB.pos.filter((p)=>['待到货','部分到货'].includes(p.status)&&p.eta<today()).forEach((p)=>add('po'+p.id,'供应链',3,p.no+' 逾期 '+days(p.eta,today())+' 天未到齐',p.supplier+' 应于 '+p.eta+' 到货','催货，必要时换供应商','buyer'));
  DB.lots.filter((l)=>l.status==='不合格').forEach((l)=>add('lot'+l.id,'供应链',2,l.no+' 验布不合格待退货',mat(l.mat).name+' '+l.qty+' 米已锁定','联系供应商退换','buyer'));
  supStats().filter((s)=>s.score<75&&s.n).forEach((s)=>add('sp'+s.name,'供应链',2,s.name+' 综合评分 '+s.score,'准时率 '+pct(s.on)+'，合格率 '+pct(s.good),'减少份额，开发备选供应商','buyer'));
  DB.mats.filter((m)=>m.kind!=='成品'&&free(m)<m.safety).forEach((m)=>add('st'+m.id,'库存',free(m)<0?3:2,m.name+' 可用 '+fmt(free(m),0)+m.unit+'，低于安全库存','安全库存 '+m.safety,'补货','buyer'));
  DB.mats.filter((m)=>m.kind==='成品'&&m.stock>0&&!DB.moves.some((x)=>x.mat===m.id&&days(x.date,today())<60)&&days(m.since,today())>90).forEach((m)=>add('dead'+m.id,'库存',1,m.name+' 呆滞 '+days(m.since,today())+' 天','占用 '+cny(m.value),'降价清仓或搭售','sales'));
  DB.customers.forEach((c)=>{if(c.next&&c.next<today())add('fu'+c.id,'客户',c.star?2:1,c.name+' 跟进逾期 '+days(c.next,today())+' 天','计划 '+c.next+' 跟进','今天联系并登记','sales');const g=lastTouch(c);if(g>c.protectDays)add('pub'+c.id,'客户',1,c.name+' '+g+' 天没有往来','已超过保护期，可由其他业务员认领','重新联系，或释放到公海','sales');});
  const load={};live.forEach((o)=>load[o.owner]=(load[o.owner]||0)+1);const n=Object.values(load);if(n.length>1&&Math.max(...n)>=3*Math.max(1,Math.min(...n)))add('load','团队',1,'业务员在手订单不均衡',Object.entries(load).map(([k,v])=>user(k).name+' '+v+' 单').join('、'),'调整新客户分配','ops');
  DB.fixes.filter((f)=>f.status==='整改中'&&f.due<today()).forEach((f)=>add('fx'+f.id,'团队',2,'整改任务逾期：'+f.title,ROLE[f.role]+' 应于 '+f.due+' 完成','老板跟进','boss'));
  return L.sort((a,b)=>b.lv-a.lv);
}
const lastTouch=(c)=>days([...(c.follows||[]).map((f)=>f.date),...DB.orders.filter((o)=>o.custId===c.id).map((o)=>o.date),c.since].sort().pop(),today());
/* 供应商评分全部由实际单据算出：准时 45%、来料合格 40%、价格 15% */
function supStats(){return DB.suppliers.map((s)=>{
  const ps=DB.pos.filter((p)=>p.supplier===s.name&&!['草稿','待审批','已作废'].includes(p.status)),outs=DB.outs.filter((x)=>x.factory===s.name),got=ps.filter((p)=>p.recvDate),lots=DB.lots.filter((l)=>l.status!=='待验'&&ps.some((p)=>p.id===l.poId));
  const h=s.hist||{n:0,on:0,ok:0},n=h.n+got.length,on=n?(h.on+got.filter((p)=>p.recvDate<=p.eta).length)/n:1,good=h.n+lots.length?(h.ok+lots.filter((l)=>l.status==='合格').length)/(h.n+lots.length):1;
  const buy=r2(sum(ps,poDue)+sum(outs,outDue)),owe=r2(sum(ps.filter((p)=>['部分到货','已入库','已对账'].includes(p.status)),poDue)+sum(outs.filter((x)=>x.status!=='已付款'),outDue));
  return {...s,n,on,good,buy,owe,score:Math.round(on*45+good*40+(s.price||12))};});}
function fixNew(key){if(!guard('fix'))return;const i=issues().find((x)=>x.key===key);if(!i||DB.fixes.some((f)=>f.key===key&&f.status==='整改中'))return;DB.fixes.unshift({id:uid2('fx'),key,title:i.title,act:i.act,role:i.role,date:today(),due:plus(today(),i.lv===3?2:7),status:'整改中'});log('整改','下发给'+ROLE[i.role]+'：'+i.title);toast('已下发给「'+ROLE[i.role]+'」，问题消失后自动关闭');}
function syncFixes(){if(!DB.fixes.some((f)=>f.status==='整改中'))return;const k=new Set(issues().map((i)=>i.key));DB.fixes.filter((f)=>f.status==='整改中'&&!k.has(f.key)).forEach((f)=>{f.status='已解决';f.end=today();});}

/* 客户消息识别：从聊天文字里找尺寸、数量、面料、交期 */
function parseMsg(t){
  const r={found:[]},s=t.replace(/[×＊*Xx]/g,'x').replace(/，/g,',');
  const c=myCusts().find((x)=>s.includes(x.name)||s.includes(x.name.slice(2)));if(c){r.custId=c.id;r.found.push('客户 '+c.name);}
  r.type=/圆|round/i.test(s)?'round':/椅/.test(s)?'chair':/正方|方桌/.test(s)?'square':'rect';
  const d=s.match(/(\d+(?:\.\d+)?)\s*(?:cm|公分)?\s*x\s*(\d+(?:\.\d+)?)(?:\s*(?:cm|公分)?\s*x\s*(\d+(?:\.\d+)?))?/i);
  if(d){const a=[+d[1],+d[2],+d[3]];if(r.type==='round'){r.D=a[0];r.H=a[1];}else if(r.type==='square'){r.L=a[0];r.H=a[2]||a[1];}else{r.L=a[0];r.W=a[1];if(a[2])r.H=a[2];}
    if(r.type==='rect'&&a[2]&&a[0]===a[1]){r.type='square';}r.found.push('款式 '+TYPES[r.type][0],'尺寸 '+a.filter(Boolean).join('×')+'cm');}
  const q=s.match(/(\d{1,6})\s*(?:件|个|只|套|pcs|条)/i);if(q){r.qty=+q[1];r.found.push('数量 '+q[1]);}
  const f=s.match(/(210|420|600)\s*d/i);if(f){r.fabric='F'+f[1];r.found.push('面料 '+mat(r.fabric).name);}
  const e=s.match(/(\d{1,2})\s*月\s*(\d{1,2})/);if(e){const y=new Date().getFullYear(),v=y+'-'+e[1].padStart(2,'0')+'-'+e[2].padStart(2,'0');r.due=v<today()?(y+1)+v.slice(4):v;r.found.push('交期 '+r.due);}
  return r;
}
function follow(cid,way,text,next){if(!guard('cust'))return;const c=cust(cid);if(!text)return toast('请填写跟进内容');const hit=RISKY.find((w)=>text.includes(w));(c.follows=c.follows||[]).unshift({id:uid2('f'),date:today(),by:ME,way,text,hit});c.next=next||'';log('跟进',c.name+'：'+text.slice(0,40)+(hit?'（命中风险词「'+hit+'」）':''),!hit);toast(hit?'已保存，内容命中风险词「'+hit+'」，已通知老板核实':'已保存跟进');}
function custSave(f){if(!guard('cust'))return;f.name=(f.name||'').trim();if(!f.name)return toast('请填写客户名称');const dup=DB.customers.find((c)=>c.name===f.name||c.name.includes(f.name)||(f.name.includes(c.name))||(f.phone&&c.phone===f.phone));
  if(dup)return deny('cust','疑似撞单：'+f.name+' 与「'+dup.name+'」重复，由 '+user(dup.owner).name+' 负责');const c={id:uid2('C'),name:f.name,level:'C',owner:role()==='sales'?ME:f.owner||'lu',credit:0,term:30,city:f.city||'',contact:f.contact||'',phone:f.phone||'',links:[],follows:[],since:today(),protectDays:90,next:plus(today(),3)};DB.customers.push(c);log('客户','新建客户 '+c.name);toast('已新建客户');return c;}

/* ============ 模拟数据：通过真实动作生成，保证各单据互相对得上 ============ */
function seed(){
  SEEDING=true;NOW=0;
  const cu=(id,name,level,owner,credit,city,contact,phone,x={})=>({id,name,level,owner,credit,city,contact,phone,term:30,links:[],follows:[],since:D(-200),protectDays:90,next:'',...x});
  const mt=(id,kind,name,unit,price,stock,safety,sup,locs,x={})=>({id,kind,name,unit,price,stock,value:r2(price*stock),reserved:0,hold:0,safety,supplier:sup,locs,since:D(-120),alias:[],...x});
  DB={ver:3,bills:[],prods:[],seq:{},quotes:[],orders:[],pos:[],wos:[],ships:[],receipts:[],payments:[],invoices:[],vouchers:[],moves:[],audit:[],outs:[],lots:[],counts:[],holds:[],afters:[],claims:[],payrolls:[],bank:[],fixes:[],docs:[],
    cfg:{people:16,hours:9,eff:80,wage:.55,comm:8,hol1:plus(D(0),38),hol2:plus(D(0),52),locked:''},
    entities:[{id:'E1',name:'主体 A · 工厂',tax:'一般纳税人'},{id:'E2',name:'主体 B · 贸易公司',tax:'小规模纳税人'}],
    stores:[{id:'S1',entity:'E1',name:'1688 工厂旗舰店',platform:'1688'},{id:'S2',entity:'E2',name:'1688 批发二店',platform:'1688'},{id:'S3',entity:'E2',name:'拼多多批发店',platform:'拼多多'},{id:'S4',entity:'E2',name:'亚马逊美国站',platform:'Amazon'}],
    users:[{id:'boss',name:'陈总',role:'boss'},{id:'he',name:'小何',role:'ops'},{id:'lu',name:'小卢',role:'sales'},{id:'chen',name:'小陈',role:'sales'},{id:'zhao',name:'小赵',role:'mer'},{id:'sun',name:'小孙',role:'mer'},{id:'zhou',name:'老周',role:'buyer'},{id:'qiang',name:'阿强',role:'wh'},{id:'ma',name:'小马',role:'wh'},{id:'liu',name:'刘姐',role:'prod'},{id:'wu',name:'小吴',role:'qc'},{id:'wang',name:'王姐',role:'fin'},{id:'ext',name:'张会计',role:'ext'}],
    staff:[{id:'t1',name:'小何',job:'运营',base:7000},{id:'t2',name:'小卢',job:'业务员',base:4500,user:'lu'},{id:'t3',name:'小陈',job:'业务员',base:4500,user:'chen'},{id:'t4',name:'小赵',job:'跟单',base:5500},{id:'t5',name:'老周',job:'采购',base:6000},{id:'t6',name:'阿强',job:'仓库',base:5000},{id:'t13',name:'小孙',job:'跟单',base:5000},{id:'t14',name:'小马',job:'仓库',base:4800},{id:'t7',name:'刘姐',job:'生产主管',base:7500},{id:'t8',name:'小吴',job:'质检',base:5000},{id:'t9',name:'王姐',job:'财务',base:7000},{id:'t10',name:'裁剪组（2 人）',job:'计件',base:0,share:15},{id:'t11',name:'车缝组（11 人）',job:'计件',base:0,share:65},{id:'t12',name:'后道组（3 人）',job:'计件',base:0,share:20}],
    suppliers:[{name:'吴江恒丰纺织',rate:13,type:'面料',terms:'月结 30 天',lead:5,price:13,hist:{n:12,on:11,ok:12}},{name:'绍兴柯桥明达布业',rate:3,type:'面料',terms:'款到发货',lead:7,price:14,hist:{n:6,on:3,ok:5}},{name:'义乌联合辅料',rate:13,type:'辅料',terms:'月结 30 天',lead:3,price:12,hist:{n:9,on:9,ok:9}},{name:'东莞永盛包装',rate:13,type:'包材',terms:'月结 60 天',lead:4,price:11,hist:{n:8,on:7,ok:8}},{name:'嘉兴顺达制衣',rate:13,type:'加工厂',terms:'回齐 15 天',lead:3,price:12,daily:80,hist:{n:7,on:6,ok:7}},{name:'诸暨同心缝纫',rate:3,type:'加工厂',terms:'回齐 30 天',lead:4,price:13,daily:60,hist:{n:4,on:2,ok:3}}],
    customers:[cu('C1','杭州鹿鸣户外','A','lu',30000,'杭州','林经理','13800000001',{star:true,next:D(2),links:[{n:'1688 旺铺',u:'https://www.1688.com'}]}),cu('C2','义乌晨曦百货','B','lu',0,'义乌','何先生','13800000002',{next:D(-2)}),cu('C3','佛山庭院家居','A','chen',90000,'佛山','梁小姐','13800000003',{star:true,next:D(1)}),cu('C4','深圳海岸跨境','B','chen',0,'深圳','Kevin','13800000004'),cu('C5','成都森野露营','C','lu',0,'成都','周先生','13800000005'),cu('C6','宁波蓝湾泳具','C','chen',0,'宁波','陆小姐','13800000006',{since:D(-130)}),cu('C7','苏州拾光民宿','C','lu',0,'苏州','吴先生','13800000007',{since:D(-6),next:D(0)})],
    mats:[
      mt('F420','面料','420D 牛津布 PU 涂银','米',9.8,5600,800,'吴江恒丰纺织',{'A-01':3600,'A-02':2000},{width:150,gsm:210,pack:100}),
      mt('F600','面料','600D 牛津布 PU 涂层','米',13.5,1500,400,'吴江恒丰纺织',{'A-03':1500},{width:150,gsm:230,pack:100}),
      mt('F210','面料','210D 牛津布 PU 涂层','米',5.8,900,300,'绍兴柯桥明达布业',{'A-04':900},{width:150,gsm:120,pack:100}),
      mt('A_BIND','辅料','包边条 2.5cm','米',.25,14000,2000,'义乌联合辅料',{'B-01':14000},{pack:500,alias:['包边条']}),
      mt('A_BUCKLE','辅料','插扣 25mm','套',.3,3400,1000,'义乌联合辅料',{'B-02':3400},{pack:500,alias:['插扣 / 扣子','插扣']}),
      mt('P_BAG','包材','OPP 自封袋','个',.35,2600,500,'东莞永盛包装',{'C-01':2600},{pack:500}),
      mt('P_CTN','包材','外箱 59×39×41','个',6.5,240,40,'东莞永盛包装',{'C-02':240},{pack:50,alias:['外箱']}),
      mt('G_BBQ','成品','现货烧烤炉罩 145×61×117','件',24.6,420,0,'自产',{'D-01':420},{perCtn:12,ask:42}),
      mt('G_BIKE','成品','现货自行车罩 190×70×110','件',17.8,260,0,'自产',{'D-02':260},{perCtn:20,ask:32}),
    ]};
  NOW=-41;ME='wang';const mv=(k)=>r2(sum(DB.mats.filter((m)=>(m.kind==='成品')===k),(m)=>m.value));
  post('期初余额',[['银行存款',420000,0],['原材料',mv(false),0],['库存商品',mv(true),0],['实收资本',0,420000+mv(false)+mv(true)]],'期初');
  const as=(u,d,f)=>{ME=u;NOW=d;return f();};
  const mk=(u,d,f,dl=25,opt)=>{const q=as(u,d,()=>saveQuote({profit:35,L:0,W:0,H:0,D:0,...f}));const o=as(u,d,()=>convert(q.id,D(d+dl),30,opt));as('boss',d,()=>ctOk(o.id,true));return o;};
  const done=(o,d)=>as('liu',d,()=>{stepDo(W(o).id,'all',o.qty);woFinish(W(o).id);}),packed=(o,d)=>{as('qiang',d,()=>pickDo(o.id));as('ma',d,()=>checkDo(o.id,o.qty));as('qiang',d,()=>packDo(o.id,o.cartons,o.cartons*13));};
  const PO=(o)=>DB.pos.filter((p)=>p.orderId===o.id),W=(o)=>DB.wos.find((w)=>w.orderId===o.id);
  const o1=mk('lu',-40,{custId:'C1',storeId:'S1',type:'rect',L:180,W:120,H:74,fabric:'F420',qty:300});
  as('wang',-39,()=>cashIn(o1.id,o1.amount*.3,'定金'));as('qiang',-38,()=>woIssue(W(o1).id));done(o1,-30);
  as('wu',-29,()=>qcDo(o1.id,6));as('liu',-28,()=>woFinish(W(o1).id));as('wu',-27,()=>qcDo(o1.id,0));
  as('wang',-26,()=>cashIn(o1.id,o1.amount,'尾款'));packed(o1,-26);as('qiang',-26,()=>ship(o1.id,'德邦物流',420));as('wang',-25,()=>invoice(o1.id,'专票'));as('wang',-24,()=>closeOrder(o1.id));
  const o2=mk('chen',-22,{custId:'C3',storeId:'S2',type:'round',D:120,H:70,fabric:'F600',qty:200},30);
  as('wang',-21,()=>cashIn(o2.id,o2.amount*.3,'定金'));as('qiang',-20,()=>woIssue(W(o2).id));done(o2,-8);as('wu',-7,()=>qcDo(o2.id,0));
  const o6=mk('chen',-18,{custId:'C3',storeId:'S2',type:'rect',L:140,W:80,H:70,fabric:'F420',qty:260},19);
  as('wang',-17,()=>cashIn(o6.id,o6.amount*.3,'定金'));as('zhao',-16,()=>outNew(W(o6).id,'嘉兴顺达制衣',9.2));as('qiang',-15,()=>{woIssue(W(o6).id);DB.outs[0].status='委外中';});as('qiang',-3,()=>outBack(DB.outs[0].id,140,0));
  const o3=mk('lu',-10,{custId:'C2',storeId:'S3',type:'square',L:100,H:70,fabric:'F420',qty:500},22);as('wang',-9,()=>cashIn(o3.id,o3.amount*.3,'定金'));
  const o4=mk('chen',-5,{custId:'C4',storeId:'S4',type:'chair',L:85,W:75,H:98,fabric:'F420',qty:800},30,{cur:'USD',fx:7.1});
  as('wang',-4,()=>cashIn(o4.id,o4.amount*.3,'定金',"HK Coast Trading Ltd"));PO(o4).forEach((p)=>as('zhou',-3,()=>poSubmit(p.id)));
  const o7=mk('lu',-2,{custId:'C7',storeId:'S1',type:'round',D:90,H:75,fabric:'F210',qty:120},35,{sample:true});as('zhao',-1,()=>sampleSend(o7.id));
  const o5=mk('lu',-1,{custId:'C5',storeId:'S1',type:'rect',L:150,W:90,H:60,fabric:'F210',qty:150},30);
  // 备货采购：辅料一张待对账，面料一张逾期部分到货
  as('zhou',-14,()=>{DB.pos.unshift({id:'pstock',no:no('PO'),date:today(),orderId:null,supplier:'义乌联合辅料',rate:13,lines:[{mat:'A_BUCKLE',qty:2000,price:.339,recv:0}],amount:678,recvAmt:0,retAmt:0,eta:D(-9),status:'待审批',by:'zhou'},{id:'pstock2',no:no('PO'),date:today(),orderId:null,supplier:'绍兴柯桥明达布业',rate:3,lines:[{mat:'F210',qty:600,price:5.974,recv:0}],amount:3584.4,recvAmt:0,retAmt:0,lead:9,eta:D(-4),status:'待审批',by:'zhou'});log('采购','安全库存补货两张，提交审批');});
  as('wang',-13,()=>{poApprove('pstock');poApprove('pstock2');});as('qiang',-9,()=>poReceive('pstock'));as('qiang',-2,()=>poReceive('pstock2',[400]));
  as('lu',-3,()=>holdNew('G_BBQ',100));as('chen',-2,()=>holdNew('G_BBQ',150));
  as('lu',-12,()=>claimNew('差旅费',860,'杭州拜访客户往返车票住宿','有发票'));as('boss',-11,()=>claimOk(DB.claims[0].id,true));as('wang',-10,()=>claimPay(DB.claims[0].id));as('zhao',-1,()=>claimNew('办公费',135,'工厂寄样快递费','有发票'));
  as('lu',-20,()=>follow('C1','微信','确认 300 件已收到，质量满意，年后还要加 260 件厚款',D(2)));as('chen',-6,()=>follow('C6','电话','客户问能不能别开票，走个人卡便宜点，已说明必须对公',''));as('lu',-5,()=>follow('C2','微信','催问生产进度，答应本周内给照片',D(-2)));
  DB.bank=[...DB.receipts.map((r)=>({date:r.date,memo:r.payer+' 转账',in:r.amt,out:0})),...DB.payments.map((p)=>({date:p.date,memo:p.text,in:0,out:p.amt}))].map((b)=>({id:uid2('b'),match:'',...b}));
  as('wang',0,bankMatch);DB.bank.push({id:uid2('b'),date:D(-1),memo:'成都森野露营 转账',in:r2(o5.amount*.3),out:0,match:''});DB.bank.sort((a,b)=>b.date.localeCompare(a.date));
  as('qiang',-6,()=>woIssue(W(o3).id));as('liu',-1,()=>{stepDo(W(o3).id,'0',500,'t10');stepDo(W(o3).id,'1',180,'t11');});
  const q8=as('chen',0,()=>saveQuote({custId:'C6',storeId:'S2',type:'square',L:80,H:75,D:0,W:0,fabric:'F600',qty:100,profit:18}));as('chen',0,()=>convert(q8.id,D(28),30));
  o4.asg.wh='ma';o5.asg.mer='sun';o3.asg.mer='sun';
  DB.prods=[{id:'PR1',code:'HW-001',name:'烧烤炉罩 145×61×117',profit:35,perCtn:12,bom:[{mat:'F600',per:1.62},{mat:'A_BIND',per:4.3},{mat:'P_BAG',per:1}],procs:[['裁剪',1.2],['车缝',5.6],['整理包装',1.2]]},{id:'PR2',code:'HW-002',name:'收纳袋 60×40',profit:40,perCtn:60,bom:[{mat:'F210',per:.55},{mat:'A_BIND',per:1.1},{mat:'P_BAG',per:1}],procs:[['裁剪',.3],['车缝',1.4],['整理包装',.4]]}];
  as('lu',0,()=>saveQuote({custId:'C1',storeId:'S1',type:'rect',L:200,W:140,H:80,D:0,fabric:'F600',qty:260,profit:35}));
  ME='boss';NOW=0;SEEDING=false;
}

/* ============ 待办：从单据状态实时推出，不需要人工建任务 ============ */
function tasks(){
  const T=[],add=(roles,text,view,oid,tag,late)=>T.push({roles,text,view,oid,tag,late});
  DB.orders.forEach((o)=>{const c=cust(o.custId).name,w=DB.wos.find((x)=>x.orderId===o.id);
    if(o.stage==='contract')add(o.contract.status==='已驳回'?['sales']:['boss','ops'],`${o.no} ${c}：合同 ${o.contractNo} ${o.contract.status==='已驳回'?'被驳回，待修改重新提交：'+o.contract.why:'待审批 '+cny(o.amount)}`,'orders',o.id,'合同');
    if(o.contract.pending)add(['boss','ops'],`${o.no} 合同变更待审批：${o.contract.pending.why}`,'orders',o.id,'合同');
    if(o.stage==='sample')add(o.sample.status==='待寄样'?['mer']:['sales'],`${o.no} ${c}：${o.sample.status==='待寄样'?'第 '+o.sample.round+' 轮样品待制作寄出':'样品已寄，等客户确认'}`,'orders',o.id,'打样');
    if(o.stage==='deposit')add(['fin','sales'],`${o.no} ${c}：等定金 ${cny(o.amount*o.depositPct/100)} 到账`,'orders',o.id,'收款');
    if(o.stage==='make'&&w.status==='待领料')add(['wh'],`${w.no}（${o.no}）物料齐套，待${w.out?'发料给 '+w.out.factory:'按单领料'}`,'orders',o.id,'领料');
    if(o.stage==='make'&&w.status==='生产中')add(['prod'],`${w.no}（${o.no}）生产中，交期 ${o.due}`,'orders',o.id,'生产',o.due<today());
    if(o.stage==='qc')add(['qc'],`${o.no} 完工 ${o.qty} 件，待质检`,'orders',o.id,'质检');
    if(o.stage==='rework')add(['prod'],`${o.no} 质检不合格 ${o.defect} 件，待返工`,'orders',o.id,'返工');
    if(o.stage==='ship'){const g=shipGate(o);const pk=o.pack?o.pack.status:'待拣货';if(pk==='待复核')add(['wh','qc'],`${o.no} 已拣货，待另一人复核数量`,'orders',o.id,'复核');else if(pk!=='已打包')add(['wh'],`${o.no} ${pk}，${o.qty} 件`,'orders',o.id,pk.slice(1));if(!g.ok||pk==='已打包')add(g.ok?['wh']:['fin','sales'],g.ok?`${o.no} 可发货，${o.cartons} 箱`:`${o.no} 被拦截发货：${g.why}`,'orders',o.id,g.ok?'发货':'催款');}
    if(o.stage==='collect')add(['fin','sales'],`${o.no} ${c}：已发货，尾款 ${cny(o.amount-o.received)} 未收`,'orders',o.id,'催款');
    if(o.stage==='bill')add(['fin'],`${o.no} 货款已收齐，待${o.invoiced?'结案':'开票'}`,'orders',o.id,'开票');});
  DB.outs.filter((x)=>seeRef(x.orderId)).forEach((x)=>{if(['委外中','部分回货'].includes(x.status))add(['mer','wh'],`${x.no} ${x.factory} 已回 ${x.back}/${x.qty} 件，跟进回货`,'outs',null,'委外');if(x.status==='待付加工费')add(['fin'],`${x.no} ${x.factory} ${x.billed?'待付加工费':'待登记加工费发票'} ${cny(outDue(x))}`,'outs',null,'付款');});
  DB.lots.filter((l)=>{const o=ordOf(l.id);return !o||canSee(o);}).forEach((l)=>{if(l.status==='待验')add(['qc'],`${l.no} ${mat(l.mat).name} ${l.qty} 米到货，待验布`,'production',null,'验布');if(l.status==='不合格')add(['buyer'],`${l.no} ${mat(l.mat).name} 验布不合格，待退货`,'production',null,'退货');});
  DB.pos.filter((p)=>seeRef(p.orderId)).forEach((p)=>{const m={草稿:[['buyer'],'待采购确认并提交'],待审批:[p.amount>5000?['boss']:['boss','fin'],'待审批 '+cny(p.amount)],待到货:[['wh','buyer'],'预计 '+p.eta.slice(5)+' 到货'],部分到货:[['wh','buyer'],'部分到货，余下应于 '+p.eta.slice(5)+' 到齐'],已入库:[['fin'],p.diff?'发票金额不一致，付款被拦截':'待登记发票并匹配'],已对账:[['fin'],'待付款 '+cny(poDue(p))]}[p.status];
    if(m)add(m[0],`${p.no} ${p.supplier}：${m[1]}`,'purchase',null,'采购',['待到货','部分到货'].includes(p.status)&&p.eta<today());});
  DB.mats.forEach((m)=>{if(m.kind!=='成品'&&free(m)<m.safety)add(['buyer'],`${m.name} 可用 ${fmt(free(m),0)}${m.unit}，低于安全库存 ${m.safety}`,'inventory',null,'库存');});
  DB.quotes.filter((q)=>q.status==='已报价').forEach((q)=>add(['sales'],`${q.no} ${cust(q.custId).name} 已报价未成交，待跟进`,'quotes',null,'跟进'));
  DB.customers.filter((c)=>c.next&&c.next<=today()).forEach((c)=>add([c.owner],`${c.name}：计划 ${c.next} 跟进`,'customers',null,'跟进',c.next<today()));
  DB.counts.filter((c)=>c.status==='待审批').forEach((c)=>add(['boss','fin'],`${c.no} 盘点差异 ${c.lines.length} 项待审批`,'inventory',null,'盘点'));
  DB.claims.forEach((c)=>{if(c.status==='待审批')add(['boss'],`${user(c.by).name} 报销 ${cny(c.amt)}：${c.note}`,'finance',null,'审批');if(c.status==='待付款')add(['fin'],`${c.no} 报销待付款 ${cny(c.amt)}`,'finance',null,'付款');});
  DB.afters.forEach((a)=>{const n=order(a.orderId).no;if(a.status==='待审批')add(['boss'],`${n} ${a.type} ${cny(a.amt)}：${a.reason}`,'orders',a.orderId,'售后');if(a.status==='待退款')add(['fin'],`${n} ${a.type} ${cny(a.amt)} 待支付`,'orders',a.orderId,'售后');});
  DB.payrolls.forEach((p)=>{if(p.status==='待审批')add(['boss'],p.month+' 工资表待审批','pay',null,'审批');if(p.status==='待发放')add(['fin'],p.month+' 工资待发放','pay',null,'付款');});
  const nb=DB.bank.filter((b)=>!b.match).length;if(nb)add(['fin'],nb+' 条银行流水没有对应单据，待认领','finance',null,'对账');
  DB.fixes.filter((f)=>f.status==='整改中').forEach((f)=>add([f.role],`整改：${f.title}。${f.act}`,'home',null,'整改',f.due<today()));
  return T.filter((t)=>(role()==='boss'||t.roles.includes(role())||t.roles.includes(ME))&&seeRef(t.oid)).sort((a,b)=>!!b.late-!!a.late);
}
