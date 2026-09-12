import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Generates `resources/icon.png`, which electron-builder converts to a `.ico`.
 *
 * Written by hand rather than with an image library: the only thing this needs
 * is a PNG encoder, and a build-time dependency that pulls in native bindings
 * would be a much bigger cost than forty lines of zlib and CRC. Re-run with
 * `npm run icon -w @embroider-design/app` after changing the artwork below.
 *
 * The mark is a hoop holding a small stitched flower: friendly enough for a
 * maker's desktop, recognisable at taskbar size, and literal about what the
 * program helps create.
 */

const SIZE = 256;
const CENTER = SIZE / 2;
const CENTER_Y = 136;

const BACKGROUND = [246, 237, 225, 255];
const HOOP_OUTER = [34, 72, 66, 255];
const HOOP_INNER = [255, 251, 244, 255];
const FLOWER = [201, 81, 73, 255];
const FLOWER_LIGHT = [230, 126, 111, 255];
const LEAF = [55, 139, 121, 255];
const LEAF_DARK = [35, 103, 90, 255];
const GOLD = [218, 171, 72, 255];

const pixels = new Uint8Array(SIZE * SIZE * 4);

function put(x, y, rgba, alpha = 1) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const i = (y * SIZE + x) * 4;
  const a = alpha * (rgba[3] / 255);
  if (a <= 0) return;
  for (let c = 0; c < 3; c++) {
    pixels[i + c] = Math.round(pixels[i + c] * (1 - a) + rgba[c] * a);
  }
  pixels[i + 3] = Math.round(pixels[i + 3] + (255 - pixels[i + 3]) * a);
}

/** Coverage of one pixel by a ring, sampled 3x3 so the curve does not stair-step. */
function ringCoverage(x, y, radius, halfWidth) {
  let hits = 0;
  for (let sy = 0; sy < 3; sy++) {
    for (let sx = 0; sx < 3; sx++) {
      const px = x + (sx + 0.5) / 3 - CENTER;
      const py = y + (sy + 0.5) / 3 - CENTER_Y;
      if (Math.abs(Math.hypot(px, py) - radius) <= halfWidth) hits++;
    }
  }
  return hits / 9;
}

function discCoverage(x, y, radius) {
  let hits = 0;
  for (let sy = 0; sy < 3; sy++) {
    for (let sx = 0; sx < 3; sx++) {
      const px = x + (sx + 0.5) / 3 - CENTER;
      const py = y + (sy + 0.5) / 3 - CENTER_Y;
      if (Math.hypot(px, py) <= radius) hits++;
    }
  }
  return hits / 9;
}

function roundedSquareCoverage(x, y, inset, radius) {
  let hits = 0;
  const lo = inset;
  const hi = SIZE - inset;
  for (let sy = 0; sy < 3; sy++) {
    for (let sx = 0; sx < 3; sx++) {
      const px = x + (sx + 0.5) / 3;
      const py = y + (sy + 0.5) / 3;
      const qx = Math.max(lo + radius - px, 0, px - (hi - radius));
      const qy = Math.max(lo + radius - py, 0, py - (hi - radius));
      if (px >= lo && px <= hi && py >= lo && py <= hi && Math.hypot(qx, qy) <= radius) hits++;
    }
  }
  return hits / 9;
}

function ellipseCoverage(x, y, cx, cy, rx, ry, angle = 0) {
  let hits = 0;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  for (let sy = 0; sy < 3; sy++) {
    for (let sx = 0; sx < 3; sx++) {
      const dx = x + (sx + 0.5) / 3 - cx;
      const dy = y + (sy + 0.5) / 3 - cy;
      const px = dx * cos + dy * sin;
      const py = -dx * sin + dy * cos;
      if ((px * px) / (rx * rx) + (py * py) / (ry * ry) <= 1) hits++;
    }
  }
  return hits / 9;
}

// Warm rounded tile. Transparent corners keep the Windows icon from reading
// as a generic square document.
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const coverage = roundedSquareCoverage(x, y, 9, 42);
    if (coverage > 0) put(x, y, BACKGROUND, coverage);
  }
}

