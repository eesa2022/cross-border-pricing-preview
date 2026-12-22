/* 模块 01：款式与参数化结构模板 → 初始裁片
 * 约定：裁片 l = 经向（沿布卷长度方向），w = 纬向（横跨门幅方向），单位 cm，均为净尺寸；
 * 缝份由裁片自身的 seam 字段统一加上（折边侧不另加缝份）。 */
(function (g) {
  'use strict';
  const { pos } = g.U;

  const ICON = {
    chair: '<path d="M4 16l13-11 15 4-12 11zM4 16v13l16 4V20M32 9v17l-12 7"/>',
    irregular: '<path d="M3 6h30v9H21v16H12V15H3Z"/>',
    square: '<path d="M6 13l12-6 12 6-12 6z"/><path d="M6 13v12l12 6 12-6V13"/><path d="M18 19v12"/>',
    rect: '<path d="M3 14l11-5 19 5-11 5z"/><path d="M3 14v11l19 5 11-5V14"/><path d="M22 19v11"/>',
    round: '<ellipse cx="18" cy="11" rx="12" ry="5"/><path d="M6 11v14c0 2.8 5.4 5 12 5s12-2.2 12-5V11"/>',
    bag: '<rect x="7" y="13" width="22" height="17" rx="2"/><path d="M13 13V9a5 5 0 0 1 10 0v4"/>',
    cushion: '<path d="M4 16l12-6 16 6-12 6z"/><path d="M4 16v5l16 6 12-6v-5"/><path d="M20 22v5"/>',
    storage: '<path d="M9 11h18l2 18a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z"/><path d="M8 11c2-3 18-3 20 0"/><path d="M14 8l-2-3M22 8l2-3"/>',
  };

  /* fields: [键, 标签, 仅在某开关开启时显示] */
  const TYPES = {
    square: {
      name: '正方形罩子', hint: '平面盖布 / 立体方罩',
      switches: [['mode', '结构', [['3d', '立体方罩'], ['flat', '平面盖布']]]],
      fields: [['L', '边长 L'], ['H', '高度 H', 'mode:3d'], ['hem', '折边（立体罩为底边，盖布为四周）']],
    },
    rect: {
      name: '长方形罩子', hint: '家具罩、设备防尘罩',
      fields: [['L', '长 L'], ['W', '宽 W'], ['H', '高 H'], ['hem', '底边折边']],
    },
    round: {
      name: '圆形罩子', hint: '圆桌罩、烤炉罩',
      fields: [['D', '直径 D'], ['H', '高 H'], ['hem', '底边折边']],
    },
    bag: {
      name: '包 / 手提袋', hint: '托特包、工具包',
      switches: [['body', '主体大身', [['split', '前后+底拼接'], ['fold', '一体折底']]]],
      toggles: [['lining', '加里布/内衬'], ['pockets', '外贴袋 + 内插袋'], ['handles', '本布提手'], ['zipper', '拉链顶盖']],
      fields: [['L', '长 L（袋口）'], ['W', '宽 W（侧宽）'], ['H', '高 H'], ['handleLen', '提手长', 'handles'], ['handleW', '提手成品宽', 'handles']],
    },
    cushion: {
      name: '垫子', hint: '坐垫、飘窗垫、沙发套',
      toggles: [['cushionZip', '后围边装拉链']],
      fields: [['L', '长 L'], ['W', '宽 W'], ['H', '厚度 H']],
    },
    storage: {
      name: '收纳袋', hint: '抽绳束口袋、被子袋',
      fields: [['L', '长 L'], ['W', '宽 W（0 = 扁袋）'], ['H', '高 H'], ['casing', '抽绳/折边预留']],
    },
  };

  TYPES.profile = {name:'异形罩 · 分段轮廓',fields:[['L','轴向总长'],['W','最大宽'],['H','最高点'],['hem','底边折边']]};
  TYPES.chair = {
    name:'异形罩 · 斜背椅罩', hint:'摇椅、旋转椅',
    fields:[['L','进深 D'],['W','正面宽 W'],['H','后高 H'],['F','前高（0 自动估算）'],['hem','底边折边']]
  };
  const front = p => pos(p.F) || Math.round(pos(p.H)*65)/100;
  TYPES.irregular = {
    name: '异形罩', hint: '分段 / 斜背 / 多边形',
    switches: [['mode','顶面轮廓',[['tee','T 型'],['custom','自定义直线 / 弧线']]]],
    fields: [['L','横梁总宽','mode:tee'],['W','整体进深','mode:tee'],['depth','横梁进深','mode:tee'],['stem','竖身宽度','mode:tee'],['left','左侧伸出','mode:tee'],['H','罩高 H'],['hem','底边折边']],
  };
  const DEFAULT_PARAMS = {
    profile:{L:150,W:80,H:100,hem:4,sections:[[0,75,60],[45,100,100],[100,90,95]]},
    chair: {L:85,W:75,H:98,F:0,hem:4},
    irregular: {mode:'tee', L:140,W:100,depth:40,stem:50,left:30,H:70,hem:4,coords:'0,0; 120,0; 140,50; 90,100; 0,80'},
    square: { L: 100, H: 70, hem: 4, mode: '3d' },
    rect: { L: 180, W: 120, H: 74, hem: 4 },
    round: { D: 120, H: 70, hem: 4 },
    bag: { L: 40, W: 12, H: 35, handleLen: 60, handleW: 3, body: 'split', lining: true, pockets: false, handles: true, zipper: false },
    cushion: { L: 60, W: 60, H: 8, cushionZip: true },
    storage: { L: 60, W: 30, H: 45, casing: 4 },
  };

  /* 换款时默认启用的“随尺寸”辅料（按 auto 键） */
  const DEFAULT_ACC = {
    profile:['binding'], chair: ['binding'], irregular: ['binding'], square: ['binding'], rect: ['binding'], round: ['binding'],
    bag: ['webbing', 'zipper'], cushion: ['zipper'], storage: ['drawstring'],
  };

  function generate(type, p) {
    const L = pos(p.L), W = pos(p.W), H = pos(p.H), D = pos(p.D), hem = pos(p.hem);
    const out = [];
    const add = (key, name, l, w, qty, fabric = 'main', shape = 'rect') => {
      if (l > 0 && w > 0 && qty > 0) out.push({ key, name, l, w, qty, fabric, shape });
    };
    const hints = {}; // 随尺寸的辅料建议用量（cm）
    let needLining = false;

    switch (type) {
      case 'irregular': {
        const m = g.Outline.measure(p);
        // 罩高为 0 是平面盖布：四周都要折边，外接矩形每边加一道折边
        const edgeHem = H > 0 ? 0 : hem;
        add('top', H === 0 ? '异形盖布（外接矩形含四周折边，按轮廓修裁）' : '异形顶面（外接矩形，按轮廓修裁）', m.width + 2 * edgeHem, m.height + 2 * edgeHem, 1);
        if(!out.length) break;
        // 异形折边按周长带及四角余量估重，上限为备料矩形。
        const perimeter=m.edges.reduce((a,b)=>a+b,0);
        out[0].netArea = m.area;
        out[0].weightArea = Math.min(out[0].l*out[0].w,m.area+perimeter*edgeHem+4*edgeHem*edgeHem);
        out[0].outline = m.points.map(([x,y])=>[x-m.x+edgeHem,y-m.y+edgeHem]);
        if (!H) Object.assign(out[0],{flat:true,finishedPerimeter:perimeter});
        if (H > 0) m.edges.forEach((length,i) => add('edge'+i, (m.segments?.[i]?.ctrl?'弧边侧围 ':'侧围 ')+(i+1)+'–'+((i+1)%m.edges.length+1), length, H+hem, 1));
        hints.binding = m.edges.reduce((sum,n)=>sum+n,0);
        break;
      }
      case 'square':
        if (p.mode === 'flat') {
          if(!L)break;
          add('top', '盖布（四周含折边）', L + 2 * hem, L + 2 * hem, 1);
          Object.assign(out[0],{flat:true,finishedPerimeter:4*L,netArea:L*L,weightArea:(L+2*hem)**2});
        } else {
          add('top', '顶面', L, L, 1);
          add('side', '侧面', L, H + hem, 4);
        }
        hints.binding = 4 * L;
        break;
      case 'profile':
        hints.binding=Sections.panels(p,add,out);
        break;
      case 'chair': {
        const F = front(p);
        add('slope','斜顶面', Math.hypot(L,H-F),W,1);
        add('front','前幅',W,F+hem,1);
        add('back','后幅',W,H+hem,1);
        add('sides','梯形侧幅（对称修裁）',L,Math.max(F,H)+hem,2);
        if (out.at(-1)?.key==='sides') {
          const side=out.at(-1);
          side.netArea=L*((F+H)/2+hem);
          side.outline=[[0,side.w-F-hem],[L,side.w-H-hem],[L,side.w],[0,side.w]];
          side.mirror=true;
        }
        hints.binding=2*(L+W);
        break;
      }
      case 'rect':
        add('top', '顶面', L, W, 1);
        add('fb', '前后面', L, H + hem, 2);
        add('lr', '左右面', W, H + hem, 2);
        hints.binding = 2 * (L + W);
        break;
      case 'round':
        add('top', '顶圆', D, D, 1, 'main', 'circle');
        add('band', '侧围（含 3cm 接缝搭位）', Math.PI * D + 3, H + hem, 1);
        hints.binding = Math.PI * D;
        break;
      case 'bag': {
        const body = [];
        if (p.body === 'fold') {
          body.push(['body', '大身（一体折底）', L, 2 * H + W, 1]);
          if (W > 0) body.push(['gus', '侧片', W, H, 2]);
        } else {
          body.push(['fb', '前后片', L, H, 2]);
          if (W > 0) body.push(['bottom', '底片', L, W, 1], ['gus', '侧片', W, H, 2]);
        }
        body.forEach((b) => add(b[0], b[1], b[2], b[3], b[4], 'main'));
        if (p.lining) {
          needLining = true;
          body.forEach((b) => add('lin_' + b[0], '里布·' + b[1], b[2], b[3], b[4], 'lining'));
        }
        if (p.pockets) {
          add('pocket', '外贴袋', Math.round(L * 0.7), Math.round(H * 0.55), 1, 'main');
          add('slip', '内插袋（对折）', Math.round(L * 0.6), Math.round(H * 0.4) * 2, 1, p.lining ? 'lining' : 'main');
        }
        if (p.handles) {
          add('handle', '本布提手（四折）', pos(p.handleLen, 60), pos(p.handleW, 3) * 4, 2, 'main');
        } else {
          hints.webbing = 2 * 60 + 8; // 无本布提手时用织带提手
        }
        if (p.zipper) {
          add('zip', '拉链顶盖', L, W / 2 + 2, 2, 'main');
          hints.zipper = L;
        }
        break;
      }
      case 'cushion':
        add('face', '正反面', L, W, 2);
        add('long', '长围边', L, H, 2);
        add('short', '宽围边', W, H, 2);
        if (p.cushionZip) hints.zipper = L;
        break;
      case 'storage': {
        const c = pos(p.casing);
        add('fb', '前后片', L, H + c, 2);
        add('bottom', '底片', L, W, 1);
        if (W > 0) add('gus', '侧片', W, H + c, 2);
        hints.drawstring = 2 * (L + W) + 40;
        break;
      }
    }
    // All side templates store height including the hem on the second axis.
    if ('hem' in p) for (const piece of out) {
      piece.hemmed = !/^(top|slope|roof)/.test(piece.key);
    }
    return { pieces: out, hints, needLining };
  }

  /* 面料参考库：价格仅为示例，请按供应商实价修改 */
  const FABRIC_LIB = [
    { name: '420D 牛津布 PU 涂银', width: 150, price: 9.8, gsm: 210 },
    { name: '190T 涤塔夫 PU 涂层', width: 150, price: 3.5, gsm: 75, estimate: true },
    { name: '210D 牛津布 PU 涂层', width: 150, price: 5.8, gsm: 120, estimate: true },
    { name: '300D 牛津布 PU 涂层', width: 150, price: 7.5, gsm: 150, estimate: true },
    { name: '500D 牛津布 PU 涂层', width: 150, price: 11.5, gsm: 220, estimate: true },
    { name: '600D 牛津布 PU 涂层', width: 150, price: 13.5, gsm: 230 },
    { name: '900D 重型牛津布', width: 150, price: 18, gsm: 300, estimate: true },
    { name: '1680D 牛津布 PU 涂层', width: 150, price: 26, gsm: 450, estimate: true },
    { name: '210D 涤纶里布', width: 150, price: 5.8, gsm: 115 },
    { name: '12 安全棉帆布', width: 145, price: 16.5, gsm: 340 },
    { name: '16 安洗水帆布', width: 145, price: 22, gsm: 450 },
    { name: '80g 无纺布', width: 160, price: 2.6, gsm: 80 },
    { name: '科技布 / 亚麻垫面料', width: 145, price: 19.5, gsm: 320 },
  ];

  const ACC_LIB = [
    { name: '松紧带', spec: '2cm 高弹', price: 0.35, unit: '米', usage: 1, weight: 5 },
    { name: 'D 型环', spec: '金属 2.5cm', price: 0.25, unit: '个', usage: 2, weight: 6 },
    { name: '气眼扣', spec: '10mm 铜', price: 0.08, unit: '套', usage: 4, weight: 2 },
    { name: '洗水标 + 尺码标', spec: '缎面印唛', price: 0.12, unit: '套', usage: 1, weight: 1 },
    { name: '防水压胶条', spec: 'PU 热封 2cm', price: 0.6, unit: '米', usage: 2, weight: 4 },
    { name: '插扣', spec: '25mm 塑料', price: 0.3, unit: '套', usage: 2, weight: 8 },
  ];

  g.Templates = { front, TYPES, ICON, DEFAULT_PARAMS, DEFAULT_ACC, generate, FABRIC_LIB, ACC_LIB };
})(window);
