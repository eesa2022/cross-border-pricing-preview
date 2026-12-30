// 在 Node 里加载核价引擎和业务层（服务器、测试共用）。和浏览器跑的是同一份源文件，不另写一套。
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');
const ENGINE = ['util', 'outline', 'sections', 'templates', 'packer', 'cutplan', 'pricing', 'packing', 'market', 'scheme'];
const DOMAIN = ['base', 'design', 'order', 'make', 'stock', 'people', 'money', 'insight', 'parse', 'system', 'seed'];
function load() {
  const ctx = vm.createContext({ console, structuredClone, setTimeout, clearTimeout, URL }); vm.runInContext('globalThis.window = globalThis;', ctx);
  const run = (f) => vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
  ENGINE.forEach((m) => run(`js/${m}.js`)); DOMAIN.forEach((m) => run(`erp/src/domain/${m}.js`));
  // 顶层的 let / const 在脚本之间共享，但不挂在全局对象上，所以用一小段脚本取出来
  return vm.runInContext(`({
    get db() { return DB; }, set db(v) { DB = v; }, get me() { return ME; }, set me(v) { ME = v; }, set now(v) { NOW = v; }, onSay(f) { say = f; }, eval: (s) => (0, eval)(s),
    COLLECTIONS, COMMANDS, DATA_VERSION, exec, seed, emptyDB, migrate, syncFixes, Scheme,
  })`, ctx);
}
module.exports = { load, ENGINE, DOMAIN };
