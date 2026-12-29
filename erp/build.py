# 生成单文件 ERP 原型 index.html。
# 在核价仓库里：python -I erp/build.py            （读取当前提交 HEAD 的核价代码）
# 在别的目录：  python -I build.py <核价仓库路径> [提交或分支]
# 核价软件的每个文件都原样嵌入，一个字节不改；ERP 只在文件之间插入两段自己的脚本，
# 通过核价软件提供给「生产货单」模块的接口读取结果。末尾会逐个核对原文，不一致就报错停止。
import subprocess, sys, pathlib, re, json
here = pathlib.Path(__file__).resolve().parent; src = here / 'src'
repo = sys.argv[1] if len(sys.argv) > 1 else str(here.parent)
ref = sys.argv[2] if len(sys.argv) > 2 else ('origin/main' if len(sys.argv) > 1 else 'HEAD')
used = {}
def git(path):
    text = subprocess.run(['git', '-C', repo, 'show', f'{ref}:{path}'], capture_output=True, check=True).stdout.decode('utf-8')
    assert '\r' not in text, path
    used[path] = text; return text
def once(s, a, b):
    assert s.count(a) == 1, (s.count(a), a); return s.replace(a, b)
def script(code):
    assert '</script' not in code and '<!--' not in code; return f'<script>\n{code}</script>'
commit = subprocess.run(['git', '-C', repo, 'log', '-1', '--format=%h', ref, '--', 'js', 'css', 'index.html'], capture_output=True, check=True, text=True).stdout.strip()

ENGINE = [f'js/{m}.js' for m in ['util', 'outline', 'sections', 'templates', 'packer', 'cutplan', 'pricing', 'packing']]
engine = '\n'.join(script(git(p)) for p in ENGINE)

page = git('index.html')
def css(m):
    return '<style>\n' + git(m[1].split('?')[0]) + '</style>'
page = re.sub(r'<link rel="stylesheet" href="([^"]+)">', css, page)
def js(m):
    path = m[1].split('?')[0]; tag = script(git(path))
    if path == 'js/util.js': tag += '\n' + script((src / 'pricing-store.js').read_text(encoding='utf-8'))
    if path == 'js/workshop.js': tag += '\n' + script((src / 'pricing-bridge.js').read_text(encoding='utf-8'))
    return tag
page = re.sub(r'<script src="([^"]+)"></script>', js, page)
page = once(page, '<head>', '<head><!--ERP-->')
left = re.findall(r'(?:src|href)="((?:js|css)/[^"]+)"', page); assert not left, left
app = '<script type="application/json" id="pricingApp">' + json.dumps(page, ensure_ascii=False).replace('<', '\\u003c') + '</script>'

out = (src / 'app.html').read_text(encoding='utf-8')
names = ['flow', 'extra', 'pages', 'guide', 'events'] + (['guide-v26'] if (src / 'guide-v26.js').exists() else [])
more = ''.join(script((src / f'{n}.js').read_text(encoding='utf-8')) + '\n' for n in sorted(names, key=lambda n: n == 'events'))
out = once(out, '<!--ENGINE-->', engine); out = once(out, '<!--MORE-->', app + '\n' + more); out = once(out, '%PRICING%', commit)
(here / 'index.html').write_text(out, encoding='utf-8', newline='\n')

# 核对：从生成的文件里重新取出核价软件，逐个比对原文
html = (here / 'index.html').read_text(encoding='utf-8')
inner = json.loads(re.search(r'<script type="application/json" id="pricingApp">(.*?)</script>', html, re.S)[1])
for path, text in used.items():
    if path != 'index.html': assert text in inner, '与原文不一致：' + path
for path in ENGINE: assert used[path] in html, '与原文不一致：' + path
for block in re.split(r'<head>|<link rel="stylesheet" href="[^"]+">|<script src="[^"]+"></script>', used['index.html']):
    assert block in inner, '与原文不一致：index.html'
print(f'完成 {(here / "index.html").stat().st_size // 1024} KB；核价版本 {commit}，{len(used)} 个原文件逐字一致')
