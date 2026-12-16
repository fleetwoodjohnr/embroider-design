import { tagRuns, underlayRuns } from './run-order.js';
import type { Point } from '../geometry/point.js';
import { offsetPolygonSafe } from '../geometry/offset.js';
import { generateColumnStitches, orderSatinColumns, regionToSatinColumns } from './auto-satin.js';
import { generateTatamiFill } from './fill-tatami.js';
import { generateBeanStitch, generateRunningStitch } from './running-stitch.js';
import {
  generateSatinColumn,
  generateSatinFromCenterline,
  type SatinRails,
} from './satin-column.js';
import type { StitchSettings, StitchType } from './settings.js';
import { chooseStitchType, type ResolvedStitchType } from './stitch-router.js';
import { generateFillUnderlay, generateSatinUnderlay } from './underlay.js';
import { decomposeMixedRegion } from './decompose.js';
import { boundingBoxOfMany, polylineLength } from '../geometry/path.js';
import { measureRunCoverage } from './coverage.js';
import type { SatinColumnSpec } from './auto-satin.js';

/**
 * Turning one closed region into stitches, underlay and all.
 *
 * This is the entry point `document/compile.ts` calls per layer. Everything
 * below it is a building block; this is where the order is decided —
 * underlay first, then the visible pass.
 */

export interface RegionStitchResult {
  /** Contiguous paths. The caller travels (and trims) between them. */
  runs: Point[][];
  type: ResolvedStitchType;
  /** Human-readable justification, shown in the UI next to the layer. */
  reason: string;
}

/**
 * Grows a fill outward so it still meets its neighbours after the fabric pulls
 * in. Holes shrink for the same reason. An offset that fails validity checks is
 * skipped rather than forced — a bad offset is worse than none.
 */
export function applyFillPullCompensation(
  rings: readonly (readonly Point[])[],
  amount: number,
): Point[][] {
  if (amount <= 0) return rings.map((ring) => ring.map((p) => ({ ...p })));
  return rings.map((ring, index) => {
    const adjusted = offsetPolygonSafe(ring, index === 0 ? amount : -amount);
    return adjusted.length >= 3 ? adjusted : ring.map((p) => ({ ...p }));
  });
}

function fillRegion(rings: readonly (readonly Point[])[], settings: StitchSettings): Point[][] {
  const runs: Point[][] = [];
  for (const run of generateFillUnderlay(rings, settings)) runs.push(run);
  for (const run of runs) underlayRuns.add(run);
  const compensated = applyFillPullCompensation(rings, settings.pullCompensation);
  for (const run of generateTatamiFill(compensated, settings)) runs.push(run);
  return tagRuns(runs, 'fill');
}

/** Underlay then satin, for a column whose rails are already known. */
export function generateSatinRegion(rails: SatinRails, settings: StitchSettings): Point[][] {
  const runs: Point[][] = [];
  for (const run of generateSatinUnderlay(rails, settings)) runs.push(run);
  for (const run of runs) underlayRuns.add(run);
  const column = generateSatinColumn(rails, settings);
  if (column.length >= 2) runs.push(column);
  return runs;
}

