#!/usr/bin/env node
/**
 * render-pages.mjs — 用 mupdf 渲染 PDF 指定页为 tmp-handbook/pages/pNNN.jpg（与既有页图同分辨率 ≈1454×2059）
 * 用法: node scripts/render-pages.mjs --from 272 --to 402 [--scale 2.44] [--quality 85]
 * 依赖: tmp-tools/node_modules/mupdf（npm i --prefix tmp-tools mupdf）
 */
import fs from 'node:fs';
import path from 'node:path';
import * as mupdf from '../tmp-tools/node_modules/mupdf/dist/mupdf.js';

const flags = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) flags[a.slice(2)] = process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[++i] : true;
}
const from = Number(flags.from ?? 272);
const to = Number(flags.to ?? from);
const scale = Number(flags.scale ?? 2.44);
const quality = Number(flags.quality ?? 85);
const pdf = process.env.VOCA_PDF || '压缩.2027年上海市初中英语考纲词汇用法手册.pdf';
const outDir = 'tmp-handbook/pages';

const doc = mupdf.Document.openDocument(pdf, 'application/pdf');
const mat = mupdf.Matrix.scale(scale, scale);
let n = 0;
for (let p = from; p <= to; p++) {
  const out = path.join(outDir, `p${p}.jpg`);
  if (fs.existsSync(out) && flags.force !== true) { n++; continue; }
  const page = doc.loadPage(p - 1);
  const pix = page.toPixmap(mat, mupdf.ColorSpace.DeviceRGB, false);
  fs.writeFileSync(out, pix.asJPEG(quality));
  pix.destroy();
  page.destroy();
  n++;
  if (n % 20 === 0) console.log(`rendered up to p${p}`);
}
console.log(`== render-pages: ${from}–${to} done (${n} pages) → ${outDir}`);