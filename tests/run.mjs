// 跑全部测试：node tests/run.mjs [关键词…]。最多 4 个并行；浏览器测试需要 playwright-core 和本机 Chrome。
import { readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url)), want = process.argv.slice(2);
const list = [...readdirSync(here).map((f) => join(here, f)), ...(() => { try { return readdirSync(join(here, 'erp')).map((f) => join(here, 'erp', f)); } catch { return []; } })()]
  .filter((f) => /\.(cjs|test\.mjs)$/.test(f) && (!want.length || want.some((w) => f.includes(w))));
import { execFileSync } from 'node:child_process';
if (!want.length) execFileSync(process.execPath, [join(here, '../erp/build.mjs'), '--check'], { stdio: 'inherit' }); // 页面必须是用最新源码生成的
const bad = []; let next = 0;
const worker = async () => {
  while (next < list.length) {
    const f = list[next++], t = Date.now();
    const code = await new Promise((ok) => {
      const p = spawn(process.execPath, [f], { cwd: join(here, '..') }); let out = '';
      p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
      const timer = setTimeout(() => { out += '\n超时'; p.kill(); }, 240000);
      p.on('close', (c) => { clearTimeout(timer); if (c !== 0) console.log(out.slice(-3000)); ok(c); });
    });
    console.log((code === 0 ? '通过 ' : '失败 ') + f.slice(here.length + 1) + ' ' + ((Date.now() - t) / 1000).toFixed(1) + 's');
    if (code !== 0) bad.push(f);
  }
};
await Promise.all(Array.from({ length: 4 }, worker));
console.log(`${list.length - bad.length} / ${list.length} 通过`);
process.exitCode = bad.length ? 1 : 0;
