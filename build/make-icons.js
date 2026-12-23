'use strict';
/* 由一份图形生成全部图标：ui/icon.svg、desktop/icon.ico、build/icon.ico、build/icon.png。用法：electron build/make-icons.js */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'), path = require('node:path');
const RED = '#e5484d', WHITE = '#f7f7f8', GRAY = '#8f8f9c';

/** 案头：桌面上立着三份文件，最高的红色那份先办 */
const big = () => {
  const file = (x, top, w, fill, fold) => `<path d="M${x + 7} ${top}h${w - 20}l13 13v${166 - top - 13}h-${w}v-${166 - top - 7}a7 7 0 0 1 7-7z" fill="${fill}"/><path d="M${x + w - 13} ${top}l13 13h-9a4 4 0 0 1-4-4z" fill="${fold}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34343c"/><stop offset="1" stop-color="#1b1b1f"/></linearGradient></defs><rect width="256" height="256" rx="58" fill="url(#g)"/><rect x="1.5" y="1.5" width="253" height="253" rx="56.5" fill="none" stroke="#fff" stroke-opacity=".1" stroke-width="3"/>`
    + file(58, 98, 40, GRAY, '#c3c3cd') + file(108, 54, 40, RED, '#ff9a9d') + file(158, 80, 40, WHITE, '#c9c9d2')
    + `<rect x="40" y="172" width="176" height="14" rx="7" fill="${WHITE}"/><rect x="60" y="180" width="13" height="28" rx="6" fill="${WHITE}"/><rect x="183" y="180" width="13" height="28" rx="6" fill="${WHITE}"/></svg>`;
};
/** 任务栏、托盘用的小图：线条加粗、对齐像素 */
const small = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="3.5" fill="#26262b"/><rect x="3" y="6" width="2.5" height="5" fill="${GRAY}"/><rect x="6.75" y="3" width="2.5" height="8" fill="${RED}"/><rect x="10.5" y="5" width="2.5" height="6" fill="${WHITE}"/><rect x="2" y="11.5" width="12" height="1.5" rx=".5" fill="${WHITE}"/></svg>`;

const ROOT = path.join(__dirname, '..');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await w.loadURL('about:blank');
  const draw = (svg, n) => w.webContents.executeJavaScript(`(async()=>{const i=new Image();i.src='data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}';await i.decode();const c=document.createElement('canvas');c.width=c.height=${n};const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(i,0,0,${n},${n});return {png:c.toDataURL().split(',')[1],px:Array.from(x.getImageData(0,0,${n},${n}).data)}})()`);
  const items = [];
  for (const n of [16, 20, 24, 32, 40, 48, 64, 128, 256]) {
    const r = await draw(n < 40 ? small() : big(), n);
    if (n === 256) { items.push([n, Buffer.from(r.png, 'base64')]); continue; }
    // 小尺寸用 32 位位图，老程序也认
    const head = Buffer.alloc(40); head.writeUInt32LE(40, 0); head.writeInt32LE(n, 4); head.writeInt32LE(n * 2, 8); head.writeUInt16LE(1, 12); head.writeUInt16LE(32, 14);
    const px = Buffer.alloc(n * n * 4); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const s = (y * n + x) * 4, d = ((n - 1 - y) * n + x) * 4; px[d] = r.px[s + 2]; px[d + 1] = r.px[s + 1]; px[d + 2] = r.px[s]; px[d + 3] = r.px[s + 3]; }
    items.push([n, Buffer.concat([head, px, Buffer.alloc(Math.ceil(n / 32) * 4 * n)])]);
  }
  const dir = Buffer.alloc(6 + items.length * 16); dir.writeUInt16LE(1, 2); dir.writeUInt16LE(items.length, 4);
  let at = dir.length; items.forEach(([n, b], i) => { const o = 6 + i * 16; dir[o] = n % 256; dir[o + 1] = n % 256; dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6); dir.writeUInt32LE(b.length, o + 8); dir.writeUInt32LE(at, o + 12); at += b.length; });
  const ico = Buffer.concat([dir, ...items.map(([, b]) => b)]);
  fs.writeFileSync(path.join(ROOT, 'build', 'icon.ico'), ico); fs.writeFileSync(path.join(ROOT, 'desktop', 'icon.ico'), ico);
  fs.writeFileSync(path.join(ROOT, 'build', 'icon.png'), Buffer.from((await draw(big(), 512)).png, 'base64'));
  fs.writeFileSync(path.join(ROOT, 'ui', 'icon.svg'), big());
  // 预览：各种尺寸、深浅底色并排
  if (process.argv[2]) {
    const cell = (s, n) => `<img width="${n}" height="${n}" src="data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}">`, row = [cell(big(), 200), cell(big(), 96), cell(big(), 48), cell(small(), 32), cell(small(), 24), cell(small(), 16)].join('');
    await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<style>body{margin:0}div{display:flex;gap:24px;align-items:center;padding:24px}</style><div style="background:#fff">${row}</div><div style="background:#17171a">${row}</div>`));
    w.setContentSize(620, 500); await new Promise((r) => setTimeout(r, 500));
    fs.writeFileSync(process.argv[2], (await w.webContents.capturePage()).toPNG());
  }
  app.quit();
});
