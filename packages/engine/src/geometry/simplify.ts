import simplify from 'simplify-js';
import { distance, type Point } from './point.js';
import { dedupeConsecutivePoints, openRing, polygonCentroid } from './path.js';

/**
 * Polyline/polygon simplification (Ramer-Douglas-Peucker, via `simplify-js`).
 *
 * Traced contours from the auto-digitizer arrive with one vertex per pixel
 * step. Simplifying before stitch generation is what keeps stitch counts sane
 * and stops the machine chattering along a staircase edge.
 */

/**
 * Simplifies an open path. `tolerance` is a world-space distance: no retained
 * point deviates from the original path by more than roughly this much.
 */
export function simplifyPolyline(
  points: readonly Point[],
  tolerance: number,
  highQuality = true,
): Point[] {
  if (points.length <= 2 || tolerance <= 0) return points.map((p) => ({ x: p.x, y: p.y }));
  const input = points.map((p) => ({ x: p.x, y: p.y }));
  const result = simplify(input, tolerance, highQuality);
  return result.length >= 2 ? result : input;
}

/**
 * Simplifies a closed ring.
 *
 * RDP anchors the first and last points, which on a ring would pin an
 * arbitrary vertex and leave the closing edge unconsidered. Rotating the ring
 * to start at the vertex farthest from the centroid (guaranteed to survive
 * simplification anyway) and explicitly closing it before the pass removes
 * both artefacts.
 */
export function simplifyPolygon(
  points: readonly Point[],
  tolerance: number,
  highQuality = true,
): Point[] {
  const ring = openRing(dedupeConsecutivePoints(points, 1e-9));
  if (ring.length <= 3 || tolerance <= 0) return ring;

  const center = polygonCentroid(ring);
  let anchor = 0;
  let best = -1;
  for (let i = 0; i < ring.length; i++) {
    const d = distance(ring[i], center);
    if (d > best) {
      best = d;
      anchor = i;
    }
  }

  const rotated: Point[] = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[(anchor + i) % ring.length];
    rotated.push({ x: p.x, y: p.y });
  }
  rotated.push({ x: rotated[0].x, y: rotated[0].y });

  const result = simplify(rotated, tolerance, highQuality);
  const reopened = openRing(result);
  // Never let simplification destroy a region outright.
  return reopened.length >= 3 ? reopened : ring;
}

/**
 * Drops vertices closer together than `minSpacing` while always keeping the
 * endpoints. Cheaper than RDP and useful as a pre-pass on pixel-traced data.
 */
export function decimateByDistance(points: readonly Point[], minSpacing: number): Point[] {
  if (points.length <= 2 || minSpacing <= 0) return points.map((p) => ({ x: p.x, y: p.y }));
  const out: Point[] = [{ x: points[0].x, y: points[0].y }];
  for (let i = 1; i < points.length - 1; i++) {
    if (distance(out[out.length - 1], points[i]) >= minSpacing) {
      out.push({ x: points[i].x, y: points[i].y });
    }
  }
  const last = points[points.length - 1];
  out.push({ x: last.x, y: last.y });
  return out;
}

/**
 * Chaikin corner cutting. One or two passes turn a staircase-y traced contour
 * into something a satin column can follow without visible facets.
 */
export function smoothPolyline(points: readonly Point[], iterations = 1, closed = false): Point[] {
  let current = points.map((p) => ({ x: p.x, y: p.y }));
  for (let pass = 0; pass < iterations; pass++) {
    if (current.length < 3) break;
    const next: Point[] = [];
    if (!closed) next.push({ x: current[0].x, y: current[0].y });
    const segmentCount = closed ? current.length : current.length - 1;
    for (let i = 0; i < segmentCount; i++) {
      const a = current[i];
      const b = current[(i + 1) % current.length];
      next.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y });
      next.push({ x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y });
    }
    if (!closed) next.push({ x: current[current.length - 1].x, y: current[current.length - 1].y });
    current = next;
  }
  return current;
}

export interface ContourOptions {
  /**
   * A vertex turning more than this many degrees, measured over `cornerReach`
   * either side, is a corner. Corners are kept exactly: fairing and
   * simplification work between them, never across them.
   */
  cornerAngle?: number;
  /** Arc distance either side of a vertex over which its turn is measured. */
  cornerReach?: number;
  /**
   * Taubin smoothing passes between corners. Zero for anti-aliased flat art,
   * whose sub-pixel contour is already the artwork; a few passes for traced
   * thread texture, whose wobble is not.
   */
  fairPasses?: number;
}

/** Arc-length parameterisation of a closed ring. */
function arcLengths(ring: readonly Point[]): { along: Float64Array; total: number; at: (s: number) => Point } {
  const n = ring.length;
  const along = new Float64Array(n + 1);
  for (let i = 1; i <= n; i++) along[i] = along[i - 1] + distance(ring[i - 1], ring[i % n]);
  const total = along[n];
  const at = (s: number): Point => {
    let t = ((s % total) + total) % total;
    let lo = 0;
    let hi = n;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (along[mid] <= t) lo = mid;
      else hi = mid;
    }
    const a = ring[lo];
    const b = ring[(lo + 1) % n];
    const span = along[lo + 1] - along[lo];
    t = span > 1e-12 ? (t - along[lo]) / span : 0;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  };
  return { along, total, at };
}

