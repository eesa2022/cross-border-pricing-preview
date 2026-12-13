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

  function measure(p) {
    const L=Math.max(1,+p.L), W=Math.max(1,+p.W);
    const depth=Math.min(W-0.1,Math.max(0.1,+p.depth));
    const stem=Math.min(L-0.2,Math.max(0.1,+p.stem));
    const left=Math.min(L-stem-0.1,Math.max(0.1,+p.left));
    const points=p.mode==='custom' ? parse(p.coords) :
      [[0,0],[L,0],[L,depth],[left+stem,depth],[left+stem,W],[left,W],[left,depth],[0,depth]];
    const xs=points.map(a=>a[0]), ys=points.map(a=>a[1]);
    const x=Math.min(...xs), y=Math.min(...ys);
    let area=0;
    const edges=points.map(([a,b],i)=>{
      const [c,d]=points[(i+1)%points.length];
      area+=a*d-b*c;
      return Math.hypot(c-a,d-b);
    });
    return {points,edges,x,y,width:Math.max(...xs)-x,height:Math.max(...ys)-y,area:Math.abs(area)/2,depth,stem,left};
  }

  function draw(p) {
    const m=measure(p), scale=Math.min(260/m.width,155/m.height);
    const pts=m.points.map(([x,y])=>[160+(x-m.x-m.width/2)*scale,100+(y-m.y-m.height/2)*scale]);
    return `<svg viewBox="0 0 320 205" style="width:100%" aria-label="顶面俯视图"><polygon points="${pts.join(' ')}" fill="#dbeafe" stroke="#365de0" stroke-width="2"/>${pts.map(([x,y],i)=>`<circle cx="${x}" cy="${y}" r="7" fill="#0f766e"/><text x="${x}" y="${y+3}" font-size="9" fill="white" text-anchor="middle">${i+1}</text>`).join('')}</svg>`;
  }
  g.Outline={parse,measure,draw};
})(window);
