const sharp = require('sharp');
const pngToIco = require('png-to-ico').default || require('png-to-ico');
const fs = require('fs');
const path = require('path');

const svg = fs.readFileSync('build/icon.svg');
const sizes = [16, 24, 32, 48, 64, 128, 256];

(async () => {
  const bufs = [];
  for (const s of sizes) {
    const buf = await sharp(svg, { density: Math.max(96, Math.round(72 * s / 1024 * 8)) })
      .resize(s, s, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    bufs.push(buf);
    if (s === 256) fs.writeFileSync('build/icon-256.png', buf);
  }
  // 主图标 png（512，Linux/窗口图标用）
  fs.writeFileSync('build/icon.png', await sharp(svg).resize(512, 512).png().toBuffer());
  // 1024 展示图
  fs.writeFileSync('build/icon-1024.png', await sharp(svg).resize(1024, 1024).png().toBuffer());
  const ico = await pngToIco(bufs);
  fs.writeFileSync('build/icon.ico', ico);
  console.log('icon.ico', fs.statSync('build/icon.ico').size, 'bytes');
})();