export function generateRegionStitches(
  rings: readonly (readonly Point[])[],
  settings: StitchSettings,
  requested: StitchType = 'auto',
  /** Where the needle is, so the first column starts near it. */
  start?: Point,
  /**
   * `strokes`: the shape is made of pen strokes — a glyph — and keeps satin
   * even where its corners leave a little fabric bare, because a filled
   * letter reads worse than a small notch at a corner.
   */
  options: { strokes?: boolean } = {},
): RegionStitchResult {
  const decision = chooseStitchType(rings, settings, requested);

  // A hairline sewn as a bean around its outline puts six passes of thread on
  // something under a millimetre wide. One bean down the middle is what a
  // digitizer would do, so take the centre line when the skeleton gives one.
  if (decision.type === 'bean' && requested === 'auto') {
    const columns = regionToSatinColumns(rings, settings);
    const runs: Point[][] = [];
    const local = detailSettings(rings, settings);
    const ordered = orderSatinColumns(columns ?? [], start);
    const stubs = stubColumns(ordered);
    for (const column of ordered) {
      if (stubs.has(column)) continue;
      const path = generateBeanStitch(column.center, local, { closed: column.closed });
      if (path.length >= 2) runs.push(path);
    }
    if (runs.length > 0)
      return { runs, type: 'bean', reason: `${decision.reason} — sewn down its centre` };
  }

  if (decision.type === 'running' || decision.type === 'bean') {
    const runs: Point[][] = [];
    for (const ring of rings) {
      if (ring.length < 2) continue;
      const path =
        decision.type === 'bean'
          ? generateBeanStitch(ring, settings, { closed: true })
          : generateRunningStitch(ring, settings, { closed: true });
      if (path.length >= 2) runs.push(path);
    }
    return { runs, type: decision.type, reason: decision.reason };
  }

  if (decision.type === 'satin') {
    // One column per stroke, found from the medial axis. A letter is rarely a
    // single column — an "H" is three — and pairing up its outline directly
    // would fold stitches straight across the letter.
    const columns = regionToSatinColumns(rings, settings);
    if (columns && columns.length > 0) {
      const runs = sewColumns(orderSatinColumns(columns, start), settings, rings);
      if (runs.length > 0) {
        const suffix = columns.length > 1 ? ` (${columns.length} columns)` : '';
        const fill =
          requested === 'auto' && !options.strokes
            ? fillIfItCoversBetter(rings, runs, settings)
            : null;
        if (fill) return fill;
        return { runs, type: 'satin', reason: `${decision.reason}${suffix}` };
      }
    }
    // No stroke structure — a disc or a blob. Its measured width said satin,
    // but there is no column to walk, and filling is always safe.
    return {
      runs: fillRegion(rings, settings),
      type: 'fill',
      reason: 'No stroke structure for a satin column',
    };
  }

  // A broad body with narrow limbs: fill the body, satin the limbs.
  if (requested === 'auto') {
    const mixed = decomposeMixedRegion(rings, settings);
    if (mixed) {
      const runs: Point[][] = [];
      for (const fill of mixed.fills) runs.push(...fillRegion(fill, settings));
      const from =
        runs.length > 0 ? runs[runs.length - 1][runs[runs.length - 1].length - 1] : start;
      runs.push(...sewColumns(orderSatinColumns(mixed.limbs, from), settings, rings));
      const limbs = mixed.limbs.length;
      const fill = fillIfItCoversBetter(rings, runs, settings);
      if (fill) return fill;
      return {
        runs,
        type: 'fill',
        reason: `${decision.reason} — filled, with ${limbs} narrow part${limbs === 1 ? '' : 's'} in satin`,
      };
    }
  }

  return { runs: fillRegion(rings, settings), type: 'fill', reason: decision.reason };
}

/** Share of a region left bare above which an automatic satin is second-guessed. */
const SATIN_UNCOVERED = 0.04;
/** Largest bare patch, in mm², that still counts as a notch where strokes meet. */
const NOTCH_MM2 = 5;

/**
 * Satin follows a medial axis, and on an organic blob the axis has spurs:
 * the columns fan out across lobes and leave fabric showing between them,
 * which no amount of density fixes. When the satin leaves more than a few
 * per cent of the region bare, a fill is generated too, and it is sewn if it
 * covers at least twice as well without breaking into many more pieces.
 * Returns the fill only when it wins.
 */
function fillIfItCoversBetter(
  rings: readonly (readonly Point[])[],
  runs: readonly Point[][],
  settings: StitchSettings,
): RegionStitchResult | null {
  const top = runs.filter((run) => !underlayRuns.has(run));
  const satin = measureRunCoverage([rings], top, settings.satinDensity);
  if (!satin || satin.uncovered <= SATIN_UNCOVERED) return null;
  const fill = fillRegion(rings, settings);
  const fillTop = fill.filter((run) => !underlayRuns.has(run));
  // A network of strokes — a web, a snowflake — fills as dozens of separate
  // scraps, each a jump, and its satin's bare patches are only the notches
  // where strokes meet: keep the satin. A bare patch bigger than a notch is a
  // hole in the design, worth the extra pieces.
  const fragments = fillTop.length > Math.max(2, top.length * 2);
  if (fragments && satin.largestGapMm2 < NOTCH_MM2) return null;
  const filled = measureRunCoverage([rings], fillTop, settings.satinDensity);
  if (!filled || filled.uncovered >= satin.uncovered / 2) return null;
  return {
    runs: fill,
    type: 'fill',
    reason: `Satin would leave ${Math.round(satin.uncovered * 100)}% of this shape bare — filled instead`,
  };
}

