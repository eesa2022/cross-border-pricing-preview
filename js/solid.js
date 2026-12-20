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
  function paint() {
    if(model.chair){el.innerHTML=window.chairSVG(model.chair,angle,tilt,zoom);return;}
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
  }
  function toggle() {
    el.hidden = !model || !show;
    flat.hidden = !!model?.chair;
    document.querySelector('#switchShape').hidden=!!model?.chair;
    document.querySelector('#solidBar').hidden = !model;
    document.querySelector('#solidTools').hidden = el.hidden;
    document.querySelector('#switchShape').textContent = show?'收起 3D':'查看 3D 立体图';
    document.querySelector('#shapeHint').textContent = !model?'':show?'拖动旋转 · 滚轮缩放'+(model.H?'':' · 罩高为零，当前为平面'):'拖动编号点调整轮廓';
    if (!el.hidden) paint();
  }
  document.querySelector('#switchShape').onclick=()=>{show=!show;toggle();};
  el.onpointerdown=e=>{el.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,angle,tilt];};
  el.onlostpointercapture=()=>drag=null;
  el.onpointermove=e=>{
    if (!drag) return;
    angle=drag[2]+(e.clientX-drag[0])*.012;
    tilt=Math.min(1.53,Math.max(.08,drag[3]+(e.clientY-drag[1])*.01));paint();
  };
  function scale(f){zoom=Math.min(3,Math.max(.45,zoom*f));paint();}
  el.onwheel=e=>{e.preventDefault();scale(e.deltaY>0?.9:1.1);};
  document.querySelector('#solidTools').onclick=e=>{
    if(e.target.dataset.zoom) scale(+e.target.dataset.zoom);
    if(e.target.id==='homeShape'){angle=model.chair?.88:.58;tilt=model.chair?.32:.62;zoom=1;paint();}
  };
  return (p,chair)=>{if(chair && !model?.chair){angle=.88;tilt=.32;zoom=1;}if(chair || model?.chair) show=true;model=chair?{chair,H:chair.H}:p?{...window.Outline.measure(p),H:Math.max(0,+p.H||0)}:null;toggle();};
})();
