import type { Point } from '../geometry/point.js';
import { polygonArea } from '../geometry/path.js';
import { simplifyContour, simplifyPolygon, smoothPolyline } from '../geometry/simplify.js';
import type { Mask } from './mask-ops.js';

/**
 * Contour tracing: a binary mask in, closed rings out.
 *
 * This walks the boundary between filled and empty cells rather than sampling
 * a field, so every ring it produces is exactly the pixel boundary — closed,
 * non-self-intersecting, and immediately usable by `groupRingsIntoRegions`
 * and the stitch generators. A general-purpose SVG tracer would hand back
 * smoothed curves in its own path format that would have to be converted back
 * into rings before anything here could use them.
 */

export interface TraceOptions {
  /** World units per pixel. */
  scale?: number;
  originX?: number;
  originY?: number;
  /**
   * Simplification tolerance in world units. Traced boundaries are
   * staircases; left alone they would put a vertex every pixel. Defaults to
   * one pixel, which flattens the staircase without rounding real corners.
   */
  simplifyTolerance?: number;
  /** Rings enclosing less than this area (world units squared) are dropped. */
  minArea?: number;
  /**
   * Chaikin corner-cutting passes on the raw staircase, before
   * simplification. Cutting first turns each one-pixel step into a curve the
   * simplifier then thins, where simplifying first would leave long facets
   * whose corners a later cut rounds visibly. 0 disables.
   */
  smoothIterations?: number;
}

/** Step directions, indexed 0..3: +x, +y, -x, -y. */
const STEP_X = [1, 0, -1, 0];
const STEP_Y = [0, 1, 0, -1];

/**
 * Traces every boundary of a mask.
 *
 * Each filled cell contributes its exposed edges, oriented so the fill is
 * consistently on one side; chaining them end to end yields closed loops —
 * outer boundaries one way round, holes the other. Nesting is not resolved
 * here: pass the result to `groupRingsIntoRegions`.
 *
 * Where two filled cells touch only at a corner, the walk prefers the turn
 * that keeps them in one loop, matching the 8-connectivity that
 * `labelComponents` uses. Otherwise a diagonal chain would be one component
 * by one measure and several shapes by the other.
 */
export function traceMaskRings(mask: Mask, options: TraceOptions = {}): Point[][] {
  const scale = options.scale ?? 1;
  const originX = options.originX ?? 0;
  const originY = options.originY ?? 0;
  const tolerance = options.simplifyTolerance ?? scale;
  const minArea = options.minArea ?? 0;
  const smoothIterations = options.smoothIterations ?? 0;

  const { width, height } = mask;
  const latticeWidth = width + 1;
  const vertexCount = latticeWidth * (height + 1);
  const hasEdge = new Uint8Array(vertexCount * 4);
  const used = new Uint8Array(vertexCount * 4);

  const filled = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < width && y < height && mask.data[y * width + x] === 1;
  const vertex = (x: number, y: number): number => y * latticeWidth + x;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!filled(x, y)) continue;
      // Clockwise around the cell in screen coordinates, so the fill is always
      // on the same side of every edge and the loops chain up consistently.
      if (!filled(x, y - 1)) hasEdge[vertex(x, y) * 4 + 0] = 1;
      if (!filled(x + 1, y)) hasEdge[vertex(x + 1, y) * 4 + 1] = 1;
      if (!filled(x, y + 1)) hasEdge[vertex(x + 1, y + 1) * 4 + 2] = 1;
      if (!filled(x - 1, y)) hasEdge[vertex(x, y + 1) * 4 + 3] = 1;
    }
  }

  const rings: Point[][] = [];
  for (let start = 0; start < vertexCount; start++) {
    for (let startDir = 0; startDir < 4; startDir++) {
      if (hasEdge[start * 4 + startDir] === 0 || used[start * 4 + startDir] === 1) continue;

      const ring: Point[] = [];
      let current = start;
      let direction = startDir;
      for (;;) {
        if (used[current * 4 + direction] === 1) break;
        used[current * 4 + direction] = 1;

        const y = Math.floor(current / latticeWidth);
        const x = current - y * latticeWidth;
        ring.push({ x: originX + x * scale, y: originY + y * scale });

        const next = vertex(x + STEP_X[direction], y + STEP_Y[direction]);
        // Turn preference: the first option keeps corner-touching cells in a
        // single loop; the rest fall back through straight, right, reverse.
        let chosen = -1;
        for (const offset of [3, 0, 1, 2]) {
          const candidate = (direction + offset) % 4;
          if (hasEdge[next * 4 + candidate] === 1 && used[next * 4 + candidate] === 0) {
            chosen = candidate;
            break;
          }
        }
        if (chosen < 0) break;
        current = next;
        direction = chosen;
      }

      if (ring.length < 4) continue;
      const smoothed = smoothIterations > 0 ? smoothPolyline(ring, smoothIterations, true) : ring;
      // Keep polygon corners when a small set of straight edges explains the mask.
      const polygon = tolerance > 0 ? simplifyPolygon(ring, Math.max(scale, tolerance)) : ring;
      const geometric =
        polygon.length >= 3 &&
        polygon.length <= 6 &&
        Math.abs(polygonArea(polygon) - polygonArea(ring)) <= polygonArea(ring) * 0.025;
      const simplified = geometric
        ? polygon
        : tolerance > 0
          ? simplifyPolygon(smoothed, tolerance)
          : smoothed;
      if (simplified.length < 3) continue;
      if (minArea > 0 && polygonArea(simplified) < minArea) continue;
      rings.push(simplified);
    }
  }
  return rings;
}

