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
      if (!cross(a,b,points[(i+2)%n])) throw Error('请去掉同一直线上的多余顶点');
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

  function measure(p) {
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

  function draw(p, frame = measure(p)) {
    const m=frame, scale=Math.min(240/m.width,135/m.height);
    const points = p.preview || measure(p).handles;
    const pts=points.map(([x,y])=>[160+(x-m.x-m.width/2)*scale,100+(y-m.y-m.height/2)*scale]);
    const editable = true;
    const edges = editable ? pts.map(([x,y], i) => {
      const j = (i+1) % pts.length;
      const [u,v] = pts[j];
      const length = Math.hypot(points[j][0]-points[i][0], points[j][1]-points[i][1]);
      if (length < 0.05) return '';
      return `<g transform="translate(${(x+u)/2} ${(y+v)/2})">
        <text y="-11" text-anchor="middle" font-size="10" fill="#1e40af" stroke="white" stroke-width="3" paint-order="stroke">${+length.toFixed(1)}</text>
        ${p.mode === "custom" ? `<g data-edge="${i}" style="cursor:grab"><circle r="7" fill="white" stroke="#365de0"/>
        <path d="M-3 0H3M0 -3V3" stroke="#365de0" stroke-width="1.5"/></g>` : ""}</g>`;
    }).join('') : '';
    const handles = pts.map(([x,y],i)=>`<g transform="translate(${x} ${y})" ${editable ? 'data-point="'+i+'" style="cursor:grab"' : ''}>
      <circle r="10" fill="#0f766e" stroke="white" stroke-width="1.5"/>
      <text y="3.5" font-size="10" fill="white" text-anchor="middle">${i+1}</text></g>`).join('');
    return `<svg viewBox="0 0 320 205" data-scale="${scale}" style="width:100%;${editable ? 'touch-action:none;user-select:none' : ''}" aria-label="顶面俯视图">
      <polygon points="${pts.join(' ')}" fill="#dbeafe" stroke="#365de0" stroke-width="2"/>${edges}${handles}</svg>`;
  }

  function edit(host, p, commit, toast) {
    let drag;
    host.onpointerdown = event => {
      const handle = event.target.closest('[data-point],[data-edge]');
      if (!handle || event.button !== 0 || drag) return;
      const frame = measure(p);
      const points = frame.handles.slice();
      const adding = handle.hasAttribute('data-edge');
      let i = Number(adding ? handle.dataset.edge : handle.dataset.point);
      if (adding) {
        if (points.length >= 40) return toast('最多支持 40 个顶点');
        const next = points[(i+1)%points.length];
        const mid = points[i].map((v,k)=>(v+next[k])/2);
        points.splice(++i,0,mid);
      }
      const svg = host.querySelector('svg');
      const pixels = svg.getScreenCTM().a * Number(svg.dataset.scale);
      drag = {id:event.pointerId, x:event.clientX, y:event.clientY, frame, points, i, pixels, origin:points[i]};
      host.setPointerCapture(event.pointerId);
      event.preventDefault();
    };
    host.onpointermove = event => {
      if (!drag || event.pointerId !== drag.id) return;
      const {x,y,origin,pixels,points,i,frame} = drag;
      const dx = event.clientX-x, dy = event.clientY-y;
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
        host.innerHTML = draw({...p,preview},frame);
        return;
      }
      points[i] = [Math.round(origin[0]+dx/pixels), Math.round(origin[1]+dy/pixels)];
      host.innerHTML = draw({...p,preview:points},frame);
    };
    host.onpointerup = event => {
      if (!drag || event.pointerId !== drag.id) return;
      const last = drag;
      drag = null;
      host.innerHTML = draw(p);
      if (last.moved) commit(last.tee || last.points.join('\n'));
    };
    host.onpointercancel = host.onlostpointercapture = event => {
      if (drag && drag.id === event.pointerId) {
        drag = null;
        host.innerHTML = draw(p);
      }
    };
  }
  g.Outline={parse,measure,draw,edit};
})(window);
