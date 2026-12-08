#!/usr/bin/env node
/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 holaasdgg43
 * Aegis - https://github.com/holaasdgg43/Brave-Extension
 */
/* Renders Aegis' shield icons as PNG without external dependencies. */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets');
fs.mkdirSync(OUT, { recursive: true });

function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const byte of buf) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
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
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Point inside a shield silhouette, coordinates in 0..1. */
function shieldMask(x, y) {
  const top = 0.16, bottom = 0.87, left = 0.16, right = 0.84;
  if (y < top || y > bottom) return false;
  const t = (y - top) / (bottom - top);
  // The shield narrows with a smooth curve toward the bottom tip.
  const inset = Math.pow(t, 2.1) * 0.30;
  const l = left + inset;
  const r = right - inset;
  if (x < l || x > r) return false;
  // Small rounded shoulders.
  const shoulder = 0.07;
  const rr = top + shoulder;
  if (y < rr) {
    const dx = Math.min(Math.abs(x - left), Math.abs(x - right));
    if (dx > 0.001 && x > left && x < right) return true;
    const dy = rr - y;
    return (x < left + shoulder || x > right - shoulder) ? false : true;
  }
  return true;
}

/** Distance from point to segment. */
function segDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay;
  const wx = px - ax, wy = py - ay;
  const c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(px - ax, py - ay);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - bx, py - by);
  const t = c1 / c2;
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function render(size) {
  const scale = 4;
  const W = size * scale;
  const out = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let rSum = 0, gSum = 0, bSum = 0, aSum = 0;
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          const x = (px * scale + sx + 0.5) / W;
          const y = (py * scale + sy + 0.5) / W;
          let r = 0, g = 0, b = 0, a = 0;

          // Rounded-square background with indigo -> cyan diagonal gradient.
          const margin = 0.035, radius = 0.23;
          const qx = Math.max(Math.abs(x - 0.5) - (0.5 - margin - radius), 0);
          const qy = Math.max(Math.abs(y - 0.5) - (0.5 - margin - radius), 0);
          const rounded = Math.hypot(qx, qy) <= radius;
          if (rounded) {
            const t = Math.min(1, Math.max(0, (x + y) / 2));
            r = 79 + (6 - 79) * t;
            g = 70 + (182 - 70) * t;
            b = 229 + (212 - 229) * t;
            a = 255;
          }

          if (shieldMask(x, y)) {
            // White-to-ice shield with a subtle inner gradient.
            const t = (y - 0.16) / 0.71;
            const sr = 255 - 24 * t;
            const sg = 255 - 12 * t;
            const sb = 255;
            // Kill the outermost pixel for a soft edge.
            r = sr; g = sg; b = sb; a = 255;
          }

          // Check mark inside the shield.
          const d = Math.min(
            segDist(x, y, 0.35, 0.47, 0.46, 0.58),
            segDist(x, y, 0.46, 0.58, 0.68, 0.35)
          );
          if (d < 0.048 && shieldMask(x, y)) {
            const t = Math.min(1, Math.max(0, (x + y) / 2));
            r = 30 + (8 - 30) * t;
            g = 41 + (120 - 41) * t;
            b = 59 + (150 - 59) * t;
            a = 255;
          }

          rSum += r * (a / 255);
          gSum += g * (a / 255);
          bSum += b * (a / 255);
          aSum += a;
        }
      }
      const n = scale * scale;
      const alpha = aSum / n;
      const idx = (py * size + px) * 4;
      if (alpha < 0.5) {
        out[idx] = 0; out[idx + 1] = 0; out[idx + 2] = 0; out[idx + 3] = 0;
      } else {
        out[idx] = Math.round(rSum / n / (alpha / 255));
        out[idx + 1] = Math.round(gSum / n / (alpha / 255));
        out[idx + 2] = Math.round(bSum / n / (alpha / 255));
        out[idx + 3] = Math.round(alpha);
      }
    }
  }
  return encodePng(size, size, out);
}

for (const size of [16, 32, 48, 128]) {
  fs.writeFileSync(path.join(OUT, `icon-${size}.png`), render(size));
  console.log('wrote', `icon-${size}.png`);
}
