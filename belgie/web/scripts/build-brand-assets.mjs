#!/usr/bin/env node
// Writes every logo file from scripts/lib/brand-mark.mjs: the SVGs, the PNG icons (rasterised by
// headless Chrome through a canvas) and favicon.ico. Run from the web folder after changing the mark:
//
//   node scripts/build-brand-assets.mjs
//
// Set CHROME to the browser binary when it is not at the default Windows path.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { faviconSvg, iconSvg, markSvg } from './lib/brand-mark.mjs';

const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const pub = (p) => fileURLToPath(new URL(`../public/${p}`, import.meta.url));

/** PNGs to render: [output path in public/, svg source, size in px (width; height follows the svg)]. */
const RASTERS = [
  ['icon-192.png', iconSvg(), 192],
  ['icon-512.png', iconSvg(), 512],
  ['apple-touch-icon.png', iconSvg(), 180],
  ['logo.png', iconSvg(), 512],
  ['brand/profielfoto.png', iconSvg(), 1024],
  ['brand/logo.png', markSvg('licht'), 1200],
  ['brand/logo-op-donker.png', markSvg('donker'), 1200],
  ['favicon-16.png', faviconSvg(), 16],
  ['favicon-32.png', faviconSvg(), 32],
  ['favicon-48.png', faviconSvg(), 48],
];

function writeSvgs() {
  mkdirSync(pub('brand'), { recursive: true });
  writeFileSync(pub('favicon.svg'), faviconSvg());
  writeFileSync(pub('brand/logo.svg'), markSvg('licht'));
  writeFileSync(pub('brand/logo-op-donker.svg'), markSvg('donker'));
  writeFileSync(pub('brand/icoon.svg'), iconSvg({ rounded: 0 }));
}

/** Renders every raster in one headless Chrome run; returns { name: Buffer }. */
function rasterise() {
  const page = `<!doctype html><meta charset="utf-8"><pre id="out"></pre><script>
const jobs = ${JSON.stringify(RASTERS.map(([name, svg, size]) => ({ name, svg, size })))};
(async () => {
  const out = {};
  for (const { name, svg, size } of jobs) {
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await img.decode();
    const h = Math.round((size * img.naturalHeight) / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = size; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, size, h);
    out[name] = c.toDataURL('image/png').split(',')[1];
  }
  document.getElementById('out').textContent = JSON.stringify(out);
})();
</script>`;
  const dir = mkdtempSync(join(tmpdir(), 'brand-'));
  try {
    const file = join(dir, 'raster.html');
    writeFileSync(file, page);
    const dom = execFileSync(
      CHROME,
      ['--headless=new', `--user-data-dir=${join(dir, 'profile')}`, '--virtual-time-budget=10000', '--dump-dom', pathToFileURL(file).href],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    );
    const json = /<pre id="out">([^<]*)<\/pre>/.exec(dom)?.[1];
    if (!json) throw new Error('Chrome returned no rendered images');
    const decoded = json.replaceAll('&quot;', '"').replaceAll('&amp;', '&');
    return Object.fromEntries(Object.entries(JSON.parse(decoded)).map(([k, v]) => [k, Buffer.from(v, 'base64')]));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** ICO file holding PNG images (supported by every current browser and Windows). */
export function buildIco(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = 6 + 16 * pngs.length;
  const entries = pngs.map(({ size, data }) => {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt16LE(1, 4); // colour planes
    e.writeUInt16LE(32, 6); // bits per pixel
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)]);
}

function main() {
  writeSvgs();
  const images = rasterise();
  for (const [name, data] of Object.entries(images)) {
    if (name.startsWith('favicon-')) continue;
    writeFileSync(pub(name), data);
  }
  const ico = buildIco([16, 32, 48].map((size) => ({ size, data: images[`favicon-${size}.png`] })));
  writeFileSync(pub('favicon.ico'), ico);
  console.log(`Wrote 4 SVGs, ${RASTERS.length - 3} PNGs and favicon.ico`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
