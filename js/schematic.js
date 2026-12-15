/* 产品立体示意图：按实际尺寸比例画斜二测线框，并标注尺寸。
 * 只用于示意，过扁或过细的边会放大到可见。 */
(function (g) {
  'use strict';
  const { pos, esc } = g.U;

  const COL = { L: '#1d4ed8', W: '#c2410c', H: '#15803d', D: '#7c3aed' };
  const VW = 320, VH = 200;
  const AREA = { x: 18, y: 16, w: 226, h: 148 }; // 右侧和下方留给尺寸标注
  const COS = Math.cos(Math.PI / 6), SIN = Math.sin(Math.PI / 6), DEPTH = 0.55;

  const n1 = (v) => (Math.round(v * 100) / 100).toString();
  const pt = (p) => p.map((v) => v.toFixed(1)).join(',');
  const poly = (pts, fill, extra = '') => `<polygon points="${pts.map(pt).join(' ')}" fill="${fill}" ${extra}/>`;
  const label = (x, y, text, color, anchor = 'start') =>
    `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" fill="${color}" font-size="13" font-weight="700" text-anchor="${anchor}">${esc(text)}</text>`;

  /* 防止某条边太短看不见：最短边不少于最长边的 14% */
  function visible(dims) {
    const m = Math.max(...dims.filter((v) => v > 0), 1);
    return dims.map((v) => (v > 0 ? Math.max(v, m * 0.14) : 0));
  }

  /* 斜二测长方体。返回 SVG 片段和关键点 */
  function box(Lr, Wr, Hr, extraTop = 0) {
    const [L, W, H] = visible([Lr, Wr, Hr]);
    const dx = W * DEPTH * COS, dy = W * DEPTH * SIN;
    const k = Math.min(AREA.w / (L + dx), AREA.h / (H + dy + extraTop));
    const tw = (L + dx) * k, th = (H + dy + extraTop) * k;
    const x0 = AREA.x + (AREA.w - tw) / 2;
    const y0 = AREA.y + (AREA.h + th) / 2; // 前面底边左端
    const a = L * k, h = H * k, ddx = dx * k, ddy = dy * k;
    const P = {
      fbl: [x0, y0], fbr: [x0 + a, y0], ftr: [x0 + a, y0 - h], ftl: [x0, y0 - h],
      bbr: [x0 + a + ddx, y0 - ddy], btr: [x0 + a + ddx, y0 - h - ddy], btl: [x0 + ddx, y0 - h - ddy], bbl: [x0 + ddx, y0 - ddy],
    };
    const st = 'stroke="#3b63e0" stroke-width="2.2" stroke-linejoin="round"';
    let s = '';
    if (W > 0) {
      s += `<path d="M${pt(P.bbl)} L${pt(P.bbr)} M${pt(P.bbl)} L${pt(P.btl)} M${pt(P.bbl)} L${pt(P.fbl)}" stroke="#93a8ee" stroke-width="1.2" stroke-dasharray="4 3" fill="none"/>`;
      s += poly([P.ftl, P.ftr, P.btr, P.btl], '#dfe8fd', st);
      s += poly([P.fbr, P.bbr, P.btr, P.ftr], '#c6d6fb', st);
    }
    s += poly([P.fbl, P.fbr, P.ftr, P.ftl], '#eff4ff', st);
    return { s, P, k, a, h, ddx, ddy };
  }

  function dimsBox(b, L, W, H, labels = {}) {
    const { P } = b;
    let s = '';
    s += label((P.fbl[0] + P.fbr[0]) / 2, P.fbl[1] + 19, `${labels.L || 'L'}=${n1(L)}cm`, COL.L, 'middle');
    if (W > 0) s += label((P.fbr[0] + P.bbr[0]) / 2 + 8, (P.fbr[1] + P.bbr[1]) / 2 + 12, `${labels.W || 'W'}=${n1(W)}`, COL.W);
    if (H > 0) s += label((W > 0 ? P.btr[0] : P.ftr[0]) + 8, ((W > 0 ? P.btr[1] + P.bbr[1] : P.ftr[1] + P.fbr[1]) / 2) + 5, `${labels.H || 'H'}=${n1(H)}`, COL.H);
    return s;
  }

  function cylinder(D, H) {
    const [d, hh] = visible([D, H]);
    const ryR = 0.3;
    const k = Math.min(AREA.w / d, AREA.h / (hh + d * ryR));
    const rx = (d * k) / 2, ry = rx * ryR, h = hh * k;
    const cx = AREA.x + AREA.w / 2, top = AREA.y + (AREA.h - (h + 2 * ry)) / 2 + ry, bot = top + h;
    const st = 'stroke="#3b63e0" stroke-width="2.2"';
    let s = '';
    s += `<path d="M${cx - rx},${bot} A${rx},${ry} 0 0 1 ${cx + rx},${bot}" fill="none" stroke="#93a8ee" stroke-width="1.2" stroke-dasharray="4 3"/>`;
    s += `<path d="M${cx - rx},${top} L${cx - rx},${bot} A${rx},${ry} 0 0 0 ${cx + rx},${bot} L${cx + rx},${top} Z" fill="#c6d6fb" ${st} stroke-linejoin="round"/>`;
    s += `<ellipse cx="${cx}" cy="${top}" rx="${rx}" ry="${ry}" fill="#dfe8fd" ${st}/>`;
    s += `<line x1="${cx - rx + 4}" y1="${top}" x2="${cx + rx - 4}" y2="${top}" stroke="${COL.D}" stroke-width="1.4" marker-start="url(#ar)" marker-end="url(#ar)"/>`;
    s += label(cx, top - ry - 6, `D=${n1(D)}cm`, COL.D, 'middle');
    s += label(cx + rx + 8, (top + bot) / 2 + 5, `H=${n1(H)}`, COL.H);
    return s;
  }

  function flatSquare(L) {
    const b = box(L, L, 0);
    const { P } = b;
    let s = poly([P.fbl, P.fbr, P.bbr, P.bbl], '#dfe8fd', 'stroke="#3b63e0" stroke-width="2.2" stroke-linejoin="round"');
    s += label((P.fbl[0] + P.fbr[0]) / 2, P.fbl[1] + 19, `L=${n1(L)}cm`, COL.L, 'middle');
    s += label((P.fbr[0] + P.bbr[0]) / 2 + 8, (P.fbr[1] + P.bbr[1]) / 2 + 4, `L=${n1(L)}`, COL.L);
    return s;
  }

  function render(type, p) {
    if (type === 'chair' || type==='profile') return window.chairSVG(p);
    if (type === 'irregular') return window.Outline.draw(p);
    const L = pos(p.L), W = pos(p.W), H = pos(p.H), D = pos(p.D);
    let body = '';
    switch (type) {
      case 'square':
        body = p.mode === 'flat' ? flatSquare(L) : (() => { const b = box(L, L, H); return b.s + dimsBox(b, L, L, H, { W: 'L' }); })();
        break;
      case 'round':
        body = cylinder(D, H);
        break;
      case 'bag': {
        const hl = p.handles ? pos(p.handleLen, 60) : 60;
        const extra = Math.min(hl / 3.2, Math.max(L, H) * 0.45);
        const b = box(L, W, H, extra);
        const { P, a, ddx, ddy } = b;
        const rise = extra * b.k;
        const hx = (f) => P.ftl[0] + a * f;
        const handle = (off) => `<path d="M${hx(0.28) + off},${P.ftl[1] - off * 0.55} C${hx(0.28) + off},${P.ftl[1] - rise * 1.3 - off * 0.55} ${hx(0.72) + off},${P.ftl[1] - rise * 1.3 - off * 0.55} ${hx(0.72) + off},${P.ftl[1] - off * 0.55}" fill="none" stroke="#3b63e0" stroke-width="${p.handles ? 3 : 2}" stroke-linecap="round"/>`;
        body = (W > 0 ? handle(ddx * 0.6) : '') + b.s + handle(0);
        if (p.zipper && W > 0) body += `<line x1="${P.ftl[0] + ddx / 2}" y1="${P.ftl[1] - ddy / 2}" x2="${P.ftr[0] + ddx / 2}" y2="${P.ftr[1] - ddy / 2}" stroke="#334155" stroke-width="1.6" stroke-dasharray="2 2"/>`;
        if (p.pockets) body += `<rect x="${P.fbl[0] + a * 0.15}" y="${P.fbl[1] - b.h * 0.55}" width="${a * 0.7}" height="${b.h * 0.45}" fill="none" stroke="#6b85dd" stroke-width="1.3" stroke-dasharray="4 2"/>`;
        body += dimsBox(b, L, W, H);
        break;
      }
      case 'cushion': {
        const b = box(L, W, H);
        body = b.s + dimsBox(b, L, W, H, { H: '厚' });
        if (p.cushionZip && W > 0) body += `<line x1="${b.P.btl[0]}" y1="${b.P.btl[1] + 4}" x2="${b.P.btr[0]}" y2="${b.P.btr[1] + 4}" stroke="#334155" stroke-width="1.4" stroke-dasharray="2 2"/>`;
        break;
      }
      case 'storage': {
        const b = box(L, W, H);
        const { P, a, h } = b;
        const y = P.ftl[1] + Math.min(14, h * 0.12);
        let wave = `M${P.ftl[0]},${y}`;
        for (let i = 1; i <= 8; i++) wave += ` Q${P.ftl[0] + a * (i - 0.5) / 8},${y + (i % 2 ? 4 : -4)} ${P.ftl[0] + a * i / 8},${y}`;
        const cx = P.ftl[0] + a * 0.5;
        body = b.s + `<path d="${wave}" fill="none" stroke="#334155" stroke-width="1.4"/>` +
          `<path d="M${cx - 4},${y + 2} q-6,18 -14,26 M${cx + 4},${y + 2} q6,18 14,26" fill="none" stroke="#334155" stroke-width="1.6" stroke-linecap="round"/>` +
          dimsBox(b, L, W, H);
        break;
      }
      default: {
        const b = box(L, W, H);
        body = b.s + dimsBox(b, L, W, H);
      }
    }
    return `<svg viewBox="0 0 ${VW} ${VH}" xmlns="http://www.w3.org/2000/svg" font-family="-apple-system,'PingFang SC','Microsoft YaHei',sans-serif" role="img" aria-label="产品尺寸示意图">` +
      `<defs><marker id="ar" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,1 L7,4 L0,7" fill="none" stroke="${COL.D}" stroke-width="1.3"/></marker></defs>` +
      body + '</svg>';
  }

  /* 图下方的文字说明 */
  function caption(type, p, typeName) {
    if (type === 'irregular') {
      const m = window.Outline.measure(p);
      return `${p.mode === 'tee' ? 'T 型' : m.edges.length+' 边形'}罩 · ${+m.width.toFixed(2)}×${+m.height.toFixed(2)}×高${p.H} cm · 周长 ${m.edges.reduce((a,b)=>a+b,0).toFixed(1)} cm`;
    }
    const v = (k) => n1(pos(p[k]));
    switch (type) {
      case 'square': return p.mode === 'flat' ? `${typeName}（平面盖布）· 边长 ${v('L')}×${v('L')}cm` : `${typeName} · 边长${v('L')}×高${v('H')}cm`;
      case 'profile': return `异形罩 · ${p.sections.length} 个截面 · ${v('L')} × ${v('W')} × ${v('H')} cm（分段估算）`;
      case 'chair': return `异形椅罩 · 宽 ${v('W')} × 深 ${v('L')} · 后高 ${v('H')} · 前高 ${window.Templates.front(p)} cm${pos(p.F)?'':'（估算）'}`;
      case 'round': return `${typeName} · 直径${v('D')}×高${v('H')}cm`;
      case 'cushion': return `${typeName} · 长${v('L')}×宽${v('W')}×厚${v('H')}cm`;
      default: return pos(p.W) > 0 ? `${typeName} · 长${v('L')}×宽${v('W')}×高${v('H')}cm` : `${typeName}（扁袋）· 长${v('L')}×高${v('H')}cm`;
    }
  }

  g.Schematic = { render, caption };
})(window);
