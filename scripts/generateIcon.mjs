import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 256;

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function blendPixel(buf, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || a <= 0) return;
  const i = (y * SIZE + x) * 4;
  const srcA = a / 255;
  const dstA = buf[i + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA === 0) return;
  buf[i] = Math.round((r * srcA + buf[i] * dstA * (1 - srcA)) / outA);
  buf[i + 1] = Math.round((g * srcA + buf[i + 1] * dstA * (1 - srcA)) / outA);
  buf[i + 2] = Math.round((b * srcA + buf[i + 2] * dstA * (1 - srcA)) / outA);
  buf[i + 3] = Math.round(outA * 255);
}

function inRoundedRect(x, y, rx, ry, rw, rh, rad) {
  const cx = Math.max(rx + rad, Math.min(x, rx + rw - rad));
  const cy = Math.max(ry + rad, Math.min(y, ry + rh - rad));
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= rad * rad;
}

function generateIconRgba() {
  const buf = Buffer.alloc(SIZE * SIZE * 4);

  // Deep forest-teal rounded badge background
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (!inRoundedRect(x, y, 12, 12, 232, 232, 52)) continue;
      const t = (x + y) / (SIZE * 2);
      const r = Math.round(21 + t * 14);
      const g = Math.round(78 + t * 28);
      const b = Math.round(74 + t * 24);
      blendPixel(buf, x, y, r, g, b, 255);
    }
  }

  // Subtle warm gold border
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (inRoundedRect(x, y, 12, 12, 232, 232, 52) && !inRoundedRect(x, y, 18, 18, 220, 220, 47)) {
        blendPixel(buf, x, y, 224, 184, 114, 120);
      }
    }
  }

  // Open book pages (warm ivory)
  const bookTop = 66;
  const bookBottom = 186;
  for (let y = bookTop; y <= bookBottom; y++) {
    for (let x = 44; x <= 212; x++) {
      const distFromSpine = Math.abs(x - 128);
      // Curved page top & bottom arch
      const arch = Math.round(Math.sin((distFromSpine / 84) * Math.PI) * 9);
      const top = bookTop + arch - (distFromSpine < 6 ? 2 : 0);
      const bot = bookBottom + arch - (distFromSpine < 6 ? 2 : 0);
      if (y < top || y > bot) continue;
      if (distFromSpine < 4) {
        // Spine shadow
        blendPixel(buf, x, y, 185, 166, 138, 255);
      } else {
        const shade = 248 - Math.round((distFromSpine / 84) * 14);
        blendPixel(buf, x, y, shade, shade - 5, shade - 18, 255);
      }
    }
  }

  // Book outer cover bottom rim (warm terracotta/amber)
  for (let y = 182; y <= 198; y++) {
    for (let x = 42; x <= 214; x++) {
      const distFromSpine = Math.abs(x - 128);
      const arch = Math.round(Math.sin((distFromSpine / 86) * Math.PI) * 7);
      if (y >= 184 + arch && y <= 196 + arch) {
        blendPixel(buf, x, y, 198, 120, 56, 255);
      }
    }
  }

  // Stylized text lines on left page
  for (const ly of [96, 114, 132, 150]) {
    const endX = ly === 150 ? 102 : 114;
    for (let y = ly; y < ly + 6; y++) {
      for (let x = 60; x <= endX; x++) {
        blendPixel(buf, x, y, 42, 92, 88, 175);
      }
    }
  }

  // Stylized text lines on right page
  for (const ly of [96, 114, 132]) {
    for (let y = ly; y < ly + 6; y++) {
      for (let x = 142; x <= 196; x++) {
        blendPixel(buf, x, y, 42, 92, 88, 175);
      }
    }
  }

  // Amber bookmark ribbon + downward download arrow on right page
  for (let y = 142; y <= 170; y++) {
    for (let x = 165; x <= 173; x++) {
      blendPixel(buf, x, y, 212, 108, 44, 255);
    }
  }
  for (let i = 0; i <= 15; i++) {
    const y = 158 + i;
    const halfW = Math.round(15 - i);
    for (let x = 169 - halfW; x <= 169 + halfW; x++) {
      blendPixel(buf, x, y, 212, 108, 44, 255);
    }
  }

  return buf;
}

function buildIcoFromPng(pngBuf, size) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(1, 4); // count

  const entry = Buffer.alloc(16);
  entry[0] = size >= 256 ? 0 : size;
  entry[1] = size >= 256 ? 0 : size;
  entry[2] = 0; // palette colors
  entry[3] = 0; // reserved
  entry.writeUInt16LE(1, 4); // planes
  entry.writeUInt16LE(32, 6); // bpp
  entry.writeUInt32LE(pngBuf.length, 8);
  entry.writeUInt32LE(22, 12); // offset

  return Buffer.concat([header, entry, pngBuf]);
}

const outDir = path.resolve(process.cwd(), 'build');
fs.mkdirSync(outDir, { recursive: true });

const rgba = generateIconRgba();
const png = encodePng(SIZE, SIZE, rgba);
const ico = buildIcoFromPng(png, SIZE);

fs.writeFileSync(path.join(outDir, 'icon.png'), png);
fs.writeFileSync(path.join(outDir, 'icon.ico'), ico);
console.log(`Generated build/icon.png (${png.length} bytes) and build/icon.ico (${ico.length} bytes)`);