export interface FieldTraceOptions {
  /** World units per pixel. */
  scale?: number;
  originX?: number;
  originY?: number;
  /** Iso level. 0.5 puts the edge where the artwork is half covered. */
  level?: number;
  /** Simplification tolerance in world units. Defaults to a quarter pixel. */
  simplifyTolerance?: number;
  /** Rings enclosing less than this area (world units squared) are dropped. */
  minArea?: number;
  /** See `ContourOptions`. */
  cornerAngle?: number;
  fairPasses?: number;
  /** Arc length, in pixels, a corner's turn is measured over. Default 2.5. */
  cornerReach?: number;
  /** Only cells inside this pixel box (inclusive) can hold a crossing. */
  box?: { minX: number; minY: number; maxX: number; maxY: number };
}

/**
 * Edge pairs per marching-squares case, by corner bits tl=8 tr=4 br=2 bl=1.
 * Edges: 0 top, 1 right, 2 bottom, 3 left. Saddles (5, 10) are resolved by
 * the cell's centre value in `traceFieldContours`.
 */
const CASE_EDGES: readonly (readonly number[])[] = [
  [],
  [3, 2],
  [2, 1],
  [3, 1],
  [0, 1],
  [],
  [0, 2],
  [0, 3],
  [0, 3],
  [0, 2],
  [],
  [0, 1],
  [3, 1],
  [2, 1],
  [3, 2],
  [],
];

/**
 * Sub-pixel contours of a coverage field: marching squares with linear
 * interpolation.
 *
 * `traceMaskRings` can only put an edge on a pixel boundary, so a curve comes
 * out as a staircase that smoothing then has to guess its way back from, and a
 * serif's tip is rounded off by the guess. Here each sample is the share of the
 * pixel the colour covers, and the edge is placed where the coverage crosses
 * `level` between two pixel centres. Anti-aliased artwork already holds its
 * true outline to a fraction of a pixel; this reads it back.
 *
 * Samples are pixel centres, so coordinates are in pixel units offset by half
 * a pixel, then scaled. The field is padded with zero, so every ring closes.
 * Two colours whose coverages sum to one along their shared boundary (a blend
 * of exactly those two) cross `level` at the same place, which is what keeps
 * neighbouring colours from opening gaps or piling overlaps.
 */
