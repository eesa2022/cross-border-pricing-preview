(function (g) {
  function parse(text) {
    const points = text.trim().split(/[;；\n]+/).filter(s => s.trim()).map(row => {
      const pair = row.trim().split(/[，,\s]+/).map(Number);
      if (pair.length !== 2 || pair.some(v => !Number.isFinite(v) || Math.abs(v) > 10000)) throw Error('每行填一对坐标，例如 120,60');
      return pair;
    });
    if (points.length > 1 && String(points[0]) === String(points.at(-1))) points.pop();
    const n = points.length;
    if (n < 3 || n > 40 || new Set(points.map(String)).size !== n) throw Error('请填写 3 至 40 个不同的顶点');
    const cross = ([x,y],[a,b],[c,d]) => (a-x)*(d-y)-(b-y)*(c-x);
    for (let i=0; i<n; i++) {
      const a=points[i], b=points[(i+1)%n];
      const next=points[(i+2)%n];
      if (!cross(a,b,next) && (b[0]-a[0])*(next[0]-b[0])+(b[1]-a[1])*(next[1]-b[1])<=0)
        throw Error('两条边重叠了，请移动这个点');
      for (let j=i+2; j<n; j++) {
        if (!i && j===n-1) continue;
        const c=points[j], d=points[(j+1)%n];
        const overlap = [0,1].every(k => Math.max(Math.min(a[k],b[k]),Math.min(c[k],d[k])) <= Math.min(Math.max(a[k],b[k]),Math.max(c[k],d[k])));
        if (overlap && cross(a,b,c)*cross(a,b,d)<=0 && cross(c,d,a)*cross(c,d,b)<=0) throw Error('轮廓不能交叉，请沿外沿依次填点');
      }
    }
    return points;
  }

  // 去掉相邻重合点、同一直线上的点（T 型左伸或右伸为 0 时退化成 L 形）
  function simplify(points) {
    let pts = points.filter((a,i) => { const b = points[(i+1)%points.length]; return Math.hypot(a[0]-b[0],a[1]-b[1]) > 0.05; });
    for (let changed = true; changed && pts.length > 3;) {
      changed = false;
      for (let i=0; i<pts.length; i++) {
        const a=pts[(i+pts.length-1)%pts.length], b=pts[i], c=pts[(i+1)%pts.length];
        if (Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])) < 1e-6) { pts.splice(i,1); changed = true; break; }
      }
    }
    return pts;
  }

  // Positive sagitta is along the left normal of the directed chord in XY.
  function segment(a,b,curve) {
    const dx=b[0]-a[0],dy=b[1]-a[1],d=Math.hypot(dx,dy);
    const xy=(x,y)=>[a[0]+(dx*x-dy*y)/d,a[1]+(dy*x+dx*y)/d];
    const mid=xy(d/2,0);
    if(!curve || curve.kind==='line') return {samples:[a],mid,length:d,area:0};
    const h=Number(curve.h), shift=Number(curve.shift||0);
    if(!Number.isFinite(h)||!Number.isFinite(shift)||Math.abs(h)>10000||Math.abs(shift)>10000)throw Error('控制点超出范围');
    const arc=curve.kind==='arc';
    const ctrl=xy(d/2+(arc?0:shift),arc?h:2*h);
    if(!h) return {samples:[a],mid,ctrl,length:d,area:0};
    let point,length,area,radius;
    if(arc) {
      if(Math.abs(h)>d/2+1e-6)throw Error('弧高不能超过边长的一半，请减小弧高或分段');
      radius=d*d/(8*Math.abs(h))+Math.abs(h)/2;
      const theta=4*Math.atan(2*h/d);
      length=radius*Math.abs(theta);
      area=-radius*radius*(theta-Math.sin(theta))/2;
      point=t=>{const u=(t-.5)*theta;return xy(d/2+Math.sign(h)*radius*Math.sin(u),h-2*Math.sign(h)*radius*Math.sin(u/2)**2);};
    } else {
      point=t=>xy(t*d+2*t*(1-t)*shift,4*h*t*(1-t));
      area=-2*d*h/3;
      const speed=t=>Math.hypot(d+2*(1-2*t)*shift,4*h*(1-2*t));
      length=speed(0)+speed(1);
      for(let i=1;i<128;i++)length+=(i%2?4:2)*speed(i/128);
      length/=384;
    }
    const samples=Array.from({length:32},(_,i)=>point(i/32));
    return {samples,mid:point(.5),ctrl,length,area,radius,point};
  }
  function curved(p,handles){
    const segments=handles.map((a,i)=>segment(a,handles[(i+1)%handles.length],p.curves?.[i]));
    const points=segments.flatMap(e=>e.samples);
    const cross=([x,y],[u,v],[a,b])=>(u-x)*(b-y)-(v-y)*(a-x);
    for(let i=0;i<points.length;i++){
      const a=points[i],b=points[(i+1)%points.length];
      for(let j=i+2;j<points.length;j++){
        if(!i&&j===points.length-1)continue;
        const c=points[j],d=points[(j+1)%points.length];
        if(Math.max(a[0],b[0])<Math.min(c[0],d[0])||Math.max(c[0],d[0])<Math.min(a[0],b[0])||
           Math.max(a[1],b[1])<Math.min(c[1],d[1])||Math.max(c[1],d[1])<Math.min(a[1],b[1]))continue;
        if(cross(a,b,c)*cross(a,b,d)<=0&&cross(c,d,a)*cross(c,d,b)<=0)throw Error('弧线与其他边相交，请调整');
      }
    }
    let area=0;
    const bounds=points.slice();
    handles.forEach((a,i)=>{
      const b=handles[(i+1)%handles.length],e=segments[i];
      area+=(a[0]*b[1]-b[0]*a[1])/2+e.area;
      if(e.point) for(const axis of [0,1]) for(const sign of [1,-1]){
        let l=0,r=1;
        for(let n=0;n<36;n++){
          const u=(2*l+r)/3,v=(l+2*r)/3;
          if(sign*e.point(u)[axis]>sign*e.point(v)[axis])r=v;else l=u;
        }
        bounds.push(e.point((l+r)/2));
      }
    });
    const xs=bounds.map(q=>q[0]),ys=bounds.map(q=>q[1]),x=Math.min(...xs),y=Math.min(...ys);
    return {points,handles,segments,edges:segments.map(e=>e.length),area:Math.abs(area),x,y,width:Math.max(...xs)-x,height:Math.max(...ys)-y};
  }

  function measure(p) {
    if(p.mode==='custom')return curved(p,parse(p.coords));
    const L=Math.max(1,+p.L), W=Math.max(1,+p.W);
    const depth=Math.min(W-0.1,Math.max(0.1,+p.depth));
    const stem=Math.min(L-0.2,Math.max(0.1,+p.stem));
    const left=Math.min(L-stem,Math.max(0,+p.left||0));
    const raw=p.mode==='custom' ? parse(p.coords) :
      [[0,0],[L,0],[L,depth],[left+stem,depth],[left+stem,W],[left,W],[left,depth],[0,depth]];
    const points=p.mode==='custom' ? raw : simplify(raw);
    const xs=points.map(a=>a[0]), ys=points.map(a=>a[1]);
    const x=Math.min(...xs), y=Math.min(...ys);
    let area=0;
    const edges=points.map(([a,b],i)=>{
      const [c,d]=points[(i+1)%points.length];
      area+=a*d-b*c;
      return Math.hypot(c-a,d-b);
    });
    return {points,handles:raw,edges,x,y,width:Math.max(...xs)-x,height:Math.max(...ys)-y,area:Math.abs(area)/2,depth,stem,left};
  }

  function draw(p, frame = measure(p), angle=0) {
    const m=frame, shape=measure(p);
    const c=Math.cos(angle),s=Math.sin(angle);
    const scale=Math.min(240/(m.width*Math.abs(c)+m.height*Math.abs(s)),135/(m.width*Math.abs(s)+m.height*Math.abs(c)),
      ...(m.segments||[]).filter(e=>e.ctrl).flatMap(({ctrl:[x,y]})=>
      [135/Math.abs(x-m.x-m.width/2),80/Math.abs(y-m.y-m.height/2)]));
    const plot=([x,y])=>{
      x-=m.x+m.width/2;y-=m.y+m.height/2;
      return [160+(c*x-s*y)*scale,100+(s*x+c*y)*scale];
    };
    const points = p.preview || shape.handles;
    const pts=points.map(plot);
    const editable = true;
    const edges = editable ? pts.map(([x,y], i) => {
      const j = (i+1) % pts.length;
      const [u,v] = pts[j];
      const edge=shape.segments?.[i];
      const [mx,my]=edge?plot(edge.mid):[(x+u)/2,(y+v)/2];
      const length = edge?.length ?? Math.hypot(points[j][0]-points[i][0], points[j][1]-points[i][1]);
      if (length < 0.05) return '';
      return `<g transform="translate(${mx} ${my})">
        <text y="-11" text-anchor="middle" font-size="10" fill="#1e40af" stroke="white" stroke-width="3" paint-order="stroke">${+length.toFixed(1)}</text>
        ${p.mode === "custom" && !edge?.ctrl ? `<g data-edge="${i}" style="cursor:grab"><circle r="7" fill="white" stroke="#365de0"/>
        <path d="M-3 0H3M0 -3V3" stroke="#365de0" stroke-width="1.5"/></g>` : ""}</g>`;
    }).join('') : '';
    const handles = pts.map(([x,y],i)=>`<g transform="translate(${x} ${y})" ${editable ? 'data-point="'+i+'" style="cursor:grab"' : ''}>
      <circle r="10" fill="#0f766e" stroke="white" stroke-width="1.5"/>
      <text y="3.5" font-size="10" fill="white" text-anchor="middle">${i+1}</text></g>`).join('');
    const controls=(shape.segments||[]).map((e,i)=>{
      if(!e.ctrl)return '';
      const [x,y]=plot(e.ctrl);
      return `<polyline points="${pts[i]} ${x},${y} ${pts[(i+1)%pts.length]}" fill="none" stroke="#b45309" stroke-dasharray="3 3" pointer-events="none"/><circle data-curve="${i}" cx="${x}" cy="${y}" r="7" fill="#f59e0b" stroke="#92400e" style="cursor:grab"/>`;
    }).join('');
    return `<svg viewBox="0 0 320 205" data-scale="${scale}" style="width:100%;${editable ? 'touch-action:none;user-select:none' : ''}" aria-label="顶面俯视图">
      <polygon points="${(shape.segments?shape.points.map(plot):pts).join(' ')}" fill="#dbeafe" stroke="#365de0" stroke-width="2"/>${edges}${controls}${handles}</svg>`;
  }

  function edit(host, p, commit, toast, live, select) {
    let drag;
    const rotate=a=>{
      host.angle=a;
      host.innerHTML=draw(p,undefined,a);
    };
    if(p.mode==='tee')document.querySelector('#teeTurns').onclick=e=>{
      const n=e.target.dataset.turn;
      if(n!=null&&!drag)rotate(+n?(host.angle||0)+n*Math.PI/2:0);
    };
    host.onpointerdown = event => {
      if(!drag && event.button===0 && p.mode==='tee' && event.target.matches('svg[data-scale] > polygon')){
        drag={id:event.pointerId,spin:true,x:event.clientX,angle:host.angle||0};
        host.setPointerCapture(event.pointerId);event.preventDefault();return;
      }
      const handle = event.target.closest('[data-point],[data-edge],[data-curve]');
      if (!handle || event.button !== 0 || drag) return;
      const frame = measure(p);
      const points = frame.handles.slice();
      const adding = handle.hasAttribute('data-edge');
      const control=handle.hasAttribute('data-curve');
      let i = Number(adding ? handle.dataset.edge : control?handle.dataset.curve:handle.dataset.point);
      const curves=(p.curves||[]).slice();
      const origin=control?frame.segments[i].ctrl:points[i];
      if (adding) {
        if (points.length >= 40) return toast('最多支持 40 个顶点');
        const next = points[(i+1)%points.length];
        const mid = points[i].map((v,k)=>(v+next[k])/2);
        points.splice(++i,0,mid); curves.splice(i,0,null);
      }
      const svg = host.querySelector('svg');
      const pixels = svg.getScreenCTM().a * Number(svg.dataset.scale);
      drag = {id:event.pointerId, x:event.clientX, y:event.clientY, frame, points, i, pixels, control, adding, curves, origin:adding?points[i]:origin};
      host.setPointerCapture(event.pointerId);
      event.preventDefault();
    };
    host.onpointermove = event => {
      if (!drag || event.pointerId !== drag.id) return;
      const {x,y,origin,pixels,points,i,frame} = drag;
      if(drag.spin)return rotate(drag.angle+(event.clientX-x)*.013);
      const a=host.angle||0,u=event.clientX-x,v=event.clientY-y;
      const dx=u*Math.cos(a)+v*Math.sin(a),dy=v*Math.cos(a)-u*Math.sin(a);
      if (!drag.moved && Math.hypot(dx,dy)<3) return;
      drag.moved = true;
      if (p.mode === 'tee') {
        const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
        let [left, right, top, bottom] = [0, frame.width, 0, frame.height];
        let innerLeft = frame.left, innerRight = frame.left + frame.stem, depth = frame.depth;
        const xNew = Math.round(origin[0]+dx/pixels);
        const yNew = Math.round(origin[1]+dy/pixels);
        if (i === 0 || i === 7) left = Math.min(xNew, innerLeft - 1);
        if (i === 1 || i === 2) right = Math.max(xNew, innerRight + 1);
        if (i === 3 || i === 4) innerRight = clamp(xNew, innerLeft + 1, right - 1);
        if (i === 5 || i === 6) innerLeft = clamp(xNew, left + 1, innerRight - 1);
        if (i < 2) top = Math.min(yNew, depth - 1);
        else if (i === 4 || i === 5) bottom = Math.max(yNew, depth + 1);
        else depth = clamp(yNew, 1, bottom - 1);
        drag.tee = {L:right-left, W:bottom-top, depth:depth-top, left:innerLeft-left, stem:innerRight-innerLeft};
        const preview = measure({...p,...drag.tee}).handles.map(([x,y])=>[x+left,y+top]);
        host.innerHTML = draw({...p,preview},frame,host.angle);
        live?.(drag.tee);
        return;
      }
      const q=[origin[0]+dx/pixels,origin[1]+dy/pixels].map(n=>Math.round(n*100)/100);
      if(drag.control){
        const a=points[i],b=points[(i+1)%points.length],u=b[0]-a[0],v=b[1]-a[1],d=Math.hypot(u,v);
        const kind=drag.curves[i].kind;
        const h=((q[1]-a[1])*u-(q[0]-a[0])*v)/d;
        drag.curves[i]={kind,h:kind==='arc'?Math.max(-d/2,Math.min(d/2,h)):h/2,shift:kind==='arc'?0:((q[0]-a[0])*u+(q[1]-a[1])*v)/d-d/2};
      }else points[i]=q;
      const next={coords:points.join('\n'),curves:drag.curves};
      try {
        host.innerHTML=draw({...p,...next},frame,host.angle);
        drag.next=next;drag.error=null;live?.(next);
      }catch(err){drag.error=err.message;}
    };
    host.onpointerup = event => {
      if (!drag || event.pointerId !== drag.id) return;
      const last = drag;
      drag = null;
      rotate(host.angle||0);
      if(last.spin)return;
      if(last.error){live?.(p);toast(last.error);}
      else if(last.moved)commit(last.tee||last.next);
      if(!last.error && (!last.adding || last.moved))select?.(last.i);
    };
    host.onpointercancel = host.onlostpointercapture = event => {
      if (drag && drag.id === event.pointerId) {
        drag = null;live?.(p);
        rotate(host.angle||0);
      }
    };
  }
  g.Outline={parse,measure,draw,edit};
})(window);
