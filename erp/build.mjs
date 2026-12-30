// 生成 erp/index.html：node erp/build.mjs [--check]
// 核价页的标记、样式、脚本直接取自仓库根目录（独立核价网址用的同一份），这里只做作用域隔离，不改一行计算代码。
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..');
const read = (f) => readFileSync(join(root, f), 'utf8').replace(/\r\n/g, '\n');

/* 给每条选择器加前缀，让 ERP 和核价的同名样式互不影响。global(sel) 返回 true 的保持全局 */
function scope(css, prefix, global = () => false) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, ''); let i = 0;
  const split = (s) => { const out = []; let d = 0, b = ''; for (const c of s) { if (c === '(' || c === '[') d++; if (c === ')' || c === ']') d--; if (c === ',' && !d) { out.push(b); b = ''; } else b += c; } out.push(b); return out.map((x) => x.trim()).filter(Boolean); };
  const one = (s) => (global(s) ? s : /^(:root|html|body)$/.test(s) ? prefix : `${prefix} ${s}`);
  const block = () => { let out = ''; while (i < css.length) { const m = /[{};]/g; m.lastIndex = i; const h = m.exec(css); if (!h) { i = css.length; break; } const head = css.slice(i, h.index).trim(); i = h.index + 1; if (h[0] === '}') return out; if (h[0] === ';') { out += head + ';'; continue; }
    if (/^@(media|supports)/.test(head)) { out += `${head}{${block()}}\n`; continue; } const e = css.indexOf('}', i), body = css.slice(i, e).trim(); i = e + 1; out += head.startsWith('@') ? `${head}{${body}}\n` : `${split(head).map(one).join(',')}{${body}}\n`; } return out; };
  return block();
}
const script = (code, name) => { if (/<\/script|<!--/i.test(code)) throw new Error(name + ' 含有会截断脚本的文字'); return `<script>/* ${name} */\n${code}\n</script>`; };

const page = read('index.html'), body = page.slice(page.indexOf('<body>') + 6, page.indexOf('</body>'));
const files = [...body.matchAll(/<script src="([^"?]+)[^"]*"><\/script>/g)].map((m) => m[1]), sheets = [...page.matchAll(/<link rel="stylesheet" href="([^"?]+)[^"]*">/g)].map((m) => m[1]);
let markup = body.replace(/<script src="[^"]+"><\/script>\s*/g, '').replace(/<link rel="stylesheet"[^>]+>\s*/g, '').trim();
/* 打印区要直接挂在 body 下，独立页的打印样式才适用 */
if (markup.split('<div id="print" aria-hidden="true"></div>').length !== 2) throw new Error('核价页的打印区变了，请核对 build.mjs'); markup = markup.replace('<div id="print" aria-hidden="true"></div>', '');
/* 核价样式里写死的浅色改成「变量，默认原色」，深色模式只覆盖变量，浅色显示不变；打印样式不动 */
const themed = (css) => css.split(/(?=@media print)/).map((part, i) => { let end = 0; if (i) { let d = 0; for (end = part.indexOf('{'); end < part.length; end++) { if (part[end] === '{') d++; if (part[end] === '}' && !--d) break; } } return part.slice(0, end) + part.slice(end).replace(/(background(?:-color)?|color):([^;}]*)/g, (_, k, v) => k + ':' + v.replace(/\bwhite\b/g, '#fff').replace(/#([0-9a-f]{3,8})\b/gi, (h, x) => `var(--${k === 'color' ? 'c' : 'b'}-${x.toLowerCase()},${h})`).replace(/rgba\(244, ?245, ?247, ?\.?\d+\)/g, (h) => `var(--b-bar,${h})`)); }).join('');
const pricingCss = sheets.map((f) => scope(themed(read(f)), '.pricing', (s) => /^body[.:]/.test(s))).join('\n').replaceAll('body.printing > *:not(#print)', 'body.printing > *:not(#printRoot)').replaceAll('body.printing #print', 'body.printing #printRoot #print');
const DOMAIN = ['base', 'design', 'order', 'make', 'stock', 'people', 'money', 'insight', 'parse', 'system', 'seed'], UI = ['core', 'pages', 'pages2', 'order', 'docs', 'pricing', 'ai', 'guide', 'events', 'boot'];
const pre = `U.store = ErpStore(U.store); window.PRICING_EMBEDDED = true; window.PRICING_OCR = '../ocr/';`;
const scripts = [
  ...files.flatMap((f) => [script(read(f), f), ...(f === 'js/util.js' ? [script(read('erp/src/ui/store.js') + '\n' + pre, 'erp/src/ui/store.js')] : [])]),
  ...DOMAIN.map((f) => script(read(`erp/src/domain/${f}.js`), `erp/src/domain/${f}.js`)), ...UI.map((f) => script(read(`erp/src/ui/${f}.js`), `erp/src/ui/${f}.js`)),
].join('\n');
const slot = (html, k, v) => { if (html.split(k).length !== 2) throw new Error('外壳缺少 ' + k); return html.replace(k, () => v); };
let out = read('erp/src/ui/shell.html');
out = slot(out, '/*PRICING_CSS*/', pricingCss); out = slot(out, '/*ERP_CSS*/', read('erp/src/ui/layout.css') + scope(read('erp/src/ui/ui.css'), '.erp')); out = slot(out, '<!--PRICING-->', markup); out = slot(out, '<!--SCRIPTS-->', scripts);
const ids = [...out.slice(0, out.indexOf('<script>')).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]), dup = ids.filter((x, k) => ids.indexOf(x) !== k); if (dup.length) throw new Error('重复的 id：' + dup);
const to = join(here, 'index.html');
if (process.argv.includes('--check')) { if (readFileSync(to, 'utf8').replace(/\r\n/g, '\n') !== out) { console.error('erp/index.html 不是最新的，请运行 npm run build'); process.exit(1); } console.log('erp/index.html 与源码一致'); }
else { writeFileSync(to, out); console.log(`已生成 erp/index.html，${Math.round(out.length / 1024)} KB`); }