export function traceFieldContours(
  field: ArrayLike<number>,
  width: number,
  height: number,
  options: FieldTraceOptions = {},
): Point[][] {
  const scale = options.scale ?? 1;
  const originX = options.originX ?? 0;
  const originY = options.originY ?? 0;
  const level = options.level ?? 0.5;
  const tolerance = options.simplifyTolerance ?? scale * 0.25;
  const minArea = options.minArea ?? 0;
  const box = options.box ?? { minX: 0, minY: 0, maxX: width - 1, maxY: height - 1 };

  // Padded sample grid: sample (gx, gy) is pixel (gx - 1, gy - 1).
  const gw = width + 2;
  const sample = (gx: number, gy: number): number => {
    const x = gx - 1;
    const y = gy - 1;
    if (x < 0 || y < 0 || x >= width || y >= height) return 0;
    return field[y * width + x];
  };
  /** Edge id: 2 * sample index for the horizontal edge to the right, +1 for the one below. */
  const crossings = new Map<number, Point>();
  const crossing = (gx: number, gy: number, horizontal: boolean): number => {
    const id = 2 * (gy * gw + gx) + (horizontal ? 0 : 1);
    if (!crossings.has(id)) {
      const a = sample(gx, gy);
      const b = horizontal ? sample(gx + 1, gy) : sample(gx, gy + 1);
      const t = b === a ? 0.5 : Math.max(0, Math.min(1, (level - a) / (b - a)));
      const px = gx - 0.5 + (horizontal ? t : 0);
      const py = gy - 0.5 + (horizontal ? 0 : t);
      crossings.set(id, { x: originX + px * scale, y: originY + py * scale });
    }
    return id;
  };

  const links = new Map<number, number[]>();
  const link = (a: number, b: number): void => {
    const la = links.get(a);
    if (la) la.push(b);
    else links.set(a, [b]);
    const lb = links.get(b);
    if (lb) lb.push(a);
    else links.set(b, [a]);
  };

  // Cells span samples (cx..cx+1, cy..cy+1); restrict to the box plus padding.
  const x0 = Math.max(0, box.minX);
  const y0 = Math.max(0, box.minY);
  const x1 = Math.min(width, box.maxX + 1);
  const y1 = Math.min(height, box.maxY + 1);
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      const tl = sample(cx, cy);
      const tr = sample(cx + 1, cy);
      const br = sample(cx + 1, cy + 1);
      const bl = sample(cx, cy + 1);
      const code =
        (tl >= level ? 8 : 0) | (tr >= level ? 4 : 0) | (br >= level ? 2 : 0) | (bl >= level ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const edge = (e: number): number =>
        e === 0
          ? crossing(cx, cy, true)
          : e === 1
            ? crossing(cx + 1, cy, false)
            : e === 2
              ? crossing(cx, cy + 1, true)
              : crossing(cx, cy, false);
      if (code === 5 || code === 10) {
        const centre = (tl + tr + br + bl) / 4 >= level;
        // Inside corners joined through the centre cut off the outside ones.
        const cutTlBr = code === 5 ? centre : !centre;
        if (cutTlBr) {
          link(edge(0), edge(3));
          link(edge(2), edge(1));
        } else {
          link(edge(0), edge(1));
          link(edge(3), edge(2));
        }
        continue;
      }
      const [a, b] = CASE_EDGES[code];
      link(edge(a), edge(b));
    }
  }

  const rings: Point[][] = [];
  const visited = new Set<number>();
  for (const start of links.keys()) {
    if (visited.has(start)) continue;
    const ids: number[] = [];
    let previous = -1;
    let current = start;
    for (;;) {
      visited.add(current);
      ids.push(current);
      const next = (links.get(current) ?? []).find((n) => n !== previous && !visited.has(n));
      if (next === undefined) break;
      previous = current;
      current = next;
    }
    if (ids.length < 3) continue;
    const ring = ids.map((id) => crossings.get(id) as Point);
    const simplified =
      tolerance > 0
        ? simplifyContour(ring, tolerance, {
            cornerAngle: options.cornerAngle,
            cornerReach: scale * (options.cornerReach ?? 2.5),
            fairPasses: options.fairPasses,
          })
        : ring;
    if (simplified.length < 3) continue;
    if (minArea > 0 && polygonArea(simplified) < minArea) continue;
    rings.push(simplified);
  }
  return rings;
}
