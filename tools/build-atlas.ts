/**
 * Draws all the game's art into src/assets/atlas.png and atlas.json.
 * Run after changing anything in src/art:  node --experimental-strip-types tools/build-atlas.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { catalog } from '../src/art/catalog.ts';
import { COMPANY, GREEN } from '../src/art/colors.ts';
import { LIVERIED, RIVALS } from '../src/art/liveries.ts';
import { ICON, ICON_NAMES, drawIcon } from '../src/art/icons.ts';
import { extent, render, renderShadow, type Image } from '../src/art/raster.ts';

interface Picture {
  name: string;
  img: Image;
  /** Offset of the picture from the tile's origin, in art pixels. */
  ox: number;
  oy: number;
}

/** Cuts away empty edges. */
function trim(name: string, img: Image, ox: number, oy: number, fixed = false): Picture | null {
  if (fixed) return { name, img, ox, oy };
  let [x0, y0, x1, y1] = [img.width, img.height, -1, -1];
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3] === 0) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  if (x1 < 0) return null;
  const width = x1 - x0 + 1;
  const height = y1 - y0 + 1;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const from = ((y + y0) * img.width + x0) * 4;
    data.set(img.data.subarray(from, from + width * 4), y * width * 4);
  }
  return { name, img: { width, height, data }, ox: ox + x0, oy: oy + y0 };
}

/** Grows solid areas by one pixel, so neighbouring ground pieces overlap without seams. */
function grow(img: Image): Image {
  const { width: w, height: h, data } = img;
  const out = new Uint8ClampedArray(data);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3] !== 0) continue;
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
        const [nx, ny] = [x + dx, y + dy];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = (ny * w + nx) * 4;
        if (data[j + 3] === 0) continue;
        out.set(data.subarray(j, j + 4), i);
        break;
      }
    }
  }
  return { width: w, height: h, data: out };
}

const pictures: Picture[] = [];
const keep = (p: Picture | null): void => void (p && pictures.push(p));
for (const e of catalog()) {
  const [x0, y0, x1, y1] = extent(e.solids);
  const items = [{ solids: e.solids, ground: e.ground, soft: e.soft }];
  // Shadows fall to the right by about the height of the model.
  const top = Math.max(...e.solids.map((s) => s.box[5]));
  const wide = x1 - x0 + (e.shadow ? Math.ceil(top) : 0);
  const pad = e.ground ? 2 : 0;
  let img = render(items, x0 - pad, y0 - pad, wide + pad * 2, y1 - y0 + pad * 2);
  if (e.ground) img = grow(img);
  if (e.shadow === 'separate') keep(trim(`${e.name}.s`, renderShadow(items, x0, y0, wide, y1 - y0), x0, y0));
  if (e.shadow === 'baked') {
    const s = renderShadow(items, x0, y0, wide, y1 - y0);
    for (let i = 0; i < s.data.length; i += 4) if (img.data[i + 3] === 0) img.data.set(s.data.subarray(i, i + 4), i);
  }
  if (e.alpha !== undefined) for (let i = 3; i < img.data.length; i += 4) img.data[i] = img.data[i]! * e.alpha;
  keep(trim(e.name, img, x0 - pad, y0 - pad, e.fixed));
}

/** The same picture in a rival's colour. */
function repaint(p: Picture, k: number): Picture {
  const data = new Uint8ClampedArray(p.img.data);
  for (let i = 0; i < data.length; i += 4) {
    const colour = (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
    // The company's trucks have green cabs.
    const shade = data[i + 3] === 0 ? -1 : Math.max(COMPANY.indexOf(colour), /^(truck|drover|mammoth)\./.test(p.name) ? GREEN.indexOf(colour) : -1);
    if (shade >= 0) data.set([RIVALS[k]![shade]! >> 16, (RIVALS[k]![shade]! >> 8) & 255, RIVALS[k]![shade]! & 255], i);
  }
  return { ...p, name: `${p.name}@${k + 1}`, img: { ...p.img, data } };
}
for (const p of [...pictures]) if (LIVERIED.test(p.name) && !p.name.endsWith('.s')) for (const k of RIVALS.keys()) pictures.push(repaint(p, k));

// Pack in rows, tallest first, with a gap so pictures do not bleed when zoomed out.
const SIZE = 4096;
const GAP = 4;
pictures.sort((a, b) => b.img.height - a.img.height || a.name.localeCompare(b.name));
const frames: Record<string, number[]> = {};
let [x, y, row] = [GAP, GAP, 0];
const at: Array<[Picture, number, number]> = [];
for (const p of pictures) {
  if (x + p.img.width + GAP > SIZE) {
    x = GAP;
    y += row + GAP;
    row = 0;
  }
  at.push([p, x, y]);
  frames[p.name] = [x, y, p.img.width, p.img.height, p.ox, p.oy];
  row = Math.max(row, p.img.height);
  x += p.img.width + GAP;
}
const height = Math.ceil((y + row + GAP) / 256) * 256;
if (height > 4096) throw new Error(`Atlas too tall: ${height}`);
const rows = Buffer.alloc((SIZE * 4 + 1) * height);
for (const [p, px, py] of at) {
  for (let r = 0; r < p.img.height; r++) {
    rows.set(p.img.data.subarray(r * p.img.width * 4, (r + 1) * p.img.width * 4), (py + r) * (SIZE * 4 + 1) + 1 + px * 4);
  }
}
function part(type: string, body: Buffer): Buffer {
  const b = Buffer.concat([Buffer.from(type, 'latin1'), body]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(b));
  return Buffer.concat([len, b, crc]);
}
/** `rows`: every line of pixels with a zero in front. */
function encode(width: number, height: number, rows: Buffer): Buffer {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(rows, { level: 9 })), part('IEND', Buffer.alloc(0))]);
}
mkdirSync('src/assets', { recursive: true });
const png = encode(SIZE, height, rows);
writeFileSync('src/assets/atlas.png', png);
writeFileSync('src/assets/atlas.json', JSON.stringify({ width: SIZE, height, frames }));
console.log(`${pictures.length} pictures, ${SIZE}x${height}, ${Math.round(png.length / 1024)} kB`);

// The menu icons in one strip.
const strip = Buffer.alloc((ICON_NAMES.length * ICON * 4 + 1) * ICON);
ICON_NAMES.forEach((name, k) => {
  const img = drawIcon(name);
  for (let y = 0; y < ICON; y++) strip.set(img.subarray(y * ICON * 4, (y + 1) * ICON * 4), y * (ICON_NAMES.length * ICON * 4 + 1) + 1 + k * ICON * 4);
});
writeFileSync('src/assets/icons.png', encode(ICON_NAMES.length * ICON, ICON, strip));
