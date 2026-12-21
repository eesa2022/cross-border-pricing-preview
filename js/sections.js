// Stations run from front to back. Percentages let the envelope be resized.
window.Sections = (() => {
  function valid(rows) {
    return Array.isArray(rows) && rows.length>=2 && rows.length<=40 &&
      rows.every((r,i)=>Array.isArray(r)&&r.length===3&&r.every(Number.isFinite)&&
        r[1]>0&&r[2]>0&&(i===0?r[0]===0:r[0]>rows[i-1][0])) &&
      rows.at(-1)[0]===100 && [1,2].every(j=>Math.max(...rows.map(r=>r[j]))===100);
  }
  const stations = p => (valid(p.sections)?p.sections:[[0,100,100],[100,100,100]])
    .map(([x,w,h])=>[x*p.L/100,w*p.W/100,h*p.H/100]);
  function panels(p,add,out){
    if(!(p.L>0&&p.W>0&&p.H>0)) return 0;
    const rows=stations(p), hem=Math.max(0,+p.hem||0);
    let edge=0;
    rows.forEach(([x,w,h],i)=>{
      if(i===0||i===rows.length-1){
        add('end'+i,i?'后幅':'前幅',w,h+hem,1);edge+=w;
      }
      if(!i)return;
      const [a,b,c]=rows[i-1], slope=Math.hypot(x-a,h-c),side=Math.hypot(x-a,(w-b)/2);
      add('roof'+i,'顶幅 '+i+'（修裁）',slope,Math.max(w,b),1);
      out.at(-1).netArea=slope*(w+b)/2;
      const half=Math.max(w,b)/2;
      out.at(-1).outline=[[0,half-b/2],[slope,half-w/2],[slope,half+w/2],[0,half+b/2]];
      add('wall'+i,'侧幅 '+i+'（左右修裁）',side,Math.max(h,c)+hem,2);
      out.at(-1).netArea=side*((h+c)/2+hem);
      const bottom=Math.max(c,h)+hem;
      out.at(-1).outline=[[0,bottom-c-hem],[side,bottom-h-hem],[side,bottom],[0,bottom]];
      out.at(-1).mirror=true;
      edge+=2*side;
    });
    return edge;
  }
  function svg(p,a=.8,t=.38,z=1,projected){
    if(!(p.L>0&&p.W>0&&p.H>0))return '';
    const c=Math.cos(a),s=Math.sin(a),st=Math.sin(t),ct=Math.cos(t);
    const rows=stations(p).map(([x,w,h])=>[[-w/2,0],[w/2,0],[w/2,h],[-w/2,h]].map(([u,v])=>{
      const y=p.L/2-x;
      return [u*c-y*s,(u*s+y*c)*st-v*ct];
    }));
    const bounds=j=>{const v=rows.flat().map(q=>q[j]);return [Math.min(...v),Math.max(...v)]};
    const [l,r]=bounds(0),[u,b]=bounds(1),k=z*Math.min(276/(r-l),180/(b-u));
    const poly=(pts,fill)=>'<polygon points="'+pts.map(([x,y])=>[160+(x-(l+r)/2)*k,107+(y-(u+b)/2)*k].join(',')).join(' ')+'" fill="'+fill+'" stroke="#135f59" stroke-linejoin="round"/>';
    projected?.(rows.map(row=>row.map(([x,y])=>[160+(x-(l+r)/2)*k,107+(y-(u+b)/2)*k])));
    if(c>0)rows.reverse();
    let html=poly(rows[0],'#70bdb3');
    for(let i=1;i<rows.length;i++){
      const q=rows[i-1],v=rows[i];
      const sides=[poly([q[0],q[3],v[3],v[0]],'#42998f'),poly([q[1],q[2],v[2],v[1]],'#28877d')];
      html+= (s>0?sides:sides.reverse()).join('')+poly([q[2],q[3],v[3],v[2]],'#b4ebdf');
    }
    return '<svg viewBox="0 0 320 215" role="img" aria-label="分段轮廓估算">'+html+poly(rows.at(-1),'#64c5b7')+'</svg>';
  }
  return {valid,stations,panels,svg};
})();
