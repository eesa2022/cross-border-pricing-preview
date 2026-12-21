// Sloped cover, front at +Y. Project the visible faces of the convex shell.
window.chairSVG = (p,a=.72,t=.36,z=1) => {
  if(p.sections) return Sections.svg(p,a,t,z);
  const w=+p.W/2,d=+p.L/2,h=+p.H,f=window.Templates.front(p);
  if(!(w>0 && d>0 && h>0)) return '';
  const c=Math.cos(a),s=Math.sin(a),ct=Math.cos(t),st=Math.sin(t);
  const v=[[-w,-d,0],[w,-d,0],[w,d,0],[-w,d,0],[-w,-d,h],[w,-d,h],[w,d,f],[-w,d,f]]
    .map(([x,y,b])=>[x*c-y*s,(x*s+y*c)*st-b*ct]);
  const bounds=i=>[Math.min(...v.map(q=>q[i])),Math.max(...v.map(q=>q[i]))];
  const [l,r]=bounds(0),[u,b]=bounds(1),k=z*Math.min(272/(r-l),180/(b-u));
  const pts=v.map(([x,y])=>[160+(x-(r+l)/2)*k,106+(y-(u+b)/2)*k]);
  const faces=[[s>0?[1,2,6,5]:[3,0,4,7],'#258b85'],[c>0?[2,3,7,6]:[0,1,5,4],'#52b8a8']];
  if(st+(h-f)/(2*d)*c*ct>0) faces.push([[4,5,6,7],'#baeee2']);
  return '<svg viewBox="0 0 320 215" role="img" aria-label="斜背椅罩立体图">'+faces.map(([ids,color])=>
    '<polygon points="'+ids.map(i=>pts[i].join(',')).join(' ')+'" fill="'+color+'" stroke="#105f59" stroke-width="1.6" stroke-linejoin="round"/>').join('')+'</svg>';
};
// Orthographic extrusion. Sort overlapping wall spans by depth at their shared x.
window.CoverView = (() => {
  const el = document.querySelector('#solid'), flat = document.querySelector('#schemSvg');
  let angle = .58, tilt = .62, zoom = 1, drag, model, show = true;
  let prevMode,type,params,apply,items=[],page=0;
  const editor=document.querySelector('#dimensionEditor'),input=editor.querySelector('input');
  const pages=document.querySelector('#dimensionPages');
  const dimensionButton=document.querySelector('#toggleDimensions');
  let measurements=true;
  dimensionButton.onclick=()=>{
    measurements=!measurements;
    editor.hidden=true;
    toggle();
  };
  function annotate(project,rows){
    const svg=el.querySelector('svg');
    svg.setAttribute('viewBox','-16 -36 352 287');
    if(!measurements)return;
    items=CoverDimensions(type,params,model,project,rows,angle);
    const count=Math.ceil(items.length/10);
    page=Math.max(0,Math.min(page,count-1));
    pages.hidden=count<=1;
    pages.querySelector('span').textContent=(page+1)+' / '+count;
    svg.setAttribute('role','group');
    const boxes=[],visible=items.slice(page*10,page*10+10);
    let lines='',labels='';
    visible.forEach(({at:[x,y],label,value},i)=>{
      const text=label+' '+U.r2(value),w=14+Array.from(text).reduce((s,c)=>s+(c.charCodeAt(0)>255?13:7.5),0);
      let best;
      for(let a=-30;a<=242;a+=4)for(let b=-12;b<=332-w;b+=5){
        if(boxes.some(q=>a<q.a+28&&a>q.a-28&&b<q.b+q.w+3&&b+w+3>q.b))continue;
        const u=b+w/2,v=a+12,dx=u-x,dy=v-y;
        const penalty=dx*(x-160)+dy*(y-108)<0?850:0;
        if(visible.some(({at})=>Math.abs(at[0]-u)<w/2+3&&Math.abs(at[1]-v)<15))continue;
        const score=dx*dx+dy*dy+penalty+(Math.abs(dx)<w/2+4&&Math.abs(dy)<17?1100:0);
        if(!best||score<best.score)best={a,b,w,u,v,score};
      }
      if(!best)return;
      boxes.push(best);
      const {u,v}=best,id=page*10+i;
      lines+=`<path d="M${x},${y} L${u},${v}" stroke="#126d68" fill="none"/><circle cx="${x}" cy="${y}" r="2.5" fill="#115e59" stroke="white"/>`;
      labels+=`<g class="dimTag" data-dim="${id}" transform="translate(${u} ${v})" role="button" tabindex="0" aria-label="编辑${text}厘米"><rect x="${-w/2}" y="-12" rx="6" width="${w}" height="24"/><text y="4.4" text-anchor="middle">${text}</text></g>`;
    });
    svg.insertAdjacentHTML('beforeend',lines+labels);
  }
  pages.onclick=e=>{if(e.target.dataset.dir){page=(page+Number(e.target.dataset.dir)+Math.ceil(items.length/10))%Math.ceil(items.length/10);paint();}};
  function openDim(target){
    const item=items[+target.dataset.dim];
    editor.querySelector('strong').textContent=item.label+'（cm）';
    editor.querySelector('small').textContent=item.hint;
    editor.querySelector('output').textContent='';
    input.value=U.r2(item.value);
    editor.hidden=false;input.focus();input.select();
    editor.onsubmit=e=>{
      e.preventDefault();
      try{
        const v=Number(input.value);
        if(!Number.isFinite(v)||v<.01||v>10000)throw Error('请输入 0.01 至 10000 cm');
        if(v===U.r2(item.value)){editor.hidden=true;return;}
        const next=U.clone(params);
        item.set(next,v);
        editor.hidden=true;apply(next);
      }catch(err){editor.hidden=false;editor.querySelector('output').textContent=err.message;}
    };
  }
  editor.querySelector('[type=button]').onclick=()=>editor.hidden=true;
  editor.onkeydown=e=>{if(e.key==='Escape')editor.hidden=true;};

  el.onkeydown=e=>{if(e.target.hasAttribute('data-dim')&&['Enter',' '].includes(e.key)){e.preventDefault();openDim(e.target);}};
  function paint() {
    if(model.chair){
      let rows;
      el.innerHTML=Sections.svg(model.chair,angle,tilt,zoom,v=>rows=v);
      if(rows)annotate(null,rows);
      return;
    }
    const {points, x, y, width, height, H} = model;
    const c = Math.cos(angle), s = Math.sin(angle), t = Math.sin(tilt);
    const pts = points.map(([u,v]) => {
      u -= x + width/2; v -= y + height/2;
      return [u*c-v*s, (u*s+v*c)*t];
    });
    const h = H*Math.cos(tilt);
    const span = i => Math.max(...pts.map(p=>Math.abs(p[i])))*2;
    const k = zoom*Math.min(278/span(0), 181/(span(1)+h));
    const poly = (p,fill) => '<polygon points="'+p.map(([a,b])=>[160+a*k,106+(b-h/2)*k].join(',')).join(' ')+'" fill="'+fill+'" stroke="#115e59" stroke-width="1.2" stroke-linejoin="round"/>';
    const faces = pts.map((p,i)=>[p,pts[(i+1)%pts.length]].sort((a,b)=>a[0]-b[0])).filter(([a,b])=>b[0]-a[0]>1e-7);
    const at = ([[a,b],[d,e]],u) => b+(e-b)*(u-a)/(d-a);
    // Disjoint spans impose no order. Draw only once all farther neighbours are drawn.
    let walls = '';
    const smooth=points.length>model.handles.length;
    while (faces.length && h) {
      const i = faces.findIndex(f=>!faces.some(g=>{
        const l=Math.max(f[0][0],g[0][0]), r=Math.min(f[1][0],g[1][0]);
        return r-l>1e-7 && at(g,(l+r)/2)<at(f,(l+r)/2)-1e-7;
      }));
      const [[a,b]]=faces.splice(i,1);
      const slope = Math.atan2((b[1]-a[1])/t,b[0]-a[0]);
      const fill='hsl(174 48% '+(51-16*Math.sin(slope))+'%)';
      const face=poly([a,b,[b[0],b[1]+h],[a[0],a[1]+h]],fill);
      walls+=smooth?face.replace('#115e59',fill).replace('stroke-width="1.2"','stroke-width="0.65"'):face;
    }
    el.innerHTML = '<svg viewBox="0 0 320 215" role="img" aria-label="异形罩立体预览">'+walls+poly(pts,'#b9eee3')+'</svg>';
    const project=([u,v],down=0)=>{
      u-=x+width/2;v-=y+height/2;
      return [160+(u*c-v*s)*k,106+((u*s+v*c)*t-h/2+down*Math.cos(tilt))*k];
    };
    if(measurements && type==='round'){
      const ends=[-1,1].map(sign=>project([sign*c*width/2,-sign*s*width/2]));
      el.querySelector('svg').insertAdjacentHTML('beforeend',`<polyline points="${ends.join(' ')}" stroke="#086e66" stroke-dasharray="4 3"/>`);
    }
    annotate(project);
  }
  function toggle() {
    const custom=type==='irregular'&&params.mode==='custom';
    if(custom)show=el.closest('.schem').classList.contains('preview3');
    el.hidden = !model || !show;
    dimensionButton.textContent=measurements?'隐藏尺寸':'显示尺寸';
    el.closest('.schem').classList.toggle('noMeasurements',!!model&&!measurements);
    flat.hidden = !!model && type!=='irregular';pages.hidden=true;
    document.querySelector('#switchShape').hidden=custom||type!=='irregular';
    document.querySelector('#solidBar').hidden = !model;
    document.querySelector('#solidTools').hidden = el.hidden;
    document.querySelector('#switchShape').textContent = show?'收起 3D':'查看 3D 立体图';
    document.querySelector('#shapeHint').textContent = !model?'':show?(measurements?'点击尺寸修改（cm） · 拖动旋转':'拖动旋转 · 滚轮缩放')+(model.H?'':' · 罩高为零，当前为平面'):'拖动绿色点调整轮廓';
    if (!el.hidden) paint();
  }
  document.querySelector('#switchShape').onclick=()=>{show=!show;toggle();};
  const touches=new Map();
  const span=()=>{
    const [a,b]=touches.values();
    return Math.hypot(a[0]-b[0],a[1]-b[1])||1;
  };
  el.onpointerdown=e=>{
    if(e.pointerType==='touch'&&editor.hidden){
      el.setPointerCapture(e.pointerId);
      touches.set(e.pointerId,[e.clientX,e.clientY]);
      if(touches.size>1){drag=null;return;}
    }
    if(drag||e.button!==0||!editor.hidden)return;
    el.setPointerCapture(e.pointerId);
    drag=[e.clientX,e.clientY,angle,tilt];
    drag.pointer=e.pointerId;
    drag.tag=e.target.closest('[data-dim]');
  };
  el.onpointerup=e=>{
    touches.delete(e.pointerId);
    if(!drag||drag.pointer!==e.pointerId)return;
    const press=drag;
    drag=null;
    if(!press.moved&&press.tag)openDim(press.tag);
  };
  el.onpointercancel=el.onlostpointercapture=e=>{
    touches.delete(e.pointerId);
    if(drag?.pointer===e.pointerId)drag=null;
  };
  el.onpointermove=e=>{
    if(touches.has(e.pointerId)){
      const previous=touches.size===2?span():0;
      touches.set(e.pointerId,[e.clientX,e.clientY]);
      if(previous){scale(span()/previous);return;}
    }
    if (!drag||drag.pointer!==e.pointerId) return;
    if(!drag.moved&&Math.hypot(e.clientX-drag[0],e.clientY-drag[1])<5)return;
    drag.moved=true;
    angle=drag[2]+(e.clientX-drag[0])*.012;
    tilt=Math.min(1.53,Math.max(.08,drag[3]+(e.clientY-drag[1])*.01));paint();
  };
  function scale(f){zoom=Math.min(3,Math.max(.45,zoom*f));paint();}
  el.onwheel=e=>{e.preventDefault();scale(e.deltaY>0?.9:1.1);};
  document.querySelector('#solidTools').onclick=e=>{
    if(e.target.dataset.zoom) scale(+e.target.dataset.zoom);
    if(e.target.id==='homeShape'){angle=type==='chair'?.88:type==='profile'?1.03:.58;tilt=type==='chair'?.32:.46;zoom=1;paint();}
  };
  return (kind,p,commit)=>{
    if(typeof kind==='object'){p=kind;kind='irregular';}
    if(commit)apply=commit;
    const changed=type!==kind||prevMode!==p.mode;prevMode=p.mode;
    type=kind;params=p;editor.hidden=true;
    if(changed){
      angle=kind==='chair'?.88:kind==='profile'?1.03:.58;tilt=kind==='chair'?.32:.46;zoom=1;page=0;show=true;
    }
    const H=kind==='square'&&p.mode==='flat'?0:U.pos(p.H);
    if(kind==='irregular')model={...Outline.measure(p),H};
    else if(kind==='chair'||kind==='profile'){
      const f=Templates.front(p),max=Math.max(H,f);
      model=p.L>0&&p.W>0&&H>0?{chair:kind==='chair'?{...p,H:max,sections:[[0,100,f/max*100],[100,100,H/max*100]]}:p,H}:null;
    }else if(['rect','round','square'].includes(kind)){
      const round=kind==='round',width=U.pos(round?p.D:p.L),height=kind==='rect'?U.pos(p.W):width;
      const points=round?Array.from({length:64},(_,i)=>[Math.cos(i*Math.PI/32)*width/2,Math.sin(i*Math.PI/32)*width/2]):[[0,0],[width,0],[width,height],[0,height]];
      model=width&&height?{points,handles:round?[]:points,x:round?-width/2:0,y:round?-height/2:0,width,height,H}:null;
    }else model=null;
    toggle();
  };
})();
