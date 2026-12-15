import { createRgbaImage, type RgbaImage } from '../../src/autodigitize/index.js';
import { pointInPolygon } from '../../src/geometry/path.js';
import type { Point } from '../../src/geometry/point.js';

/**
 * Reproducible anti-aliased artwork for the digitizer tests: shapes are
 * supersampled 4×4 per pixel and blended into the page, which is exactly how a
 * vector export arrives — hard shapes with a soft one-pixel rim.
 */

export type Rgb = [number, number, number];

export const PAPER: Rgb = [250, 247, 240];
export const INK: Rgb = [30, 54, 32];

export type Shape = (x: number, y: number) => boolean;

export const disc =
  (cx: number, cy: number, r: number): Shape =>
  (x, y) =>
    (x - cx) ** 2 + (y - cy) ** 2 <= r * r;

export const ring =
  (cx: number, cy: number, outer: number, inner: number): Shape =>
  (x, y) => {
    const d = (x - cx) ** 2 + (y - cy) ** 2;
    return d <= outer * outer && d >= inner * inner;
  };

export const polygon =
  (points: readonly Point[]): Shape =>
  (x, y) =>
    pointInPolygon({ x, y }, points);

/** A straight stroke of the given width from a to b. */
export const stroke =
  (a: Point, b: Point, width: number): Shape =>
  (x, y) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy)) <= width / 2;
  };

export const union =
  (...shapes: Shape[]): Shape =>
  (x, y) =>
    shapes.some((s) => s(x, y));

const SUB = 4;

/** Paints shapes in order, each anti-aliased over what is already there. */
export function paint(
  width: number,
  height: number,
  layers: readonly { shape: Shape; color: Rgb }[],
  ground: Rgb = PAPER,
): RgbaImage {
  const image = createRgbaImage(width, height, ground);
  for (const { shape, color } of layers) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let hits = 0;
        for (let sy = 0; sy < SUB; sy++) {
          for (let sx = 0; sx < SUB; sx++) {
            if (shape(x + (sx + 0.5) / SUB, y + (sy + 0.5) / SUB)) hits++;
          }
        }
        if (hits === 0) continue;
        const a = hits / (SUB * SUB);
        const at = (y * width + x) * 4;
        for (let c = 0; c < 3; c++) {
          image.data[at + c] = Math.round(image.data[at + c] * (1 - a) + color[c] * a);
        }
      }
    }
  }
  return image;
}
