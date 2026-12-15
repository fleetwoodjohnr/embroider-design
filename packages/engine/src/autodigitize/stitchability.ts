import { boundingBoxOfMany } from '../geometry/path.js';
import { regionToRings } from '../geometry/regions.js';
import { mmToUnits, unitsToMm } from '../pattern/units.js';
import { parseMaterial, type MaterialKey } from '../stitchgen/materials.js';
import { skeletonizeRegion } from '../stitchgen/skeleton.js';
import type { AutoDigitizeResult } from './pipeline.js';

/**
 * Whether a trace will survive being sewn at its size, measured in mm.
 *
 * Thread has a width. A stroke narrower than one pass of it cannot be shown
 * as drawn; a counter narrower than a pass closes; a letter shorter than a few
 * millimetres has no room for its strokes at all. This measures those
 * features on the trace and turns them into a size recommendation. The
 * thresholds are starting points from digitizing practice, to be confirmed
 * by a sew-out (docs/physical-validation.md).
 */

export interface StitchabilityReport {
  widthMm: number;
  /** Thinnest stroke anywhere in the artwork, hairlines included. */
  thinnestStrokeMm: number | null;
  /** Typical stroke of the artwork's main shapes. */
  typicalStrokeMm: number | null;
  /** Median letter height of detected lettering. */
  capHeightMm: number | null;
  /** Narrowest enclosed counter or hole. */
  smallestCounterMm: number | null;
  /** Width from which every feature is comfortable to sew; 0 when nothing was measured. */
  recommendedWidthMm: number;
  /** Width below which lettering or counters fail outright; 0 when nothing limits it. */
  minimumWidthMm: number;
  /** Specific, physical findings, worst first. */
  issues: string[];
}

/** Letters shorter than this are hard to read in 40 wt; 60 wt manages a little less. */
const LEGIBLE_CAP_MM = { 40: 5, 60: 4 } as const;
/** Below this, letters cannot be read at all. */
const MINIMUM_CAP_MM = { 40: 3.5, 60: 3 } as const;
/** Regions measured for stroke width, largest first; enough for any logo. */
const MAX_MEASURED = 80;

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
}

function roundUp(mm: number): number {
  return Math.ceil(mm / 5) * 5;
}

export function assessStitchability(
  trace: Pick<AutoDigitizeResult, 'colors' | 'width' | 'textLines'>,
  material: MaterialKey | string = 'woven40',
): StitchabilityReport {
  const { thread } = parseMaterial(material);
  const widthMm = unitsToMm(trace.width);
  const threadUnits = mmToUnits(thread.widthMm);

  const regions = trace.colors
    .flatMap((c) => c.regions)
    .map((region) => ({ region, box: boundingBoxOfMany([region.outer]) }))
    .filter((r) => r.box)
    .sort(
      (a, b) =>
        (b.box!.maxX - b.box!.minX) * (b.box!.maxY - b.box!.minY) -
        (a.box!.maxX - a.box!.minX) * (a.box!.maxY - a.box!.minY),
    );

  // Stroke widths from the medial axis: the width a stroke really has, not
  // the width of its bounding box.
  const thin: number[] = [];
  const typical: number[] = [];
  for (const { region } of regions.slice(0, MAX_MEASURED)) {
    const branches = skeletonizeRegion(regionToRings(region), {
      minCell: Math.max(0.5, threadUnits / 4),
      targetCellsAcross: 300,
    });
    const widths = (branches ?? []).flatMap((b) => b.halfWidths.map((w) => w * 2));
    if (widths.length === 0) continue;
    widths.sort((a, b) => a - b);
    thin.push(widths[Math.floor(widths.length * 0.1)]);
    typical.push(widths[widths.length >> 1]);
  }
  for (const c of trace.colors) for (const s of c.strokes ?? []) thin.push(s.width);

  const counters: number[] = [];
  for (const { region } of regions) {
    for (const hole of region.holes) {
      const box = boundingBoxOfMany([hole]);
      if (box) counters.push(Math.min(box.maxX - box.minX, box.maxY - box.minY));
    }
  }

  const letterHeights = (trace.textLines ?? []).flatMap((line) =>
    line.map(({ color, region }) => {
      const box = boundingBoxOfMany([trace.colors[color].regions[region].outer]);
      return box ? box.maxY - box.minY : 0;
    }),
  );

  const thinnest = thin.length ? Math.min(...thin) : null;
  const cap = median(letterHeights.filter((h) => h > 0));
  const counter = counters.length ? Math.min(...counters) : null;
  const stroke = median(typical);

  // The scale each feature asks for: below 1, it is fine smaller than this.
  const recommended: number[] = [];
  const minimum: number[] = [];
  const issues: string[] = [];
  const mm = (units: number): string => unitsToMm(units).toFixed(units < 10 ? 2 : 1);
  const weight = thread.weight;

  if (cap !== null) {
    recommended.push(mmToUnits(LEGIBLE_CAP_MM[weight]) / cap);
    minimum.push(mmToUnits(MINIMUM_CAP_MM[weight]) / cap);
  }
  if (counter !== null) {
    recommended.push((threadUnits * 2) / counter);
    minimum.push(threadUnits / counter);
  }
  // Main strokes at least one pass of thread wide, so a running line can
  // stand for them. The thinnest lines are only reported: tapered terminals
  // and hairlines thin to nothing at any size.
  if (stroke !== null) recommended.push(threadUnits / stroke);

  const recommendedWidthMm = recommended.length ? roundUp(widthMm * Math.max(...recommended)) : 0;
  const minimumWidthMm = minimum.length ? roundUp(widthMm * Math.max(...minimum)) : 0;

  if (cap !== null && cap < mmToUnits(LEGIBLE_CAP_MM[weight]) && recommendedWidthMm > widthMm) {
    const strokes = thinnest !== null ? `, thinnest strokes ${mm(thinnest)} mm` : '';
    issues.push(
      `Lettering is ${mm(cap)} mm tall${strokes} — small for ${weight} wt thread. ` +
        `Enlarge to at least ${recommendedWidthMm} mm wide${weight === 40 ? ', use 60 wt' : ''}, ` +
        'or replace it with editable lettering.',
    );
  }
  if (counter !== null && counter < threadUnits * 2) {
    issues.push(
      `The smallest counter is ${mm(counter)} mm across and will close up; ` +
        `it stays open from about ${roundUp(widthMm * ((threadUnits * 2) / counter))} mm wide.`,
    );
  }
  if (thinnest !== null && thinnest < threadUnits) {
    issues.push(
      `The thinnest lines are ${mm(thinnest)} mm, finer than one ${thread.widthMm} mm pass of ` +
        `${weight} wt thread; they are sewn as a single running stitch and will look heavier than drawn.`,
    );
  }
  if (stroke !== null && stroke < mmToUnits(thread.minSatinMm)) {
    issues.push(
      `Most strokes are ${mm(stroke)} mm wide, too narrow for satin; they are sewn as ` +
        `bean or running stitch. Satin starts at about ${roundUp(widthMm * (mmToUnits(thread.minSatinMm) / stroke))} mm wide.`,
    );
  }

  return {
    widthMm,
    thinnestStrokeMm: thinnest === null ? null : unitsToMm(thinnest),
    typicalStrokeMm: stroke === null ? null : unitsToMm(stroke),
    capHeightMm: cap === null ? null : unitsToMm(cap),
    smallestCounterMm: counter === null ? null : unitsToMm(counter),
    recommendedWidthMm,
    minimumWidthMm: Math.min(minimumWidthMm, recommendedWidthMm),
    issues,
  };
}