// The fabric inside the hoop, then the hoop rings.
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const inside = discCoverage(x, y, 88);
    if (inside > 0) put(x, y, HOOP_INNER, inside);
    const outer = ringCoverage(x, y, 91, 7);
    if (outer > 0) put(x, y, HOOP_OUTER, outer);
    const inner = ringCoverage(x, y, 79, 2.5);
    if (inner > 0) put(x, y, HOOP_OUTER, inner * 0.55);
  }
}

// Hoop screw and neck.
for (let y = 26; y < 54; y++) {
  for (let x = 106; x < 150; x++) {
    if ((y >= 34 && x >= 112 && x < 144) || (y < 42 && y >= 27)) put(x, y, HOOP_OUTER, 1);
  }
}
for (let y = 32; y < 37; y++) for (let x = 114; x < 142; x++) put(x, y, GOLD, 1);

/**
 * A satin column: pairs of rails with the thread zig-zagging between them,
 * drawn the way the stitch generator actually lays one down.
 */
function drawSatinStitch(x0, y0, x1, y1, rgba) {
  const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * t;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const weight = dx === 0 && dy === 0 ? 1 : 0.35;
        put(Math.round(x) + dx, Math.round(y) + dy, rgba, weight);
      }
    }
  }
}

// A gently curved stem sewn as overlapping satin segments.
let previous = { x: 128, y: 124 };
for (let i = 1; i <= 18; i++) {
  const t = i / 18;
  const next = {
    x: 128 + 23 * t * (1 - t),
    y: 124 + 70 * t,
  };
  drawSatinStitch(previous.x, previous.y, next.x, next.y, i % 2 ? LEAF : LEAF_DARK);
  previous = next;
}

// Leaves and five clean petals, all inside the hoop contour.
for (let y = 72; y < 190; y++) {
  for (let x = 70; x < 188; x++) {
    const leftLeaf = ellipseCoverage(x, y, 108, 157, 22, 10, -0.55);
    const rightLeaf = ellipseCoverage(x, y, 148, 169, 22, 10, 0.55);
    if (leftLeaf > 0) put(x, y, LEAF, leftLeaf);
    if (rightLeaf > 0) put(x, y, LEAF_DARK, rightLeaf);
    for (let petal = 0; petal < 5; petal++) {
      const angle = -Math.PI / 2 + (petal * Math.PI * 2) / 5;
      const cx = 128 + Math.cos(angle) * 27;
      const cy = 104 + Math.sin(angle) * 27;
      const coverage = ellipseCoverage(x, y, cx, cy, 24, 14, angle);
      if (coverage > 0) put(x, y, petal % 2 ? FLOWER_LIGHT : FLOWER, coverage);
    }
    const centre = ellipseCoverage(x, y, 128, 104, 15, 15);
    if (centre > 0) put(x, y, GOLD, centre);
  }
}

// Visible thread rays make the flower read as embroidery even at 32 px.
for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 8) {
  drawSatinStitch(
    128,
    104,
    128 + Math.cos(angle) * 12,
    104 + Math.sin(angle) * 12,
    [166, 113, 35, 255],
  );
}

// --- PNG encoding

function crc32(data) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
  }
  let crc = -1;
  for (let i = 0; i < data.length; i++) crc = (crc >>> 8) ^ table[(crc ^ data[i]) & 0xff];
  return (crc ^ -1) >>> 0;
}

function chunk(type, body) {
  const out = Buffer.alloc(body.length + 12);
  out.writeUInt32BE(body.length, 0);
  out.write(type, 4, 'ascii');
  body.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
  return out;
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // truecolour with alpha
// Compression, filter and interlace methods are all 0.

// One filter byte per scanline; filter 0 (none) keeps this readable.
const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1));
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0;
  Buffer.from(pixels.buffer, y * SIZE * 4, SIZE * 4).copy(raw, y * (SIZE * 4 + 1) + 1);
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

const target = join(dirname(fileURLToPath(import.meta.url)), '..', 'resources');
mkdirSync(target, { recursive: true });
writeFileSync(join(target, 'icon.png'), png);
console.log(`wrote ${join(target, 'icon.png')} (${SIZE}x${SIZE}, ${png.length} bytes)`);
