'use strict';

/**
 * A bar chart as a PNG picture (#5), for the image token of the day and month cards. It is drawn
 * pixel by pixel and packed with zlib, so no library is needed. The only text is the highest
 * value (digits and a decimal point in a 3x5 pixel font): a picture sent from a flow should be
 * readable without the app. The colours are fixed (light background), as the picture is used
 * outside the app.
 */

const zlib = require('zlib');

const BACKGROUND = [255, 255, 255];
const BAR = [31, 184, 204];
const LAST_BAR = [34, 197, 94];
const BASE = [156, 163, 175];
const TEXT = [75, 85, 99];

// 3 columns x 5 rows per character; 1 = a filled pixel.
const FONT = {
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001',
  5: '111100111001111', 6: '111100111101111', 7: '111001001001001', 8: '111101111101111', 9: '111101111001111',
  '.': '000000000000010', '-': '000000111000000',
};

let crcTable = null;
function crc32(buf) {
  if (!crcTable) {
    crcTable = Array.from({ length: 256 }, (_, n) => {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
  }
  let crc = 0xffffffff;
  for (const byte of buf) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** Packs RGB pixels (width * height * 3 bytes) as a PNG. */
function encodePng(width, height, rgb) {
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    // Filter type 0 (none) at the start of each row.
    rgb.copy(rows, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type: RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** The text of the highest value: whole numbers from 100, else one decimal. */
function labelOf(value) {
  return value >= 100 ? String(Math.round(value)) : (Math.round(value * 10) / 10).toString();
}

/**
 * values: numbers (0 or more), oldest first. The last bar has another colour (today, or the last
 * day). Returns a PNG Buffer, or null without values.
 */
function barChartPng(values, { width = 480, height = 200 } = {}) {
  const list = (values || []).map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  if (!list.length) return null;
  const rgb = Buffer.alloc(width * height * 3);
  const put = (x, y, color) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const i = (y * width + x) * 3;
    rgb[i] = color[0];
    rgb[i + 1] = color[1];
    rgb[i + 2] = color[2];
  };
  const fill = (x0, y0, x1, y1, color) => {
    for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) put(x, y, color);
  };
  fill(0, 0, width, height, BACKGROUND);

  const margin = 10;
  const top = 34; // room for the label
  const bottom = height - margin;
  const slot = (width - 2 * margin) / list.length;
  const gap = Math.max(1, Math.round(slot * 0.2));
  const max = Math.max(...list);
  list.forEach((v, i) => {
    const h = max > 0 ? Math.round((v / max) * (bottom - top)) : 0;
    const x0 = Math.round(margin + i * slot);
    const x1 = Math.round(margin + (i + 1) * slot) - gap;
    fill(x0, bottom - h, Math.max(x0 + 1, x1), bottom, i === list.length - 1 ? LAST_BAR : BAR);
  });
  fill(margin, bottom, width - margin, bottom + 1, BASE);

  // The highest value, top left, at 4 pixels a font pixel.
  const scale = 4;
  let x = margin;
  for (const ch of labelOf(max)) {
    const glyph = FONT[ch];
    if (!glyph) continue;
    for (let gy = 0; gy < 5; gy += 1) {
      for (let gx = 0; gx < 3; gx += 1) {
        if (glyph[gy * 3 + gx] === '1') fill(x + gx * scale, 6 + gy * scale, x + (gx + 1) * scale, 6 + (gy + 1) * scale, TEXT);
      }
    }
    x += 4 * scale;
  }
  return encodePng(width, height, rgb);
}

module.exports = { barChartPng, encodePng, labelOf };
