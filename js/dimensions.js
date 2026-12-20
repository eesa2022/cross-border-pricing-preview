// Shared dimension descriptors for the rotatable cover preview. Units are cm.
window.CoverDimensions=(()=>{
  const mid=(a,b)=>a.map((x,i)=>(x+b[i])/2);

  function dimensions(type,p,model,project,rows,angle){
    const result=[];
    const add=(at,label,value,set,hint='')=>result.push({at,label,value,set:typeof set==='string'?(q,v)=>q[set]=v:set,hint});
    const height=()=> {
      const corner=model.points.map(pt=>[project(pt),project(pt,model.H)]).sort((a,b)=>b[0][0]-a[0][0])[0];
      add(mid(...corner),'高',model.H,'H');
    };
    if(type==='round'){
      add(project([0,0]),'直径',+p.D,'D');
      add(project([0,p.D/2]),'周长',Math.PI*p.D,(q,v)=>q.D=U.r2(v/Math.PI),'同步修改直径');
      height();
    }else if(type==='rect'||type==='square'){
      const pts=model.points.map(pt=>project(pt));
      add(mid(pts[0],pts[1]),type==='square'?'边长':'长',+p.L,'L');
      add(mid(pts[1],pts[2]),type==='square'?'边长':'宽',model.height,type==='square'?'L':'W');
      if(model.H)height();
    }else if(type==='irregular'){
      const m=model;
      if(p.mode==='tee'){
        const t=m.handles.map(pt=>project(pt));
        const lengths=[m.width,m.depth,m.width-m.left-m.stem,m.height-m.depth,m.stem,m.height-m.depth,m.left,m.depth];
        const fields=['总宽','梁深','右伸','竖长','竖宽','竖长','左伸','梁深'];
        lengths.forEach((v,i)=>{
          if(v<.001)return;
          add(mid(t[i],t[(i+1)%8]),fields[i],v,(q,n)=>{
            Object.assign(q,{L:m.width,W:m.height,left:m.left,stem:m.stem,depth:m.depth});
            if(i===0)q.L=n;
            else if(i===1||i===7)q.depth=n;
            else if(i===2)q.L=m.left+m.stem+n;
            else if(i===3||i===5)q.W=m.depth+n;
            else if(i===4)q.stem=n;
            else q.left=n;
            if(q.depth>=q.W||q.left+q.stem>q.L||q.stem>q.L-.2||q.W<1||q.L<1||q.depth>q.W-.1)throw Error('尺寸超出 T 型范围，请先增大总宽或总深');
          },i===2?'保持左伸和竖宽，调整总宽':i===3||i===5?'保持梁深，调整总深':'保持其他独立参数，自动更新相邻边');
        });
      }else{
        m.segments.forEach((edge,i)=>{
          const j=(i+1)%m.handles.length;
          add(project(edge.mid),(edge.ctrl?'弧':'边')+(i+1),edge.length,(q,v)=>{
            const points=m.handles.slice(),ratio=v/edge.length;
            points[j]=points[i].map((x,k)=>x+(points[j][k]-x)*ratio);
            if(edge.ctrl){
              const curve=q.curves[i];curve.h*=ratio;curve.shift=(curve.shift||0)*ratio;
            }
            q.coords=points.join(';');Outline.measure(q);
          },'固定点 '+(i+1)+'，沿原方向移动点 '+(j+1)+'，相邻边随之变化');
        });
      }
      height();
    }else if(type==='chair'||type==='profile'){
      const right=Math.sin(angle)>=0?1:0, top=3-right;
      if(type==='chair'){
        const [front,back]=rows,F=Templates.front(p);
        add(mid(front[0],front[1]),'宽',+p.W,'W');
        add(mid(front[right],back[right]),'深',+p.L,'L');
        add(mid(front[1-right],front[3-(1-right)]),+p.F?'前高':'前高估',F,'F');
        add(mid(back[right],back[top]),'后高',+p.H,'H');
        add(mid(front[top],back[top]),'斜长',Math.hypot(p.L,p.H-F),(q,v)=>{
          const dx=v*v-(q.H-F)**2;
          if(dx<=0)throw Error('斜长必须大于前后高差');
          q.L=U.r2(Math.sqrt(dx));
        },'保持前后高度，调整进深');
      }else{
        const st=Sections.stations(p);
        function change(i,axis){
          return (q,v)=>{
            const a=st.map(row=>row.slice());
            if(axis===0){
              for(let j=i;j<a.length;j++)a[j][0]+=v-(st[i][0]-st[i-1][0]);
            }else a[i][axis]=v;
            q.L=U.r2(a.at(-1)[0]);q.W=Math.max(...a.map(r=>r[1]));q.H=Math.max(...a.map(r=>r[2]));
            q.sections=a.map(([x,w,h],j)=>[j===a.length-1?100:x/q.L*100,w/q.W*100,h/q.H*100]);
            if(!Sections.valid(q.sections))throw Error('请检查截面间距');
          };
        }
        rows.forEach((r,i)=>{
          add(mid(r[2],r[3]),'宽'+(i+1),st[i][1],change(i,1));
          add(mid(r[right],r[top]),'高'+(i+1),st[i][2],change(i,2));
          if(!i)return;
          const a=st[i-1],b=st[i],dx=b[0]-a[0],dh=b[2]-a[2],dw=(b[1]-a[1])/2;
          add(mid(rows[i-1][right],r[right]),'底'+i,Math.hypot(dx,dw),(q,v)=>{
            if(v<=Math.abs(dw))throw Error('底边过短，无法保持当前宽度');
            change(i,0)(q,Math.sqrt(v*v-dw*dw));
          },'实际底边长，保持宽度并调整截面间距');
          add(mid(rows[i-1][top],r[top]),'斜'+i,Math.hypot(dx,dh,dw),(q,v)=>{
            const d=v*v-dh*dh-dw*dw;
            if(d<=0)throw Error('斜边过短，无法保持当前宽高');
            change(i,0)(q,Math.sqrt(d));
          },'保持截面宽高，调整该段间距');
        });
      }
    }
    return result;
  }
  return dimensions;
})();