/** Indices of the vertices that are corners, in ring order. */
export function findContourCorners(
  ring: readonly Point[],
  cornerAngle: number,
  reach: number,
): number[] {
  const n = ring.length;
  if (n < 5 || reach <= 0) return [];
  const { along, total, at: pointAt } = arcLengths(ring);
  if (total <= reach * 4) return [];
  const limit = (cornerAngle * Math.PI) / 180;
  const turn = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = ring[i];
    const before = pointAt(along[i] - reach);
    const after = pointAt(along[i] + reach);
    const ax = p.x - before.x;
    const ay = p.y - before.y;
    const bx = after.x - p.x;
    const by = after.y - p.y;
    const la = Math.hypot(ax, ay);
    const lb = Math.hypot(bx, by);
    if (la < 1e-12 || lb < 1e-12) continue;
    turn[i] = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb))));
  }
  const corners: number[] = [];
  for (let i = 0; i < n; i++) {
    if (turn[i] < limit) continue;
    // A corner is the sharpest vertex within its own reach.
    let best = true;
    for (let k = 1; k < n && best; k++) {
      const j = (i + k) % n;
      const gap = along[j] - along[i] + (j < i ? total : 0);
      if (gap > reach) break;
      if (turn[j] > turn[i] || (turn[j] === turn[i] && j < i)) best = false;
    }
    for (let k = 1; k < n && best; k++) {
      const j = (i - k + n) % n;
      const gap = along[i] - along[j] + (j > i ? total : 0);
      if (gap > reach) break;
      if (turn[j] > turn[i]) best = false;
    }
    if (best) corners.push(i);
  }
  return corners;
}

/** Taubin smoothing (shrink-free) of an open run with both ends pinned. */
function fairRun(points: Point[], passes: number): Point[] {
  let current = points;
  if (current.length < 3) return current;
  for (let pass = 0; pass < passes; pass++) {
    for (const factor of [0.5, -0.53]) {
      const next = current.map((p) => ({ x: p.x, y: p.y }));
      for (let i = 1; i < current.length - 1; i++) {
        const mx = (current[i - 1].x + current[i + 1].x) / 2;
        const my = (current[i - 1].y + current[i + 1].y) / 2;
        next[i] = {
          x: current[i].x + factor * (mx - current[i].x),
          y: current[i].y + factor * (my - current[i].y),
        };
      }
      current = next;
    }
  }
  return current;
}

/**
 * Simplifies a traced closed contour without rounding its corners.
 *
 * Plain RDP over a whole ring treats a serif's sharp tip and a curve's
 * sampling noise alike. Splitting the ring at detected corners and simplifying
 * each span on its own keeps every corner exactly where the artwork put it,
 * while curves between them get the full tolerance. With no corners this is
 * `simplifyPolygon`, after optional fairing.
 */
export function simplifyContour(
  points: readonly Point[],
  tolerance: number,
  options: ContourOptions = {},
): Point[] {
  const ring = openRing(dedupeConsecutivePoints(points, 1e-9));
  if (ring.length <= 3) return ring;
  const reach = options.cornerReach ?? tolerance * 4;
  const corners = findContourCorners(ring, options.cornerAngle ?? 50, reach);
  const passes = options.fairPasses ?? 0;
  if (corners.length === 0) {
    if (passes <= 0) return simplifyPolygon(ring, tolerance);
    // Closed fairing: pin nothing, wrap around.
    let current = ring;
    for (let pass = 0; pass < passes; pass++) {
      for (const factor of [0.5, -0.53]) {
        current = current.map((p, i) => {
          const a = current[(i - 1 + current.length) % current.length];
          const b = current[(i + 1) % current.length];
          return {
            x: p.x + factor * ((a.x + b.x) / 2 - p.x),
            y: p.y + factor * ((a.y + b.y) / 2 - p.y),
          };
        });
      }
    }
    return simplifyPolygon(current, tolerance);
  }
  // A traced corner comes back chamfered: the contour cuts across the corner
  // pixel. Each corner moves to where its two edges, followed in from a
  // little way off, actually meet.
  const { along, total, at } = arcLengths(ring);
  const snapped = corners.map((i) => {
    const s = along[i];
    const corner = ring[i];
    const a1 = at(s - reach);
    const a2 = at(s - reach * 0.4);
    const b1 = at(s + reach * 0.4);
    const b2 = at(s + reach);
    const dax = a2.x - a1.x;
    const day = a2.y - a1.y;
    const dbx = b2.x - b1.x;
    const dby = b2.y - b1.y;
    const cross = dax * dby - day * dbx;
    if (Math.abs(cross) < 1e-9 * Math.hypot(dax, day) * Math.hypot(dbx, dby)) return corner;
    const t = ((b1.x - a1.x) * dby - (b1.y - a1.y) * dbx) / cross;
    const meet = { x: a1.x + t * dax, y: a1.y + t * day };
    return distance(meet, corner) <= reach * 0.5 ? meet : corner;
  });
  const trim = reach * 0.4;
  const out: Point[] = [];
  for (let c = 0; c < corners.length; c++) {
    const from = corners[c];
    const to = corners[(c + 1) % corners.length];
    const span: Point[] = [snapped[c]];
    const length = (along[to] - along[from] + total) % total || total;
    for (let i = (from + 1) % ring.length; i !== to; i = (i + 1) % ring.length) {
      const offset = (along[i] - along[from] + total) % total;
      if (offset > trim && offset < length - trim) span.push({ x: ring[i].x, y: ring[i].y });
    }
    span.push(snapped[(c + 1) % corners.length]);
    const faired = passes > 0 ? fairRun(span, passes) : span;
    const simplified = tolerance > 0 ? simplifyPolyline(faired, tolerance) : faired;
    // Drop the end: it is the next span's start.
    for (let i = 0; i < simplified.length - 1; i++) out.push(simplified[i]);
  }
  return out.length >= 3 ? out : ring;
}
