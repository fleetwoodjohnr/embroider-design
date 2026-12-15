import { tryBooleanRings } from '../geometry/boolean.js';
import { polygonArea, polylineLength, pointInPolygon } from '../geometry/path.js';
import { distance, type Point } from '../geometry/point.js';
import { groupRingsIntoRegions, regionToRings } from '../geometry/regions.js';
import { branchToColumnSpec, railsFromCenterline, type SatinColumnSpec } from './auto-satin.js';
import type { StitchSettings } from './settings.js';
import { skeletonizeRegion, type SkeletonBranch } from './skeleton.js';

/**
 * A broad shape with narrow limbs, split the way a digitizer splits it.
 *
 * A mug is a body and a handle; one fill across both runs its rows straight
 * through the handle's curve, and the handle reads as a smear of the body. A
 * digitizer fills the body and sews the handle as a satin column that turns
 * with it. Here the medial axis finds the limbs — stretches of it where the
 * shape is a ribbon no wider than a satin column — and the body is what is
 * left once they are cut away.
 */

export interface MixedRegionPlan {
  /** The broad part, as rings for one or more fills. */
  fills: Point[][][];
  /** Limbs, as satin columns: sewn after the fill so they cover the seam. */
  limbs: SatinColumnSpec[];
}

/** A limb at least this many of its own widths long; shorter is a corner of the body. */
const LIMB_LENGTH_RATIO = 3;
/** A ribbon's narrow quarter is at least this share of its wide quarter; a taper is not. */
const RIBBON_EVENNESS = 0.5;
/** How far a limb runs on into the body, under which the fill already lies. */
const SEAM_OVERLAP = 3;

function quantile(sorted: readonly number[], q: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * q)))];
}

/** The longest stretch of a branch where the shape is no wider than `maxWidth`. */
function narrowStretch(branch: SkeletonBranch, maxWidth: number): SkeletonBranch | null {
  let best: [number, number] | null = null;
  let start = -1;
  const n = branch.points.length;
  for (let i = 0; i <= n; i++) {
    const narrow = i < n && branch.halfWidths[i] * 2 <= maxWidth;
    if (narrow && start < 0) start = i;
    if (!narrow && start >= 0) {
      if (!best || i - start > best[1] - best[0]) best = [start, i];
      start = -1;
    }
  }
  if (!best || best[1] - best[0] < 2) return null;
  const [from, to] = best;
  return {
    points: branch.points.slice(from, to),
    halfWidths: branch.halfWidths.slice(from, to),
    closed: false,
    // A cut end runs into the body: no tip to extend there.
    startAtJunction: from > 0 || branch.startAtJunction,
    endAtJunction: to < n || branch.endAtJunction,
  };
}

/** Pushes a cut end a little into the body so the satin covers the seam. */
function runOn(spec: SatinColumnSpec, atStart: boolean, atEnd: boolean): SatinColumnSpec {
  const center = spec.center.map((p) => ({ ...p }));
  const halfWidths = [...spec.halfWidths];
  const extend = (from: Point, toward: Point): Point | null => {
    const length = distance(from, toward);
    if (length < 1e-9) return null;
    return {
      x: from.x + ((from.x - toward.x) / length) * SEAM_OVERLAP,
      y: from.y + ((from.y - toward.y) / length) * SEAM_OVERLAP,
    };
  };
  if (atStart) {
    const tip = extend(center[0], center[1]);
    if (tip) {
      center.unshift(tip);
      halfWidths.unshift(halfWidths[0]);
    }
  }
  if (atEnd) {
    const n = center.length;
    const tip = extend(center[n - 1], center[n - 2]);
    if (tip) {
      center.push(tip);
      halfWidths.push(halfWidths[halfWidths.length - 1]);
    }
  }
  return { ...spec, center, halfWidths, rails: railsFromCenterline(center, halfWidths, false) };
}

/** The area a column's rails enclose. */
function columnPolygon(spec: SatinColumnSpec): Point[] {
  return [...spec.rails.left, ...[...spec.rails.right].reverse()];
}

/**
 * Splits a region into a fill body and satin limbs, or returns null when it
 * has no limb worth separating — a plain blob, a broad panel.
 */
export function decomposeMixedRegion(
  rings: readonly (readonly Point[])[],
  settings: StitchSettings,
): MixedRegionPlan | null {
  // Coarser than a satin's own skeleton: a limb only has to be found and
  // measured to a quarter of the narrowest satin, and this runs on every fill.
  const branches = skeletonizeRegion(rings, {
    minCell: Math.max(1, settings.minSatinWidth / 4),
    targetCellsAcross: 160,
  });
  if (!branches || branches.length === 0) return null;
  const inside = (point: Point): boolean =>
    pointInPolygon(point, rings[0]) && !rings.slice(1).some((hole) => pointInPolygon(point, hole));

  const limbs: SatinColumnSpec[] = [];
  for (const branch of branches) {
    if (branch.closed) continue;
    const stretch = narrowStretch(branch, settings.maxSatinWidth);
    if (!stretch) continue;
    const widths = stretch.halfWidths.map((w) => w * 2).sort((a, b) => a - b);
    const median = quantile(widths, 0.5);
    if (median < settings.minSatinWidth) continue;
    if (quantile(widths, 0.25) < quantile(widths, 0.75) * RIBBON_EVENNESS) continue;
    if (polylineLength(stretch.points, false) < median * LIMB_LENGTH_RATIO) continue;
    const spec = branchToColumnSpec(stretch, median * 0.8, inside);
    if (!spec) continue;
    limbs.push(runOn(spec, stretch.startAtJunction, stretch.endAtJunction));
  }
  if (limbs.length === 0) return null;

  // The body is what the limbs leave. A limb's rails sit on the region's own
  // edge, so the difference also leaves hairline slivers along them; those
  // are under the satin and are dropped.
  const cut = tryBooleanRings(rings, limbs.map(columnPolygon), 'difference');
  if (cut.failed) return null;
  const minArea = settings.minSatinWidth * settings.minSatinWidth * 2;
  const fills = groupRingsIntoRegions(cut.rings)
    .filter((region) => {
      const area =
        Math.abs(polygonArea(region.outer)) -
        region.holes.reduce((sum, hole) => sum + Math.abs(polygonArea(hole)), 0);
      const width = (2 * area) / Math.max(1, polylineLength(region.outer, true));
      return area >= minArea && width >= settings.minSatinWidth / 2;
    })
    .map(regionToRings);
  if (fills.length === 0) return null;
  return { fills, limbs };
}
