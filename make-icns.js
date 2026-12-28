'use strict';

/**
 * 从 build/icon-1024.png 生成 macOS 图标 build/icon.icns
 * ICNS 允许各尺寸直接放 PNG 数据（macOS 10.7+），这里手工拼装容器。
 */

const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

const SRC = path.join(__dirname, 'build', 'icon-1024.png');
const OUT = path.join(__dirname, 'build', 'icon.icns');

// 类型 → 像素尺寸（含 @2x 变体，方便旧系统也能取到图标）
const ENTRIES = [
  ['icp4', 16], ['icp5', 32], ['icp6', 64],
  ['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024],
  ['ic11', 32], ['ic12', 64], ['ic13', 256], ['ic14', 512]
];

(async () => {
  const blocks = [];
  for (const [type, size] of ENTRIES) {
    const png = await sharp(SRC)
      .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png({ compressionLevel: 9 })
      .toBuffer();

    const head = Buffer.alloc(8);
    head.write(type, 0, 4, 'ascii');
    head.writeUInt32BE(png.length + 8, 4);
    blocks.push(Buffer.concat([head, png]));
  }

  const body = Buffer.concat(blocks);
  const header = Buffer.alloc(8);
  header.write('icns', 0, 4, 'ascii');
  header.writeUInt32BE(body.length + 8, 4);

  fs.writeFileSync(OUT, Buffer.concat([header, body]));
  console.log(`已生成 ${OUT}（${(fs.statSync(OUT).size / 1024).toFixed(1)} KB，${ENTRIES.length} 个尺寸）`);
})();