/**
 * Settings for detail sewn down a centreline. A 2.5 mm stitch cuts straight
 * across the curve of a 3 mm letter; small shapes get stitches scaled to
 * them, never shorter than a millimetre.
 */
function detailSettings(
  rings: readonly (readonly Point[])[],
  settings: StitchSettings,
): StitchSettings {
  const box = boundingBoxOfMany(rings);
  if (!box) return settings;
  const span = Math.max(box.maxX - box.minX, box.maxY - box.minY);
  const length = Math.min(settings.stitchLength, Math.max(10, span / 4));
  return length < settings.stitchLength ? { ...settings, stitchLength: length } : settings;
}

/** Under 0.3 mm a stitch cuts the thread rather than holds it. */
const STUB_LENGTH = 3;

/**
 * A skeleton leaves stubs where hairlines meet and spurs off their sides: a
 * bean along one too short to hold is three stitches piled on one spot.
 * Skipped while the shape has longer lines to carry it; a shape that is
 * nothing but stubs — a dot of a detail — keeps them.
 */
function stubColumns(columns: readonly SatinColumnSpec[]): Set<SatinColumnSpec> {
  const stubs = columns.filter(
    (column) => !column.closed && polylineLength(column.center) < STUB_LENGTH,
  );
  return new Set(stubs.length < columns.length ? stubs : []);
}

/**
 * Satin for columns wide enough to hold one, a bean down the centre for
 * those that are not. A serif's hairline joined to a broad stem is one region;
 * a satin across the hairline is narrower than the thread lies flat, and it
 * sews as a lump.
 */
function sewColumns(
  columns: readonly SatinColumnSpec[],
  settings: StitchSettings,
  rings: readonly (readonly Point[])[],
): Point[][] {
  const runs: Point[][] = [];
  const local = detailSettings(rings, settings);
  const stubs = stubColumns(columns);
  for (const column of columns) {
    const widths = [...column.halfWidths].sort((a, b) => a - b);
    const width = widths[widths.length >> 1] * 2;
    if (width < settings.minSatinWidth * 0.75) {
      if (stubs.has(column)) continue;
      const path = generateBeanStitch(column.center, local, { closed: column.closed });
      if (path.length >= 2) runs.push(...tagRuns([path], 'running'));
      continue;
    }
    for (const run of tagRuns(generateColumnStitches(column, settings), 'satin')) runs.push(run);
  }
  return runs;
}

/** Stitches an open path — the stroke tools and traced centrelines use this. */
export function generatePathStitches(
  path: readonly Point[],
  settings: StitchSettings,
  type: 'running' | 'bean' = 'running',
): Point[][] {
  const generated =
    type === 'bean' ? generateBeanStitch(path, settings) : generateRunningStitch(path, settings);
  return generated.length >= 2 ? [generated] : [];
}

/** Thread width below which a drawn line is lighter than any thread: one pass. */
const SINGLE_PASS_WIDTH = 3;

/**
 * A drawn line of known width, sewn down its centre: satin when it is wide
 * enough to hold one, a bean when it is at least a thread wide, and a single
 * running pass when it is finer than the thread itself.
 */
export function generateCenterlineStroke(
  path: readonly Point[],
  width: number,
  settings: StitchSettings,
): RegionStitchResult {
  const mm = (width / 10).toFixed(2);
  if (width >= settings.minSatinWidth) {
    const half = path.map(() => width / 2);
    const column = generateSatinFromCenterline(path, half, settings);
    return {
      runs: column.length >= 2 ? [column] : [],
      type: 'satin',
      reason: `${mm} mm line — satin`,
    };
  }
  const local = detailSettings([path], settings);
  if (width >= SINGLE_PASS_WIDTH) {
    const bean = generateBeanStitch(path, local);
    return {
      runs: bean.length >= 2 ? [bean] : [],
      type: 'bean',
      reason: `${mm} mm line — bean stitch`,
    };
  }
  const run = generateRunningStitch(path, local);
  return {
    runs: run.length >= 2 ? [run] : [],
    type: 'running',
    reason: `${mm} mm hairline — finer than the thread, one running pass`,
  };
}
