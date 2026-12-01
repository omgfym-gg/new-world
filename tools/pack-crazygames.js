// 打包成 CrazyGames 用的網頁遊戲 zip（index.html 在 zip 最上層）
//   node tools/pack-crazygames.js [輸出路徑]   預設 dist/dimension-earth-crazygames.zip
//
// 和 itch 版的差別只在 index.html：最前面加上
//   1. window.WS_PLATFORM = 'crazygames'：隱藏「支持作者」與「意見回饋」（CrazyGames 不允許遊戲裡連到其他平台，見 ui/platform.js）
//   2. CrazyGames SDK v3（https://sdk.crazygames.com/crazygames-sdk-v3.js）
// 主版本（GitHub Pages、itch.io）完全不受影響。先跑 node tools/stamp-version.js。
// 檔案用列名單的方式加入（和 tools/pack-itch.sh 同一份清單），不會把測試、工具、報告打包進去。
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const FILES = ['index.html', 'styles.css', 'app.js', 'audio', 'data', 'engine', 'i18n', 'systems', 'ui'];
const SDK = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
const HEAD = `<script>window.WS_PLATFORM = 'crazygames';</script>\n  <script src="${SDK}"></script>`;

// 在 index.html 的 <head> 最前面（charset 之後）放平台設定與 SDK
function crazyIndex(html) {
  if (html.includes(SDK)) return html;
  const out = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  ' + HEAD);
  if (out === html) throw new Error('index.html 找不到 <meta charset="utf-8">');
  return out;
}
module.exports = { crazyIndex, FILES, SDK };

if (require.main === module) {
  const out = path.resolve(ROOT, process.argv[2] || 'dist/dimension-earth-crazygames.zip');
  const tmp = path.join(ROOT, 'dist', 'crazygames-build');
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  for (const f of FILES) fs.cpSync(path.join(ROOT, f), path.join(tmp, f), { recursive: true, filter: (s) => !s.endsWith('.DS_Store') });
  fs.writeFileSync(path.join(tmp, 'index.html'), crazyIndex(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.rmSync(out, { force: true });
  execFileSync('zip', ['-qr', out, '.'], { cwd: tmp });
  const n = execFileSync('find', ['.', '-type', 'f'], { cwd: tmp }).toString().trim().split('\n').length;
  console.log(`已輸出 ${path.relative(ROOT, out)}（${(fs.statSync(out).size / 1048576).toFixed(1)} MB，${n} 個檔案）`);
}
