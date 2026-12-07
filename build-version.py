# 更新版本號：為所有 JS 模組與 CSS 加上 ?v=版本，避免瀏覽器與 GitHub Pages 快取舊檔
# 用法：每次修改後執行 python3 build-version.py
import os, re, json, datetime
root = os.path.dirname(os.path.abspath(__file__))
v = datetime.datetime.now().strftime('%Y%m%d%H%M')
mods = sorted('./' + os.path.relpath(os.path.join(d, f), root).replace(os.sep, '/')
              for d, _, fs in os.walk(os.path.join(root, 'js')) for f in fs if f.endswith('.js'))
imap = {'imports': {m: f'{m}?v={v}' for m in mods}}
p = os.path.join(root, 'index.html')
s = open(p, encoding='utf-8').read()
s = re.sub(r'<script type="importmap">.*?</script>\n', '', s, flags=re.S)
s = s.replace('<link rel="stylesheet"', '<script type="importmap">' + json.dumps(imap, ensure_ascii=False) + '</script>\n<link rel="stylesheet"', 1)
s = re.sub(r'href="css/app\.css(\?v=\w+)?"', f'href="css/app.css?v={v}"', s)
s = re.sub(r'src="js/app\.js(\?v=\w+)?"', f'src="js/app.js?v={v}"', s)
s = re.sub(r'src="config\.js(\?v=\w+)?"', f'src="config.js?v={v}"', s)
s = re.sub(r'<span id="ver">[^<]*</span>', f'<span id="ver">版本 {v}</span>', s)
open(p, 'w', encoding='utf-8').write(s)
print('version', v)
