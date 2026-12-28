// 校验导出链路：拿到渲染进程生成的独立 HTML → 内联本地图片 → 生成 PDF / 用 Electron 打开截图
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp' };

function inlineLocalImages(html) {
  const pattern = /mdlocal:\/\/local\/\?p=([^"'\s)]+)/g;
  const targets = [...new Set([...html.matchAll(pattern)].map((m) => decodeURIComponent(m[1])))];
  let out = html;
  for (const file of targets) {
    const buf = fs.readFileSync(file);
    const type = MIME[path.extname(file).toLowerCase()] || 'image/png';
    out = out.split(`mdlocal://local/?p=${encodeURIComponent(file)}`).join(`data:${type};base64,${buf.toString('base64')}`);
  }
  return out;
}

app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu');

app.whenReady().then(async () => {
  const raw = fs.readFileSync('/tmp/export-src.html', 'utf8');
  console.log('本地图片引用数:', (raw.match(/mdlocal:\/\//g) || []).length);
  const html = inlineLocalImages(raw);
  console.log('剩余 mdlocal 引用:', (html.match(/mdlocal:\/\//g) || []).length);
  const tmp = path.join(os.tmpdir(), 'modu-export-test.html');
  fs.writeFileSync(tmp, html, 'utf8');

  const win = new BrowserWindow({ width: 1000, height: 1300, show: false, webPreferences: { javascript: false } });
  await win.loadFile(tmp);
  await new Promise((r) => setTimeout(r, 400));

  const pdf = await win.webContents.printToPDF({ printBackground: true, pageSize: 'A4' });
  fs.writeFileSync('/tmp/export-test.pdf', pdf);
  console.log('PDF 大小:', pdf.length);

  win.webContents.capturePage().then((img) => {
    fs.writeFileSync('/tmp/export-shot.png', img.toPNG());
    console.log('截图完成');
    app.quit();
  });
});
