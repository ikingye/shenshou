/* 把单文件游戏从 src/ 打包成 GitHub Pages 仓库根目录的 index.html
   用法：node tools/build-site.mjs */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const ROOT = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src', 'platformer.html');
const OUT = path.join(ROOT, 'index.html');

if (!fs.existsSync(SRC)) { console.error('找不到源文件:', SRC); process.exit(1); }
const html = fs.readFileSync(SRC, 'utf8');

/* 发布前校验：单文件、零外链、手机可用 */
const problems = [];
if (!/<meta charset="utf-8">/i.test(html)) problems.push('缺少 <meta charset>');
if (!/<meta name="viewport"[^>]*viewport-fit=cover/.test(html)) problems.push('缺少移动端 viewport（viewport-fit=cover）');
if (/\s(?:src|href)\s*=\s*["']https?:/i.test(html)) problems.push('存在 http(s) 外链资源，发布后可能加载失败');
if (!/touch-action:\s*none/.test(html)) problems.push('触屏控件未禁用浏览器手势（touch-action）');
if (!/env\(safe-area-inset/.test(html)) problems.push('触屏按钮未避让安全区（安全区在刘海屏上会挡住按键）');
if (problems.length) {
  console.error('❌ 打包中止：');
  problems.forEach(p => console.error('   - ' + p));
  process.exit(1);
}

const banner = '<!-- 神兽闯关记 · 由 tools/build-site.mjs 从 src/platformer.html 自动生成，请不要直接改这个文件 -->\n';
fs.writeFileSync(OUT, banner + html);
fs.writeFileSync(path.join(ROOT, '.nojekyll'), '');

const kb = (fs.statSync(OUT).size / 1024).toFixed(0);
console.log(`✅ 已生成根目录 index.html（${kb} KB，零依赖单文件）`);
console.log('   GitHub Pages 直接发布 main / (root)：index.html + .nojekyll + README.md');
