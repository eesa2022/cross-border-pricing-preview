// Touch editor. The model stays in centimetres, the viewport in CSS pixels.
window.DrawingEditor=function(p,commit,select,history,redo,travel){
  const $=s=>document.querySelector(s), root=$('.schem'), tools=$('#drawTools'), body=$('#drawing');
  const {clone,r2}=U, btn=(id,text)=>`<button class="btn sm" type="button" id="${id}">${text}</button>`;
  const shapes={
    '长方形':[[0,0],[120,0],[120,80],[0,80]],
    'L 型':[[0,0],[120,0],[120,100],[70,100],[70,50],[0,50]],
    'T 型':[[0,0],[140,0],[140,40],[95,40],[95,100],[45,100],[45,40],[0,40]],
    '梯形':[[25,0],[95,0],[120,80],[0,80]],
    '圆形':[[50,0],[100,50],[50,100],[0,50]],
    '半圆形':[[0,50],[50,0],[100,50]],
    '六边形':[[30,0],[90,0],[120,50],[90,100],[30,100],[0,50]]
  };
  root.classList.add('sketch');
  tools.hidden=body.hidden=false;
  tools.innerHTML=`<div class="drawRow">${btn('flatView','平面编辑')}${btn('view3','3D 预览')}${btn('expandDraw','全屏')}</div>
    <div class="drawRow">${btn('backDraw','撤销')}${btn('redoDraw','重做')}${btn('fitDraw','复位')}${btn('hideDraw','隐藏尺寸')}</div>
    <div class="drawRow planTurns">${btn('turnLeft','↶ 90°')}<output id="planAngle">0°</output>${btn('turnRight','↷ 90°')}</div>`;
  body.innerHTML=`<div id="paper"><svg id="canvasTop" aria-label="编辑罩子轮廓"></svg></div>
    <div id="drawMessage" role="status"></div><div id="drawSheet" hidden></div>
    <div id="drawMenu" class="drawRow">${btn('presetDraw','选择形状')}${btn('freeDraw','自由绘制')}${btn('finishDraw','确认并核价')}</div>
    <div id="drawStats"></div>`;
  const svg=$('#canvasTop'), sheet=$('#drawSheet'), message=$('#drawMessage'), menu=$('#drawMenu');
  let angle=0,zoom=1,dx=0,dy=0,frame,active=null,free=null,preview=null,gesture=null,hidden=root.classList.contains('noMeasurements');
  const fingers=new Map(), distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  const middle=(a,b)=>a.map((x,k)=>(x+b[k])/2);
  const note=t=>{message.textContent=t;};
  const turn=([x,y],a)=>[x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)];
  const direction=(a,b)=>Math.atan2(b[1]-a[1],b[0]-a[0]);
  function reset(){angle=0;zoom=1;dx=dy=0;}
  function close(){
    active=preview=free=null;sheet.hidden=true;sheet.innerHTML='';menu.hidden=false;
    note('拖图形旋转 · 拖空白平移 · 双指缩放旋转 · 点边改长 · 拖编号改形');
    update();
  }
  function update(){
    $('#backDraw').disabled=free?!free.length:!history.length;
    $('#redoDraw').disabled=!!free||!redo.length;
    $('#hideDraw').textContent=hidden?'显示尺寸':'隐藏尺寸';
    $('#flatView').disabled=$('#view3').disabled=!!free;
    paint();
  }
  function paint(locked=false){
    const w=svg.clientWidth,h=svg.clientHeight;
    if(!w||!h)return;
    const model=Outline.measure(preview||p);
    if(!locked){
      const center=free?[0,0]:[model.x+model.width/2,model.y+model.height/2];
      const corners=free?[[90,75]]:model.points.concat(model.segments.filter(e=>e.ctrl).map(e=>e.ctrl));
      let rx=1,ry=1;
      for(const [x,y] of corners){
        const [u,v]=turn([x-center[0],y-center[1]],angle);
        rx=Math.max(rx,Math.abs(u));ry=Math.max(ry,Math.abs(v));
      }
      const fit=free?Math.min(w/180,h/150):Math.max(.01,Math.min((w/2-40)/rx,(h/2-44)/ry));
      frame={k:fit*zoom,fit,center,x:w/2+dx,y:h/2+dy};
    }
    $('#planAngle').textContent=((Math.round(angle*180/Math.PI)%360+360)%360)+'°';
    const map=([x,y])=>{
      const [u,v]=turn([x-frame.center[0],y-frame.center[1]],angle);
      return [frame.x+u*frame.k,frame.y+v*frame.k];
    };
    const pts=(free||model.handles).map(map);
    let lines='',tags='',dots='';
    const dot=([x,y],i)=>`<g data-node="${i}" transform="translate(${x} ${y})"><circle r="21" fill="transparent"/><circle r="16" fill="${active?.node===i?'#b45309':'#08766e'}" stroke="white" stroke-width="2"/><text y="5" fill="white">${i+1}</text></g>`;
    if(free){
      lines=`<polyline points="${pts.join(' ')}" stroke="#0f766e" stroke-width="3" fill="none"/>`;
    }else{
      lines=`<polygon data-spin="" points="${model.points.map(map).join(' ')}" fill="#d1f2ed" />`;
      const occupied=pts.map(([x,y])=>[x,y,19,19]);
      model.segments.forEach(e=>{
        occupied.push([...map(e.mid),15,15]);
        if(e.ctrl)occupied.push([...map(e.ctrl),13,13]);
      });
      model.segments.forEach((e,i)=>{
        const j=(i+1)%pts.length,a=pts[i],b=pts[j],mid=map(e.mid);
        const selected=active?.edge===i||active?.node===i||active?.node===j;
        const path=e.samples.map(map).concat([b]).join(' ');
        lines+=`<g data-line="${i}" fill="none"><polyline points="${path}" stroke="transparent" stroke-width="28"/><polyline points="${path}" stroke="${selected?'#d97706':'#168479'}" stroke-width="3"/></g>`;
        const [x,y]=mid;
        if(e.ctrl){
          const [u,v]=map(e.ctrl);
          dots+=`<g data-bend="${i}"><circle cx="${u}" cy="${v}" r="23" fill="transparent"/><circle cx="${u}" cy="${v}" r="10" stroke="white" stroke-width="2" fill="#ed8a15"/></g>`;
        }else if(distance(a,b)>61){
          dots+=`<g data-plus="${i}" transform="translate(${x} ${y})"><circle r="19" fill="transparent"/><circle r="13" stroke="#08766e" fill="white"/><path d="M-6 0H6M0 -6V6" stroke="#08766e" stroke-width="2"/></g>`;
        }
        if(!hidden){
          const horizontal=Math.abs(b[0]-a[0])>=Math.abs(b[1]-a[1]);
          const label=r2(e.length),width=String(label).length*8+12;
          const side=(x<w/2?-1:1)*(width/2+19),up=y<h/2?-33:33;
          const candidates=[[0,up],[0,-up],[side,0],[-side,0],[side,up],[-side,up],[side,-up],[-side,-up]];
          if(!horizontal)candidates.unshift(...candidates.splice(2,2));
          const position=candidates.map(([u,v])=>[x+u,y+v]).find(([a,b])=>
            a>=width/2+1&&a<w-width/2&&b>=14&&b<h-14&&
            occupied.every(([cx,cy,rx,ry])=>Math.abs(cx-a)>=rx+width/2||Math.abs(cy-b)>=ry+13));
          if(!position)return;
          const [tx,ty]=position;
          occupied.push([tx,ty,width/2+2,15]);
          tags+=`<path d="M${x} ${y}L${tx} ${ty}" stroke="#82b8b0" pointer-events="none"/>`;
          tags+=`<g data-line="${i}" transform="translate(${tx} ${ty})"><rect x="${-width/2}" y="-13" width="${width}" height="26" rx="7" fill="white" stroke="#c9ded9"/><text y="5" fill="#125d56">${label}</text></g>`;
        }
      });
      $('#drawStats').textContent=`周长 ${r2(model.edges.reduce((a,b)=>a+b,0))} cm · 顶面积 ${r2(model.area/10000)} m²`;
    }
    svg.innerHTML=lines+tags+dots+pts.map(dot).join('');
  }
  function save(q){
    if(commit({coords:q.coords,curves:q.curves||[]})){close();return true;}
    note($('#curveError').textContent);return false;
  }
  function insert(i,source=p){
    const m=Outline.measure(source),pts=m.handles,n=pts.length,e=m.segments[i];
    if(n>=40)return note('最多 40 个点');
    const curves=pts.map((_,j)=>source.curves?.[j]||null);
    const a=pts[i],b=pts[(i+1)%n];
    // Subdivide arcs and quadratic curves without changing their outline.
    function half(u,v,t){
      if(!e.point)return null;
      const arc=curves[i].kind==='arc',q=arc?e.point(t):middle(t<.5?a:b,e.ctrl);
      const [x,y]=middle(u,v),dx=v[0]-u[0],dy=v[1]-u[1],d=distance(u,v);
      return {kind:curves[i].kind,h:((q[1]-y)*dx-(q[0]-x)*dy)/d/(arc?1:2),shift:arc?0:((q[0]-x)*dx+(q[1]-y)*dy)/d};
    }
    curves.splice(i,1,half(a,e.mid,.25),half(e.mid,b,.75));
    pts.splice(i+1,0,e.mid);
    if(save({coords:pts.join(';'),curves})){select(i+1);note('已添加第 '+(i+2)+' 点，拖动编号调整位置');}
  }
  function panel(html){
    menu.hidden=true;sheet.hidden=false;
    sheet.innerHTML=html+`<div class="drawRow">${btn('cancelDraw','取消')}${btn('okDraw','确定')}</div>`;
    $('#cancelDraw').onclick=close;
  }
  function edit(i,node){
    select(i);active=node?{node:i}:{edge:i};
    const m=Outline.measure(p),n=m.handles.length,prev=(i+n-1)%n;
    const indexes=node?[prev,i]:[i];
    const field=k=>`<label>${k+1} → ${(k+1)%n+1} 长度 (cm)<input type="number" step="any" inputmode="decimal" value="${r2(m.edges[k])}" data-length="${k}"></label>`;
    panel(`<strong>${node?'第 '+(i+1)+' 点':'编辑这条边'}</strong><div class="drawRow">${indexes.map(field).join('')}
      ${node?btn('dropNode','删除此点'):`<select id="bendType"><option value="line">直线</option><option value="arc">圆弧</option>${p.curves?.[i]?.kind==='bezier'?'<option value="bezier">原曲线</option>':''}</select>`}</div>
      ${node?'':btn('splitEdge','＋ 在这条边上加点')}`);
    if(node){
      $('#dropNode').disabled=n<=3;
      $('#dropNode').onclick=()=>{$('#deletePoint').click();if($('#curveError').textContent)note($('#curveError').textContent);else close();};
    }else{
      $('#bendType').value=p.curves?.[i]?.kind||'line';
      $('#splitEdge').onclick=()=>{const q=trial();if(q)insert(i,q);};
      $('#bendType').onchange=trial;
    }
    const hint=node?'修改长度会移动终点，邻边随之变化':'选圆弧后，拖橙色点调弧度';
    note(hint);
    function trial(){
      try{
        const q=clone(node?p:preview||p);
        const changing=!node && $('#bendType').value!==(q.curves?.[i]?.kind||'line');
        if(changing){
          q.curves=q.curves||[];
          const pts=Outline.parse(q.coords),kind=$('#bendType').value;
          q.curves[i]=kind==='line'?null:kind==='bezier'?clone(p.curves[i]):
            {kind:'arc',h:-distance(pts[i],pts[(i+1)%n])/8};
        }
        for(const k of indexes){
          const v=sheet.querySelector('[data-length="'+k+'"]').valueAsNumber;
          if(!(v>0))throw Error('请输入大于 0 的长度');
          const current=Outline.measure(q);
          if(!changing && v!==r2(current.edges[k]))
            CoverDimensions('irregular',q,{...current,H:p.H},pt=>pt)[k].set(q,v);
        }
        const next=Outline.measure(q);
        if(changing)sheet.querySelector('[data-length]').value=r2(next.edges[i]);
        preview=q;note(hint);paint();return q;
      }catch(err){note(err.message);return null;}
    }
    sheet.oninput=trial;
    $('#okDraw').onclick=()=>{const q=trial();if(q)save(q);};
    paint();
  }
  function finishFree(){
    if(free.length<3)return note('至少需要 3 个点');
    try{
      const x=Math.min(...free.map(a=>a[0])),y=Math.min(...free.map(a=>a[1]));
      const coords=free.map(([u,v])=>[r2(u-x),r2(v-y)]).join(';');
      Outline.measure({...p,coords,curves:[]});
      reset();save({coords,curves:[]});
    }catch(e){note(e.message);}
  }
  $('#freeDraw').onclick=()=>{
    reset();free=[];sheet.oninput=null;
    panel('点击空白处画点，点第 1 点闭合');
    $('#okDraw').textContent='闭合轮廓';$('#okDraw').onclick=finishFree;
    note('先画大致形状，再点边长填写实际尺寸');update();
  };
  $('#presetDraw').onclick=()=>{
    sheet.oninput=null;
    panel('<div class="drawRow">'+Object.keys(shapes).map(name=>`<button class="btn sm" data-preset="${name}">${name}</button>`).join('')+'</div>');
    $('#okDraw').hidden=true;note('选择后会替换当前轮廓，可撤销');
    sheet.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{
      const name=b.dataset.preset,pts=shapes[name],curves=[];
      const count=name==='圆形'?4:name==='半圆形'?2:0;
      for(let k=0;k<count;k++)curves.push({kind:'arc',h:50*(Math.SQRT1_2-1)});
      reset();save({coords:pts.join(';'),curves});
    });
  };
  const local=e=>{const r=svg.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];};
  const world=([x,y])=>turn([x-frame.x,y-frame.y],-angle).map((v,i)=>frame.center[i]+v/frame.k);
  svg.onpointerdown=e=>{
    if(e.button!==0)return;
    if(fingers.size>=2||!frame)return;
    const start=local(e);
    svg.setPointerCapture(e.pointerId);fingers.set(e.pointerId,start);
    if(fingers.size>1){
      const [a,b]=fingers.values();
      if(gesture?.draft)restoreDraft(gesture);
      else if(sheet.hidden)preview=null;
      const mid=middle(a,b);
      gesture={pinch:true,start:mid,dist:distance(a,b)||1,angle,bearing:direction(a,b),k:frame.k,offset:[mid[0]-frame.x,mid[1]-frame.y]};return;
    }
    const tag=e.target.closest('g')?.dataset||{};
    // The open edge panel owns a draft until the user confirms or cancels.
    if(active?.edge!=null){
      const draft=preview||p;
      if(+tag.bend===active.edge)gesture={start,tag,dx,dy,draft};
      else note('点确定保存当前修改，或点取消返回');
      return;
    }
    if(!sheet.hidden&&!free){close();return;}
    const center=[frame.x,frame.y];
    gesture={start,tag,dx,dy,angle,center,spin:!free&&e.target.hasAttribute('data-spin')};
  };
  svg.onpointermove=e=>{
    if(!fingers.has(e.pointerId)||!gesture)return;
    const pos=local(e),g=gesture;
    fingers.set(e.pointerId,pos);
    if(g.pinch){
      const [a,b]=fingers.values(),mid=middle(a,b);
      const delta=direction(a,b)-g.bearing;
      angle=g.angle+delta;
      paint();
      zoom=Math.min(6,Math.max(.5,g.k/frame.fit*distance(a,b)/g.dist));
      const [ox,oy]=turn(g.offset,delta),ratio=frame.fit*zoom/g.k;
      dx=mid[0]-svg.clientWidth/2-ox*ratio;
      dy=mid[1]-svg.clientHeight/2-oy*ratio;
      paint();return;
    }
    if(!g.moved&&distance(pos,g.start)<5)return;
    g.moved=true;
    const {node,bend}=g.tag,ux=pos[0]-g.start[0],uy=pos[1]-g.start[1];
    if(g.spin){
      angle=g.angle+(distance(g.center,g.start)<24?ux*.015:direction(g.center,pos)-direction(g.center,g.start));
      paint();return;
    }
    if(free||node==null&&bend==null){dx=g.dx+ux;dy=g.dy+uy;paint();return;}
    const [mx,my]=turn([ux,uy],-angle);
    const base=g.draft||p,m=Outline.measure(base),pts=m.handles,q=clone(base),i=+(node??bend);
    if(node!=null){
      pts[i]=[r2(pts[i][0]+mx/frame.k),r2(pts[i][1]+my/frame.k)];
      q.coords=pts.join(';');
    }else{
      const [x,y]=m.segments[i].ctrl,a=pts[i],b=pts[(i+1)%pts.length],d=distance(a,b);
      const u=x+mx/frame.k-a[0],v=y+my/frame.k-a[1],X=b[0]-a[0],Y=b[1]-a[1];
      const h=(X*v-Y*u)/d,c=q.curves[i];
      c.h=c.kind==='arc'?Math.max(-d/2,Math.min(d/2,h)):h/2;
      if(c.kind==='bezier')c.shift=(X*u+Y*v)/d-d/2;
    }
    try{
      if(Outline.measure(q).handles.length!==pts.length)throw Error('点不能重合');
      preview=q;g.error=null;
      if(g.draft)sheet.querySelector('[data-length]').value=r2(Outline.measure(q).edges[i]);
      paint(true);
    }catch(err){g.error=err.message;}
  };
  svg.onpointerup=e=>{
    fingers.delete(e.pointerId);
    const g=gesture;gesture=null;
    if(!g)return;
    if(g.pinch){if(sheet.hidden)preview=null;paint();return;}
    const {node,bend,line,plus}=g.tag;
    if(g.draft){
      if(g.error){restoreDraft(g);note(g.error);}
      else if(g.moved){note('可继续调整，点确定保存');paint();}
      return;
    }
    if(g.moved){
      if(g.error){close();note(g.error);}
      else if(preview)save(preview);
      return;
    }
    if(free){
      if(node==='0')return finishFree();
      if(free.length>=40)return note('最多 40 个点');
      free.push(world(g.start).map(r2));update();return;
    }
    if(plus!=null)insert(+plus);
    else if(node!=null)edit(+node,true);
    else if(line!=null||bend!=null)edit(+(line??bend),false);
  };
  function restoreDraft(g){
    preview=g.draft;
    sheet.querySelector('[data-length]').value=r2(Outline.measure(preview).edges[active.edge]);
    paint();
  }
  svg.onpointercancel=e=>{
    fingers.delete(e.pointerId);
    if(gesture?.draft)restoreDraft(gesture);
    else if(sheet.hidden){preview=null;paint();}
    gesture=null;
  };
  $('#backDraw').onclick=()=>{
    if(free){free.pop();update();return;}
    close();travel(history,redo);
  };
  $('#redoDraw').onclick=()=>{close();travel(redo,history);};
  $('#turnLeft').onclick=()=>{angle-=Math.PI/2;paint();};
  $('#turnRight').onclick=()=>{angle+=Math.PI/2;paint();};
  $('#fitDraw').onclick=()=>{reset();paint();};
  $('#hideDraw').onclick=()=>{$('#toggleDimensions').click();hidden=root.classList.contains('noMeasurements');update();};
  function view(solid){
    close();root.classList.toggle('preview3',solid);
    $('#flatView').setAttribute('aria-pressed',!solid);$('#view3').setAttribute('aria-pressed',solid);
    CoverView(p);update();
  }
  $('#view3').onclick=()=>view(true);$('#flatView').onclick=()=>view(false);
  function expand(on){
    root.classList.toggle('largeDraw',on);
    $('#expandDraw').textContent=on?'退出全屏':'全屏';
  }
  $('#expandDraw').onclick=()=>expand(!root.classList.contains('largeDraw'));
  $('#finishDraw').onclick=()=>{
    expand(false);
    root.scrollIntoView({block:'center'});
    note($('#unitAlert').textContent||'已按当前轮廓重新核价');
  };
  const escape=e=>{if(e.key==='Escape'){if(!sheet.hidden)close();else expand(false);}};
  document.addEventListener('keydown',escape);
  const observer=new ResizeObserver(()=>paint());observer.observe(svg);
  view(false);
  return {refresh:update,apply3D:q=>commit({H:q.H,coords:q.coords,curves:q.curves||[]}),destroy(){
    observer.disconnect();document.removeEventListener('keydown',escape);
    root.classList.remove('sketch','largeDraw','preview3');
    tools.hidden=body.hidden=true;tools.innerHTML=body.innerHTML='';
  }};
};
