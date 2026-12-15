/* 异形罩子的轮廓：
 * - 按侧面轮廓（椅子罩 chair / 自定义侧面 profile）：两片侧片 = 侧面轮廓，围条从前面绕过顶面到后面，宽 = 罩宽 W。
 *   侧面坐标 X = 从前往后的进深，Y = 离地高度（向上为正），贴地的边是罩口。
 * - 按顶面轮廓（T 型 tee / 自定义顶面 custom）：顶片 = 顶面轮廓，侧围沿每条边一圈，高 = 罩高 H。
 *   顶面坐标 X 向右、Y 向下（向前）为正。 */
(function (g) {
  const PROFILE = ['chair', 'profile'];
  const isProfile = (p) => PROFILE.includes(p.mode);

  function parse(text, opts = {}) {
    const points = String(text).trim().split(/[;；\n]+/).filter(s => s.trim()).map(row => {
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
    if (opts.profile) {
      const y0 = Math.min(...points.map(p => p[1]));
      const ground = points.some((a, i) => { const b = points[(i+1)%n]; return a[1] - y0 < 0.05 && b[1] - y0 < 0.05; });
      if (!ground) throw Error('侧面轮廓要有一条贴地的底边（两个顶点的 Y 都是 0）');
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

  const num = (v, d = 0) => (Number.isFinite(+v) && +v >= 0 && v !== '' ? +v : d);
  const r2 = (v) => Math.round(v * 100) / 100;

  /* 椅子罩的侧面轮廓：前高 F，座深 S（0 = 前沿直接斜到靠背顶），靠背顶厚 T，进深 D，后高 H */
  function chairPoints(p) {
    const D = Math.max(1, num(p.cd, 86)), H = Math.max(1, num(p.ch, 98));
    const F = Math.min(H, Math.max(1, num(p.cf, 60)));
    const T = Math.min(D - 1, num(p.ct));
    const S = Math.min(D - T - 1, num(p.cs));
    const pts = [[0,0],[0,F]];
    if (S > 0) pts.push([S,F]);
    pts.push([D-T,H]);
    if (T > 0) pts.push([D,H]);
    pts.push([D,0]);
    return simplify(pts.map(a => a.map(r2)));
  }

  /* 侧面轮廓：贴地边是罩口，其余边按顺序连成围条（通常一条：前片 → 顶 → 后片） */
  function profileMeasure(p) {
    const handles = p.mode === 'chair' ? chairPoints(p) : parse(p.prof, { profile: true });
    let points = handles.slice();
    const y0 = Math.min(...points.map(a => a[1])), x0 = Math.min(...points.map(a => a[0]));
    points = points.map(([x,y]) => [x-x0, y-y0]);
    let area2 = 0;
    points.forEach(([a,b],i) => { const [c,d] = points[(i+1)%points.length]; area2 += a*d-b*c; });
    if (area2 > 0) points.reverse(); // 统一成：从前沿贴地点往上、往后、再往下（X 向后、Y 向上时为顺时针）
    const n = points.length;
    const edges = points.map((a, i) => { const b = points[(i+1)%n]; return Math.hypot(b[0]-a[0], b[1]-a[1]); });
    const bottom = (i) => points[i][1] < 0.05 && points[(i+1)%n][1] < 0.05;
    const start = [...Array(n).keys()].find(bottom);
    const chains = []; let cur = null;
    for (let k = 1; k <= n; k++) {
      const i = (start + k) % n;
      if (bottom(i)) { if (cur) { chains.push(cur); cur = null; } continue; }
      (cur = cur || []).push(i);
    }
    if (cur) chains.push(cur);
    const xs = points.map(a=>a[0]), ys = points.map(a=>a[1]);
    return {
      points, handles, edges, chains, bottom,
      depth: Math.max(...xs), height: Math.max(...ys), width: Math.max(1, num(p.cw, 76)),
      area: Math.abs(area2) / 2,
      bottomLen: edges.reduce((s, l, i) => s + (bottom(i) ? l : 0), 0),
      bandLen: chains.flat().reduce((s, i) => s + edges[i], 0),
    };
  }

  /* 围片名称：竖边 = 前片 / 后片，水平 = 座面片 / 顶片，其余 = 斜面片；重名时加序号 */
  function bandNames(m) {
    const n = m.points.length;
    const flat = m.chains.map(chain => chain.map((i, k) => {
      const a = m.points[i], b = m.points[(i+1)%n];
      const dx = b[0]-a[0], dy = b[1]-a[1];
      if (Math.abs(dx) < 0.5) return k === 0 ? '前片' : k === chain.length-1 ? '后片' : '立片';
      if (Math.abs(dy) < 0.5) return a[1] < m.height - 0.5 ? '座面片' : '顶片';
      return '斜面片';
    }));
    const count = {}, seen = {};
    flat.flat().forEach(s => (count[s] = (count[s] || 0) + 1));
    return flat.map(c => c.map(s => count[s] > 1 ? s + ((seen[s] = (seen[s] || 0) + 1)) : s));
  }

  function measure(p) {
    if (isProfile(p)) return profileMeasure(p);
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

  /* ---------- 立体示意（斜二测）：u 横向、y 高度、z 往后 ---------- */
  const COS = Math.cos(Math.PI/6), SIN = Math.sin(Math.PI/6), K = 0.55;
  const proj = ([u, y, z]) => [u + z*K*COS, -y - z*K*SIN];         // 顶面罩：正面朝前，进深往右上
  const sideProj = ([u, y, z]) => [z - u*K*COS, -y - u*K*SIN];    // 椅子罩：侧片正对着看，罩宽往左上
  const f1 = (v) => +(+v).toFixed(1);

  function solid(faces, box, labels, pj = proj) {
    const all = faces.flatMap(f => f.pts.map(pj));
    const minX = Math.min(...all.map(a=>a[0])), maxX = Math.max(...all.map(a=>a[0]));
    const minY = Math.min(...all.map(a=>a[1])), maxY = Math.max(...all.map(a=>a[1]));
    const s = Math.min(box.w/(maxX-minX || 1), box.h/(maxY-minY || 1));
    const ox = box.x + (box.w - (maxX-minX)*s)/2 - minX*s, oy = box.y + (box.h - (maxY-minY)*s)/2 - minY*s;
    const scr = (pt) => { const [x, y] = pj(pt); return [ox + x*s, oy + y*s]; };
    let out = '';
    faces.forEach(f => {
      const d = f.pts.map(scr).map(a => a.map(v => v.toFixed(1)).join(',')).join(' ');
      out += f.hidden ? `<polygon points="${d}" fill="none" stroke="#93a8ee" stroke-width="1" stroke-dasharray="4 3"/>`
        : `<polygon points="${d}" fill="${f.fill}" stroke="${f.line || '#3b63e0'}" stroke-width="${f.line ? 2.4 : 1.8}" stroke-linejoin="round"/>`;
    });
    (labels || []).forEach(([pt, text, color, anchor, dx = 0, dy = 0]) => {
      const [x, y] = scr(pt);
      out += `<text x="${(x+dx).toFixed(1)}" y="${(y+dy).toFixed(1)}" fill="${color}" font-size="12" font-weight="700" text-anchor="${anchor || 'start'}" stroke="white" stroke-width="3" paint-order="stroke">${text}</text>`;
    });
    return out;
  }

  /* 侧面轮廓沿罩宽拉伸：近侧片按真实形状正对着画，前片和顶面往左上退；侧片外沿深色线 = 嵌条 */
  function profileSolid(m, box) {
    const W = m.width, P = m.points, n = P.length;
    const band = m.chains.flat().map(i => {
      const a = P[i], b = P[(i+1)%n];
      const up = b[0] - a[0] > 0.01;           // 往后走 → 朝上的顶面
      const front = Math.abs(b[0]-a[0]) < 0.01 && b[1] > a[1]; // 往上走的竖边 → 朝前
      const fill = up ? '#dfe8fd' : '#eff4ff';
      return { pts: [[0,a[1],a[0]],[W,a[1],a[0]],[W,b[1],b[0]],[0,b[1],b[0]]], fill, hidden: !(up || front), z: (a[0]+b[0])/2 };
    });
    const faces = [
      { pts: P.map(([z,y]) => [W,y,z]), hidden: true },
      ...band.filter(f => f.hidden), ...band.filter(f => !f.hidden).sort((a,b) => b.z - a.z),
      { pts: P.map(([z,y]) => [0,y,z]), fill: '#c6d6fb', line: '#1e3a8a' },
    ];
    const front = P.filter(a => a[0] < 0.05).reduce((s, a) => Math.max(s, a[1]), 0);
    return solid(faces, box, [
      [[W/2,0,0], 'W='+f1(W), '#c2410c', 'end', -8, 4],
      [[0,0,m.depth/2], 'D='+f1(m.depth), '#7c3aed', 'middle', 0, 16],
      [[0,m.height/2,m.depth], 'H='+f1(m.height), '#15803d', 'start', 6, 0],
      ...(front > 0 && front < m.height - 0.5 ? [[[0,front/2,0], '前高 '+f1(front), '#1d4ed8', 'start', 6, 0]] : []),
    ], sideProj);
  }

  /* 顶面轮廓往下拉伸成罩子：侧围 + 顶片 */
  function plateSolid(m, H, box) {
    const P = m.points, n = P.length, maxY = m.y + m.height;
    const at = ([x, y], h) => [x - m.x, h, maxY - y];
    const walls = H > 0 ? P.map((a, i) => {
      const b = P[(i+1)%n];
      return { pts: [at(a,0), at(b,0), at(b,H), at(a,H)], fill: Math.abs(b[0]-a[0]) > Math.abs(b[1]-a[1]) ? '#eff4ff' : '#c6d6fb', z: maxY - (a[1]+b[1])/2 };
    }).sort((a, b) => b.z - a.z) : [];
    const faces = [...walls, { pts: P.map(a => at(a, H)), fill: '#dfe8fd' }];
    return solid(faces, box, [
      [[m.width/2,0,0], 'L='+f1(m.width), '#1d4ed8', 'middle', 0, 16],
      [[m.width,0,m.height/2], 'W='+f1(m.height), '#c2410c', 'start', 6, 14],
      ...(H > 0 ? [[[m.width,H,m.height], 'H='+f1(H), '#15803d', 'start', 6, 0]] : []),
    ]);
  }

  const FONT = `font-family="-apple-system,'PingFang SC','Microsoft YaHei',sans-serif"`;

  /* 椅子罩：只画立体图；其余：可拖动的平面图（侧面或顶面）+ 下方立体效果 */
  function draw(p, frame = measure(p)) {
    const m = frame, prof = isProfile(p);
    if (p.mode === 'chair') return `<svg viewBox="0 0 320 215" xmlns="http://www.w3.org/2000/svg" ${FONT} style="width:100%" role="img" aria-label="椅子罩立体示意图">${profileSolid(m, { x: 34, y: 12, w: 236, h: 178 })}</svg>`;
    const pts0 = p.preview || m.handles;
    const xs = pts0.map(a=>a[0]), ys = pts0.map(a=>a[1]);
    const bx = Math.min(...xs), by = Math.min(...ys);
    const bw = Math.max(...xs) - bx || 1, bh = Math.max(...ys) - by || 1;
    const fw = prof ? m.depth : m.width;
    const scale = Math.min(240/fw, 135/m.height);
    const sx = (x) => 160 + (x - bx - bw/2)*scale;
    const sy = (y) => prof ? 105 + (bh/2 - (y - by))*scale : 105 + (y - by - bh/2)*scale;
    const pts = pts0.map(([x,y]) => [sx(x), sy(y)]);
    const gy = sy(by).toFixed(1);
    const ground = prof ? `<line x1="10" x2="310" y1="${gy}" y2="${gy}" stroke="#94a3b8" stroke-width="1" stroke-dasharray="5 3"/><text x="12" y="${(+gy+13).toFixed(1)}" font-size="10" fill="#64748b">地面 · 罩口</text>` : '';
    const edges = pts.map(([x,y], i) => {
      const j = (i+1) % pts.length;
      const [u,v] = pts[j];
      const length = Math.hypot(pts0[j][0]-pts0[i][0], pts0[j][1]-pts0[i][1]);
      if (length < 0.05) return '';
      return `<g transform="translate(${(x+u)/2} ${(y+v)/2})">
        <text y="-11" text-anchor="middle" font-size="10" fill="#1e40af" stroke="white" stroke-width="3" paint-order="stroke">${+length.toFixed(1)}</text>
        ${p.mode !== 'tee' ? `<g data-edge="${i}" style="cursor:grab"><circle r="7" fill="white" stroke="#365de0"/>
        <path d="M-3 0H3M0 -3V3" stroke="#365de0" stroke-width="1.5"/></g>` : ''}</g>`;
    }).join('');
    const handles = pts.map(([x,y],i)=>`<g transform="translate(${x} ${y})" data-point="${i}" style="cursor:grab">
      <circle r="10" fill="#0f766e" stroke="white" stroke-width="1.5"/>
      <text y="3.5" font-size="10" fill="white" text-anchor="middle">${i+1}</text></g>`).join('');
    const title = `<text x="8" y="14" font-size="11" fill="#475569">${prof ? '侧面轮廓 · 拖动编号点（X 往后，Y 往上）' : '顶面俯视 · 拖动编号点'}</text>`;
    const solidView = `<line x1="10" x2="310" y1="214" y2="214" stroke="#e2e8f0"/><text x="8" y="230" font-size="11" fill="#475569">立体效果</text>` +
      (prof ? profileSolid(m, { x: 40, y: 238, w: 230, h: 124 }) : plateSolid(m, Math.max(0, +p.H || 0), { x: 40, y: 238, w: 230, h: 124 }));
    return `<svg viewBox="0 0 320 390" data-scale="${scale}" xmlns="http://www.w3.org/2000/svg" ${FONT} style="width:100%;touch-action:none;user-select:none" aria-label="异形罩子轮廓编辑">
      ${title}${ground}<polygon points="${pts.join(' ')}" fill="#dbeafe" stroke="#365de0" stroke-width="2"/>${edges}${handles}${solidView}</svg>`;
  }

  function edit(host, p, commit, toast) {
    let drag;
    host.onpointerdown = event => {
      const handle = event.target.closest('[data-point],[data-edge]');
      if (!handle || event.button !== 0 || drag || p.mode === 'chair') return;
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
      try { host.setPointerCapture(event.pointerId); } catch (e) { /* 合成事件没有真实指针 */ }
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
      // 侧面轮廓：Y 向上为正，且不能低于地面
      points[i] = p.mode === 'profile'
        ? [Math.round(origin[0]+dx/pixels), Math.max(0, Math.round(origin[1]-dy/pixels))]
        : [Math.round(origin[0]+dx/pixels), Math.round(origin[1]+dy/pixels)];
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

  /* 当前形状的一句话说明 */
  function caption(p) {
    const m = measure(p);
    if (isProfile(p)) {
      const front = m.points.filter(a => a[0] < 0.05).reduce((s, a) => Math.max(s, a[1]), 0);
      return `${p.mode === 'chair' ? '椅子罩' : '侧面轮廓罩'} · 宽${f1(m.width)}×深${f1(m.depth)}×高${f1(m.height)} cm${front > 0 && front < m.height - 0.5 ? ' · 前高 ' + f1(front) : ''} · 围条 ${f1(m.bandLen)} cm`;
    }
    return `${p.mode === 'tee' ? 'T 型' : m.edges.length+' 边形'}罩 · ${f1(m.width)}×${f1(m.height)}×高${p.H} cm · 周长 ${m.edges.reduce((a,b)=>a+b,0).toFixed(1)} cm`;
  }

  g.Outline={parse,measure,draw,edit,caption,isProfile,chairPoints,bandNames};
})(window);
