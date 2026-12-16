import { boundingBoxOfMany } from '../geometry/path.js';
import type { Point } from '../geometry/point.js';
import type { RingRegion } from '../geometry/regions.js';
import type { EmbPattern } from '../pattern/emb-pattern.js';
import { StitchCommand } from '../pattern/stitch.js';

/**
 * How much of the artwork the thread actually covers.
 *
 * Every visible stitch is drawn as what it is on the fabric — a capsule one
 * thread wide along the stitch — and the design's filled areas are compared
 * against the union. What is left is bare fabric the artwork meant to be
 * covered: gaps between colours, a fill that fell short, a narrow part sewn as
 * a single line. Underlay does not count; it is hidden, not coverage.
 */

export interface CoverageReport {
  /** Share of the filled artwork with no top stitch over it, 0..1. */
  uncovered: number;
  /** Bare area inside the artwork, in mm². */
  uncoveredMm2: number;
  /** The largest single bare patch, in mm². */
  largestGapMm2: number;
  /** Raster cell used, in design units. */
  cell: number;
}

/** The finest raster used: 0.1 mm. */
const MIN_CELL = 1;
/** Cap on raster cells, so a hoop-sized design stays quick. */
const MAX_CELLS = 2_000_000;

/** Even-odd fill of one region's rings into a shared grid. */
function fillRegion(
  data: Uint8Array,
  width: number,
  height: number,
  originX: number,
  originY: number,
  cell: number,
  rings: readonly (readonly Point[])[],
): void {
  const box = boundingBoxOfMany(rings);
  if (!box) return;
  const j0 = Math.max(0, Math.floor((box.minY - originY) / cell));
  const j1 = Math.min(height - 1, Math.ceil((box.maxY - originY) / cell));
  const crossings: number[] = [];
  for (let j = j0; j <= j1; j++) {
    const y = originY + (j + 0.5) * cell;
    crossings.length = 0;
    for (const ring of rings) {
      for (let i = 0, prev = ring.length - 1; i < ring.length; prev = i++) {
        const a = ring[prev];
        const b = ring[i];
        if (a.y > y !== b.y > y) crossings.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
    }
    crossings.sort((p, q) => p - q);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((crossings[k] - originX) / cell - 0.5));
      const i1 = Math.min(width - 1, Math.floor((crossings[k + 1] - originX) / cell - 0.5));
      for (let i = i0; i <= i1; i++) data[j * width + i] = 1;
    }
  }
}

/** Marks every cell whose centre lies within `radius` of the segment a-b. */
function stampSegment(
  covered: Uint8Array,
  width: number,
  height: number,
  originX: number,
  originY: number,
  cell: number,
  a: Point,
  b: Point,
  radius: number,
): void {
  const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - radius - originX) / cell));
  const i1 = Math.min(width - 1, Math.ceil((Math.max(a.x, b.x) + radius - originX) / cell));
  const j0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - radius - originY) / cell));
  const j1 = Math.min(height - 1, Math.ceil((Math.max(a.y, b.y) + radius - originY) / cell));
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  const r2 = radius * radius;
  for (let j = j0; j <= j1; j++) {
    const y = originY + (j + 0.5) * cell;
    for (let i = i0; i <= i1; i++) {
      const x = originX + (i + 0.5) * cell;
      const t =
        length2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / length2)) : 0;
      const ex = x - (a.x + t * dx);
      const ey = y - (a.y + t * dy);
      if (ex * ex + ey * ey <= r2) covered[j * width + i] = 1;
    }
  }
}

/** Coverage of a compiled pattern's top stitching over the areas that sewed. */
export function measureCoverage(
  areas: readonly RingRegion[],
  pattern: EmbPattern,
  /** One pass of thread, in design units: 4 for 40 wt. */
  threadWidth = 4,
): CoverageReport | null {
  const runs: Point[][] = [];
  let current: Point[] = [];
  for (const stitch of pattern.stitches) {
    if (stitch.command === StitchCommand.STITCH && !stitch.underlay) {
      current.push(stitch);
      continue;
    }
    if (current.length > 1) runs.push(current);
    current = stitch.command === StitchCommand.STITCH ? [stitch] : [];
  }
  if (current.length > 1) runs.push(current);
  return measureRunCoverage(
    areas.map((region) => [region.outer, ...region.holes]),
    runs,
    threadWidth,
  );
}

/**
 * Coverage of stitch runs over areas, each area given as even-odd rings. The
 * runs are taken as top stitching: leave underlay out.
 */
export function measureRunCoverage(
  areas: readonly (readonly (readonly Point[])[])[],
  runs: readonly (readonly Point[])[],
  threadWidth = 4,
): CoverageReport | null {
  const box = boundingBoxOfMany(areas.flat().filter((ring) => ring.length >= 3));
  if (!box) return null;
  const spanX = box.maxX - box.minX;
  const spanY = box.maxY - box.minY;
  const cell = Math.max(MIN_CELL, Math.sqrt((spanX * spanY) / MAX_CELLS));
  const originX = box.minX - cell;
  const originY = box.minY - cell;
  const width = Math.ceil(spanX / cell) + 3;
  const height = Math.ceil(spanY / cell) + 3;

  const inside = new Uint8Array(width * height);
  for (const rings of areas) {
    if (!rings[0] || rings[0].length < 3) continue;
    fillRegion(inside, width, height, originX, originY, cell, rings);
  }

  const covered = new Uint8Array(width * height);
  for (const run of runs)
    for (let i = 1; i < run.length; i++)
      stampSegment(
        covered,
        width,
        height,
        originX,
        originY,
        cell,
        run[i - 1],
        run[i],
        threadWidth / 2,
      );

  let total = 0;
  let bare = 0;
  for (let i = 0; i < inside.length; i++) {
    if (!inside[i]) continue;
    total++;
    if (!covered[i]) bare++;
  }
  if (total === 0) return null;

  // Largest bare patch, 4-connected.
  let largest = 0;
  const seen = new Uint8Array(inside.length);
  const stack: number[] = [];
  for (let start = 0; start < inside.length; start++) {
    if (!inside[start] || covered[start] || seen[start]) continue;
    let size = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const index = stack.pop() as number;
      size++;
      const x = index % width;
      for (const next of [index - 1, index + 1, index - width, index + width]) {
        if (next < 0 || next >= inside.length) continue;
        if ((next === index - 1 && x === 0) || (next === index + 1 && x === width - 1)) continue;
        if (!inside[next] || covered[next] || seen[next]) continue;
        seen[next] = 1;
        stack.push(next);
      }
    }
    largest = Math.max(largest, size);
  }

  const mm2 = (cells: number): number => (cells * cell * cell) / 100;
  return {
    uncovered: bare / total,
    uncoveredMm2: mm2(bare),
    largestGapMm2: mm2(largest),
    cell,
  };
}
