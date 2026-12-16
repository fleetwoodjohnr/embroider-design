import { boundingBoxOfMany } from '../geometry/path.js';
import { groupRingsIntoRegions, type RingRegion } from '../geometry/regions.js';
import { mmToUnits } from '../pattern/units.js';
import { thread, threadDistance, type ThreadColor } from '../pattern/thread.js';
import {
  borderColor,
  compositeOn,
  fitWithin,
  hasTransparency,
  upscaleRgba,
  type RgbaImage,
} from './image-data.js';
import { createMask, dilateMask, type Mask } from './mask-ops.js';
import {
  absorbBlendRibbons,
  absorbFringeComponents,
  alphaBackgroundMask,
  backgroundLikeIndices,
  floodBackgroundMask,
  reassignSmallComponents,
  smoothIndexMap,
} from './partition.js';
import {
  DEFAULT_COLORS as DEFAULT_TRACE_COLORS,
  nearestPaletteIndex,
  quantizeImage,
  type QuantizeOptions,
} from './quantize.js';
import { traceFieldContours, traceMaskRings } from './trace.js';
import { coverageField, unmixFlatArtwork, type UnmixResult } from './unmix.js';
import { findTextLines } from './analysis.js';
import { extractChains, thinMask } from '../stitchgen/skeleton.js';
import type { Point } from '../geometry/point.js';
import {
  isFlatArtwork,
  imageBackgroundConfidence,
  trimImageBackground,
  type ImageBackgroundMode,
} from './profiles.js';

/**
 * The whole image-to-stitches path, end to end.
 *
 * Resize, quantize, and then treat the colour map as a partition: smooth it by
 * majority vote, flood the ground in from the border, give every too-small
 * component to its surroundings, and only then trace one mask per colour. The
 * partition rule is the point — a pixel may change colour on its way through,
 * but it is never simply deleted, because a deleted pixel comes back as bare
 * fabric inside the design. What comes out is one editable layer per thread
 * colour — not a finished pattern. That distinction matters: auto-digitizing
 * is a starting point, and the result has to stay adjustable in the same way
 * a hand-drawn shape is.
 */

export interface AutoDigitizeOptions extends QuantizeOptions {
  /** Preserve significant tiny marks and fit colour seams on a shared lattice. */
  preserveFeatures?: boolean;
  /** Finished design width in 0.1 mm units. Height follows the aspect ratio. */
  targetWidth: number;
  /** Longest side of the working raster, in pixels. */
  maxDimension?: number;
  /**
   * Upscale the working raster until its longest side reaches this, so a
   * small raster traces on a lattice fine enough to hold a curve. 0 disables.
   */
  minDimension?: number;
  /**
   * Drop the ground. A transparent image declares its own ground through its
   * alpha channel and that is trusted outright; an opaque image loses what a
   * flood from the border can reach. Almost always right for a logo on white;
   * wrong for a photograph you want stitched edge to edge. Enclosed areas that
   * merely match the ground colour — an eye-white inside an outline — are kept
   * and traced as colours of their own.
   */
  removeBackground?: boolean;
  /**
   * User-facing background policy. When set, this takes precedence over the
   * legacy `removeBackground` boolean; `auto` only removes a confident ground.
   */
  backgroundMode?: ImageBackgroundMode;
  /** Trim confident page margin before applying `targetWidth`. Off for compatibility. */
  trimBackground?: boolean;
  /**
   * Majority-vote smoothing radius on the colour map, in source-image pixels
   * as they arrived — the radius is scaled along with any upscale, so the
   * physical neighbourhood a pixel votes over stays the same. 0 disables.
   */
  morphology?: number;
  /** Regions covering less than this, in square mm, are not worth stitching. */
  minRegionAreaMm2?: number;
  /** Contour simplification, in design units. Defaults to one working pixel. */
  simplifyTolerance?: number;
  /** Simplification expressed as a share of one working pixel. */
  simplifyPixelRatio?: number;
  /** Chaikin corner-cutting passes on every traced contour. Default 2; 0 keeps raw pixel steps. */
  contourSmoothing?: number;
  /**
   * Merge palette entries closer than this (`threadDistance`) *before*
   * tracing, so near-identical colours come out as one layer. 0 or unset keeps
   * every entry. Merging here rather than with `mergeSimilarColors` afterwards
   * means the merged areas are traced as one shape: no seam overlap sewn twice,
   * and no hole left where one of the pair sat inside the other.
   */
  mergeThreshold?: number;
  /**
   * How colours are separated. `unmix` explains every pixel as a mix of at
   * most two flat inks, which keeps anti-aliased hairlines and places edges to
   * a fraction of a pixel; it suits logos, lettering and flat illustration.
   * `partition` quantizes and cleans up the colour map, which suits thread
   * texture and photographs. `auto` picks from the image. Default `partition`.
   */
  segmentation?: 'auto' | 'unmix' | 'partition';
  /**
   * Contour reconstruction. `field` traces sub-pixel marching-squares
   * contours and simplifies between detected corners; `pixel` is the older
   * pixel-edge walk with Chaikin smoothing. Default `pixel`; `unmix` always
   * uses `field`.
   */
  contours?: 'field' | 'pixel';
  /**
   * Areas the ground colour fills but the ground flood cannot reach: a
   * letter's counter, or an eye-white inside an outline. `holes` leaves them
   * unsewn; `thread` sews them in the ground colour; `auto` treats them as
   * holes when the artwork has a single ink or they sit inside lettering.
   */
  enclosedGround?: 'auto' | 'holes' | 'thread';
  /**
   * Smallest feature kept, in mm, on both axes. Anything smaller is folded into
   * its surroundings as noise. Only `unmix` uses it: there every other mark is
   * kept and reported rather than deleted. Default 0.15 mm.
   */
  noiseMm?: number;
}

/** A centreline too thin to trace as an area, with its measured width. */
export interface TracedStroke {
  points: Point[];
  /** Stroke width in design units. */
  width: number;
}

/** A traced region, optionally marked as one of the letters of a text line. */
export interface TracedRegion extends RingRegion {
  role?: 'letter';
}

export interface TracedColor {
  color: ThreadColor;
  /** Regions in design units, largest first. */
  regions: TracedRegion[];
  /** Hairlines below half coverage, kept as centrelines rather than lost. */
  strokes?: TracedStroke[];
  /** Share of the working image this colour covered, 0-1. */
  coverage: number;
  pixelCount: number;
}

export interface AutoDigitizeResult {
  colors: TracedColor[];
  /** Design extent in 0.1 mm units. */
  width: number;
  height: number;
  /**
   * The colour treated as background, if any. Null when nothing was removed —
   * and also when the ground came from the image's own transparency, which has
   * no palette entry to name.
   */
  background: ThreadColor | null;
  /** Colours that smoothed away, merged into their surroundings, or traced too small. */
  droppedColors: ThreadColor[];
  /** Working raster size, for reporting what the trace actually saw. */
  rasterWidth: number;
  rasterHeight: number;
  /** Region of the original source that was actually traced. */
  trimmedSourceBox: { minX: number; minY: number; maxX: number; maxY: number };
  /** 0-1 confidence that the border represents removable page background. */
  backgroundConfidence: number;
  warnings: string[];
  /** Which separation actually ran. */
  segmentation?: 'unmix' | 'partition';
  /** Text lines found among the regions, as indices into `colors[c].regions`. */
  textLines?: { color: number; region: number }[][];
}

const DEFAULT_MAX_DIMENSION = 512;
/**
 * Below this, the raster is upscaled before tracing. A 100-pixel icon traced
 * at its native lattice can only produce one-percent staircase steps; traced
 * at four times the size, the same contour holds a curve.
 */
const DEFAULT_MIN_DIMENSION = 384;
const MAX_UPSCALE = 4;
const DEFAULT_MIN_REGION_MM2 = 1;
/** Speckle threshold as a share of the working raster. */
const MIN_BLOB_SHARE = 0.0002;
/**
 * Below this share of transparent ground, "transparency" is stray
 * semi-opaque pixels from a resize, not a declared background — fall back to
 * the border flood rather than removing nothing.
 */
const MIN_ALPHA_GROUND_SHARE = 0.02;
/** Anti-alias ribbons run one to two pixels wide; see `absorbFringeComponents`. */
const FRINGE_MAX_THICKNESS = 1.5;

/** Share of the mask over the whole raster. */
function maskShare(mask: Mask): number {
  let count = 0;
  for (let i = 0; i < mask.data.length; i++) count += mask.data[i];
  return mask.data.length > 0 ? count / mask.data.length : 0;
}

/**
 * Palette entries the mask consumed outright. An entry whose every pixel fell
 * inside the ground is the ground — reporting it as a colour that "melted
 * away" would tell the caller a lie about their artwork.
 */
function entriesConsumedBy(mask: Mask, indices: Uint8Array, paletteSize: number): Set<number> {
  const inside = new Array<boolean>(paletteSize).fill(false);
  const outside = new Array<boolean>(paletteSize).fill(false);
  for (let i = 0; i < indices.length; i++) {
    if (mask.data[i] !== 0) inside[indices[i]] = true;
    else outside[indices[i]] = true;
  }
  const consumed = new Set<number>();
  for (let entry = 0; entry < paletteSize; entry++) {
    if (inside[entry] && !outside[entry]) consumed.add(entry);
  }
  return consumed;
}

/** A colour holding this share of its entry's pixels is that entry's real colour. */
const DOMINANT_SHARE = 0.3;

/**
 * Each palette entry's thread, taken from the colour most of its pixels
 * actually have rather than from the entry's average.
 *
 * The quantizer's colour is a mean, and the anti-aliased rim around a small
 * patch drags it: a flower's yellow centre came out a muddy khaki. Flat
 * artwork has one exact colour per area, and that is the thread to match. An
 * entry with no dominant colour — a gradient — keeps its mean.
 */
function dominantColours(
  image: RgbaImage,
  indices: Uint8Array,
  background: Mask,
  palette: readonly ThreadColor[],
): ThreadColor[] {
  const bins = new Map<number, number[]>();
  const totals = new Array<number>(palette.length).fill(0);
  for (let i = 0; i < indices.length; i++) {
    if (background.data[i] !== 0) continue;
    const at = i * 4;
    const r = image.data[at];
    const g = image.data[at + 1];
    const b = image.data[at + 2];
    const key = indices[i] * 4096 + (((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
    const bin = bins.get(key);
    if (bin) {
      bin[0]++;
      bin[1] += r;
      bin[2] += g;
      bin[3] += b;
    } else {
      bins.set(key, [1, r, g, b]);
    }
    totals[indices[i]]++;
  }
  const best = new Array<number[] | null>(palette.length).fill(null);
  for (const [key, bin] of bins) {
    const index = Math.floor(key / 4096);
    const current = best[index];
    if (!current || bin[0] > current[0]) best[index] = bin;
  }
  return palette.map((color, index) => {
    const bin = best[index];
    if (!bin || bin[0] < totals[index] * DOMINANT_SHARE) return color;
    return thread(
      Math.round(bin[1] / bin[0]),
      Math.round(bin[2] / bin[0]),
      Math.round(bin[3] / bin[0]),
    );
  });
}

/**
 * Maps every palette entry to the entry that stands for it after merging:
 * entries are visited most-used first, and each joins the first earlier
 * representative within `threshold`, as `mergeSimilarColors` would.
 */
function mergePalette(
  palette: readonly ThreadColor[],
  indices: Uint8Array,
  threshold: number,
  width?: number,
): Uint8Array {
  // Protect adjacent solid patches from colour-only merging. A true antialias
  // ribbon has no interior at the scale of a 3 by 3 neighbourhood.
  const touching = new Set<number>();
  const interiors = new Uint32Array(palette.length);
  if (width) {
    for (let i = width + 1; i < indices.length - width - 1; i++) {
      if (i % width === 0 || i % width === width - 1) continue;
      const c = indices[i];
      let solid = true;
      for (const n of [i - 1, i + 1, i - width, i + width]) {
        if (indices[n] === c) continue;
        solid = false;
        touching.add(c * 256 + indices[n]);
      }
      if (solid) interiors[c]++;
    }
  }
  const counts = new Array<number>(palette.length).fill(0);
  for (let i = 0; i < indices.length; i++) counts[indices[i]]++;
  const order = palette.map((_, index) => index).sort((a, b) => counts[b] - counts[a]);
  const remap = new Uint8Array(palette.length);
  const representatives: number[] = [];
  for (const entry of order) {
    const into = representatives.find(
      (rep) =>
        threadDistance(palette[rep], palette[entry]) < threshold &&
        !(interiors[rep] > 8 && interiors[entry] > 8 && touching.has(rep * 256 + entry)),
    );
    if (into === undefined) {
      representatives.push(entry);
      remap[entry] = entry;
    } else {
      remap[entry] = into;
    }
  }
  return remap;
}

function maskForIndex(indices: Uint8Array, target: number, background: Mask): Mask {
  const mask = createMask(background.width, background.height);
  for (let i = 0; i < indices.length; i++) {
    mask.data[i] = indices[i] === target && background.data[i] === 0 ? 1 : 0;
  }
  return mask;
}

export function autoDigitizeImage(
  image: RgbaImage,
  options: AutoDigitizeOptions,
): AutoDigitizeResult {
  const backgroundConfidence = imageBackgroundConfidence(image);
  const backgroundMode = options.backgroundMode;
  const removeBackground =
    backgroundMode === 'remove'
      ? true
      : backgroundMode === 'keep'
        ? false
        : backgroundMode === 'auto'
          ? backgroundConfidence >= 0.75
          : (options.removeBackground ?? true);
  const trimmed =
    options.trimBackground && removeBackground
      ? trimImageBackground(image)
      : {
          image,
          sourceBox: { minX: 0, minY: 0, maxX: image.width, maxY: image.height },
        };
  const maxDimension = options.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const shrunk = fitWithin(trimmed.image, maxDimension);
  const minDimension = options.minDimension ?? DEFAULT_MIN_DIMENSION;
  const longest = Math.max(shrunk.width, shrunk.height);
  const segmentation =
    options.segmentation === 'unmix' || options.segmentation === 'partition'
      ? options.segmentation
      : options.segmentation === 'auto' && isFlatArtwork(shrunk)
        ? 'unmix'
        : 'partition';
  const unmixing = segmentation === 'unmix';
  // Upscaling lets a pixel-edge trace hold a curve. Sub-pixel contours do not
  // need it, and its interpolated rims read as flat colours of their own.
  const upscale =
    !unmixing && minDimension > 0 && longest > 0 && longest < minDimension
      ? Math.min(MAX_UPSCALE, Math.ceil(minDimension / longest))
      : 1;
  const fitted = upscale > 1 ? upscaleRgba(shrunk, upscale) : shrunk;
  const transparent = hasTransparency(fitted);
  // Flatten for quantization, but keep the alpha-intact raster: transparency
  // is the image's own statement of where its background is.
  const working = transparent ? compositeOn(fitted) : fitted;

  // `colors` counts threads. The ground being removed is a colour too — the
  // flattened transparency or the page — and quantizing to `colors` let it
  // take one of the threads' slots, so the smallest real colour was folded
  // into it and sewn as the background's white. Give the ground its own slot.
  const groundSlot = removeBackground ? 1 : 0;
  const fieldContours = unmixing || options.contours === 'field';
  const alphaIgnore = transparent ? new Uint8Array(fitted.width * fitted.height) : undefined;
  if (alphaIgnore) for (let i = 0; i < alphaIgnore.length; i++) alphaIgnore[i] = fitted.data[i * 4 + 3] < 128 ? 1 : 0;
  let unmixed: UnmixResult | null = null;
  const quantized = unmixing
    ? (() => {
        unmixed = unmixFlatArtwork(working, {
          maxColors: (options.colors ?? DEFAULT_TRACE_COLORS) + groundSlot,
          mergeDistance: Math.max(40, options.mergeThreshold ?? 0),
          ignore: alphaIgnore,
        });
        return { palette: unmixed.palette, indices: unmixed.indices };
      })()
    : quantizeImage(working, {
        ...options,
        colors: (options.colors ?? DEFAULT_TRACE_COLORS) + groundSlot,
      });
  const paletteSize = quantized.palette.length;
  const unitsPerPixel = options.targetWidth / working.width;
  const designHeight = working.height * unitsPerPixel;

  // Both thresholds are scale-invariant under the upscale: `pixelTotal` grows
  // by its square while `unitsPerPixel` shrinks linearly, so the physical
  // sizes they describe stay put.
  const pixelTotal = working.width * working.height;
  const noisePixels = mmToUnits(options.noiseMm ?? 0.15) / unitsPerPixel;
  const minBlobPixels = unmixing
    ? 2
    : options.preserveFeatures
      ? Math.max(2, Math.min(12, Math.round(0.06 / unitsPerPixel ** 2)))
      : Math.max(2, Math.round(pixelTotal * MIN_BLOB_SHARE));
  const minRegionArea =
    mmToUnits(1) * mmToUnits(1) * (options.minRegionAreaMm2 ?? DEFAULT_MIN_REGION_MM2);
  /** The same keep-threshold the post-trace box filter applies, in pixels. */
  const keepArea = unmixing
    ? (noisePixels * unitsPerPixel) ** 2
    : options.preserveFeatures
      ? Math.min(minRegionArea, 6)
      : minRegionArea;
  const minRegionPixels = keepArea / (unitsPerPixel * unitsPerPixel);

  // Smooth before finding the ground: smoothing folds the anti-aliasing
  // ribbons along colour boundaries into the solid colours beside them, and
  // the flood then reads a ribbon-free map. The radius rides the upscale so
  // the vote covers the same stretch of the original image; the cap keeps the
  // square window affordable at the slider's top end. Unmixed inks were
  // merged as they were found, and a vote would erode their hairlines.
  const remap =
    !unmixing && (options.mergeThreshold ?? 0) > 0
      ? mergePalette(
          quantized.palette,
          quantized.indices,
          options.mergeThreshold ?? 0,
          options.preserveFeatures ? working.width : undefined,
        )
      : null;
  const mergedAway = new Set<number>();
  let source = quantized.indices;
  if (remap) {
    source = quantized.indices.map((index) => remap[index]);
    remap.forEach((to, from) => {
      if (to !== from) mergedAway.add(from);
    });
  }
  const smoothing = unmixing
    ? Math.max(0, (options.morphology ?? 0) - 1) * upscale
    : Math.min(6, (options.morphology ?? 1) * upscale);
  let indices =
    smoothing > 0
      ? smoothIndexMap(source, working.width, working.height, paletteSize, Math.min(6, smoothing))
      : Uint8Array.from(source);

  // The background is what the image declares through its alpha, or what the
  // border flood reaches — never a palette entry deleted wholesale. An icon's
  // eye-white shares an entry with the page it sits on, and deleting the
  // entry outright is how interiors used to come back as bare fabric.
  let backgroundIndex = -1;
  let groundEntries: Set<number> = new Set<number>();
  let background = createMask(working.width, working.height);
  let floodGround = false;
  if (removeBackground) {
    const alphaGround = transparent
      ? alphaBackgroundMask(fitted, 128, 250, Math.ceil(FRINGE_MAX_THICKNESS * upscale))
      : null;
    if (alphaGround && maskShare(alphaGround) >= MIN_ALPHA_GROUND_SHARE) {
      // Trust the alpha channel and skip the border-colour heuristic
      // entirely: a white subject on a transparent page must survive.
      background = alphaGround;
      groundEntries = entriesConsumedBy(background, indices, paletteSize);
    } else {
      floodGround = true;
      const [r, g, b] = borderColor(working);
      const toEntry = (index: number): number => (remap ? remap[index] : index);
      backgroundIndex = toEntry(nearestPaletteIndex(quantized.palette, r, g, b));
      const like = new Set([...backgroundLikeIndices(quantized.palette, [r, g, b])].map(toEntry));
      like.add(backgroundIndex);
      groundEntries = like;
      const flooded = floodBackgroundMask(indices, working.width, working.height, like);
      if (unmixing) {
        // Rim pixels already went to whichever side covers most of them.
        background = flooded;
      } else {
        const fringe = absorbFringeComponents(
          indices,
          working.width,
          working.height,
          quantized.palette,
          [r, g, b],
          flooded,
          // Fringe rides the upscale too: a one-pixel rim is `upscale` wide now.
          { maxThickness: FRINGE_MAX_THICKNESS * upscale },
        );
        background = fringe.background;
        for (const entry of fringe.absorbed) groundEntries.add(entry);
      }
    }
  }

  // Blend strips between two colours go to those colours before the size
  // filter runs, so what is left of them can still be judged on its own.
  if (!unmixing) {
    indices = absorbBlendRibbons(
      indices,
      working.width,
      working.height,
      quantized.palette,
      background,
      {
        maxThickness: FRINGE_MAX_THICKNESS * upscale,
      },
    ).indices;
  }

  // Ground-coloured areas the flood could not reach. In a one-ink logo they
  // are counters — the inside of an O, a Q, an A — and sewing them in the
  // page's colour puts white thread inside every letter.
  if (floodGround) {
    const inks = new Array<number>(paletteSize).fill(0);
    let foreground = 0;
    for (let i = 0; i < indices.length; i++) {
      if (background.data[i] !== 0 || groundEntries.has(indices[i])) continue;
      inks[indices[i]]++;
      foreground++;
    }
    const realInks = inks.filter((count) => count > foreground * 0.005).length;
    const policy = options.enclosedGround ?? (unmixing ? 'auto' : 'thread');
    if (policy === 'holes' || (policy === 'auto' && realInks <= 1)) {
      for (let i = 0; i < indices.length; i++) {
        if (groundEntries.has(indices[i])) background.data[i] = 1;
      }
    }
  }

  const reassigned = reassignSmallComponents(
    indices,
    working.width,
    working.height,
    paletteSize,
    { minPixels: minBlobPixels, minBoxPixels: minRegionPixels },
    background,
  );
  indices = reassigned.indices;
  background = reassigned.background;

  // Coverage is measured on the finished partition, before the seam-closing
  // dilation below, so the numbers describe the artwork rather than the trick.
  const pixelCounts = new Array<number>(paletteSize).fill(0);
  for (let i = 0; i < indices.length; i++) {
    if (background.data[i] === 0) pixelCounts[indices[i]]++;
  }
  const foregroundEntries = pixelCounts.filter((count) => count > 0).length;

  const colors: TracedColor[] = [];
  const droppedColors: ThreadColor[] = [];
  const threads = unmixing
    ? quantized.palette
    : dominantColours(working, indices, background, quantized.palette);
  const field = fieldContours ? new Float32Array(indices.length) : null;
  const unmixedIndices = unmixing ? Uint8Array.from(quantized.indices) : null;
  const strokeTotals: number[] = [];

  for (let index = 0; index < paletteSize; index++) {
    const color = threads[index];
    if (pixelCounts[index] === 0) {
      // An entry the flood consumed is the ground doing its job, and one merged
      // into a near-identical colour lives on in that colour. An entry that
      // melted away in smoothing or reassignment was a colour too small to
      // keep, and the caller deserves to hear about it.
      if (!groundEntries.has(index) && !mergedAway.has(index)) droppedColors.push(color);
      continue;
    }

    let mask = maskForIndex(indices, index, background);
    // Adjacent colours are traced and simplified independently, which leaves
    // sub-pixel slivers of bare ground along shared boundaries. One pixel of
    // overlap closes them: an overlap is invisible under opaque fills, a gap
    // shows fabric. The dilation never enters the background, so the outer
    // silhouette stays exact. Unmixed colours share their crossings exactly
    // and need none.
    if (foregroundEntries > 1 && !options.preserveFeatures && !unmixing) {
      const dilated = dilateMask(mask, 1);
      for (let i = 0; i < dilated.data.length; i++) {
        if (background.data[i] !== 0) dilated.data[i] = 0;
      }
      mask = dilated;
    }

    let rings: Point[][];
    let strokes: TracedStroke[] = [];
    if (field && unmixed && unmixedIndices) {
      coverageField(unmixed, unmixedIndices, indices, background.data, index, field);
      rings = traceFieldContours(field, working.width, working.height, {
        scale: unitsPerPixel,
        simplifyTolerance:
          options.simplifyTolerance ??
          Math.max(unitsPerPixel * 0.15, Math.min(unitsPerPixel * 0.6, mmToUnits(0.04))),
        minArea: keepArea * 0.25,
        box: maskBox(mask),
      });
      strokes = groundEntries.has(index)
        ? []
        : traceHairlines(field, mask, working.width, working.height, unitsPerPixel);
    } else if (field) {
      for (let i = 0; i < field.length; i++) field[i] = mask.data[i];
      rings = traceFieldContours(field, working.width, working.height, {
        scale: unitsPerPixel,
        simplifyTolerance:
          options.simplifyTolerance ?? unitsPerPixel * (options.simplifyPixelRatio ?? 1),
        minArea: keepArea * 0.25,
        fairPasses: (options.contourSmoothing ?? 2) * 2,
        // A partition's edge steps a whole source pixel at a time, and the
        // upscale makes each step several pixels: measured any closer, every
        // step is a corner and fairing is pinned to the staircase.
        cornerReach: 4 * upscale,
        cornerAngle: 60,
        box: maskBox(mask),
      });
    } else {
      rings = traceMaskRings(mask, {
        scale: unitsPerPixel,
        simplifyTolerance:
          options.simplifyTolerance ?? unitsPerPixel * (options.simplifyPixelRatio ?? 1),
        minArea: keepArea * 0.25,
        smoothIterations: options.contourSmoothing ?? 2,
      });
    }
    const regions = groupRingsIntoRegions(rings).filter((region) => {
      const box = boundingBoxOfMany([region.outer]);
      if (!box) return false;
      return (box.maxX - box.minX) * (box.maxY - box.minY) >= keepArea;
    });

    if (regions.length === 0 && strokes.length === 0) {
      droppedColors.push(color);
      continue;
    }
    strokeTotals.push(strokes.length);
    colors.push({
      color,
      regions,
      ...(strokes.length ? { strokes } : {}),
      coverage: pixelCounts[index] / pixelTotal,
      pixelCount: pixelCounts[index],
    });
  }

  // Broadest colour first: it is both the correct stacking order for nested
  // shapes and the right sewing order, since detail belongs on top.
  colors.sort((a, b) => b.coverage - a.coverage);

  const textLines = markTextLines(colors);

  const warnings: string[] = [];
  if (backgroundMode === 'auto' && !removeBackground)
    warnings.push('The background was kept because it could not be identified confidently.');
  if (
    options.preserveFeatures &&
    !unmixing &&
    colors.some((c) =>
      c.regions.some((r) => {
        const b = boundingBoxOfMany([r.outer]);
        return b && (b.maxX - b.minX) * (b.maxY - b.minY) < minRegionArea;
      }),
    )
  )
    warnings.push(
      'Small details may close up. Check lettering and dots at final size or enlarge the design.',
    );
  const hairlines = colors.reduce((sum, c) => sum + (c.strokes?.length ?? 0), 0);
  if (hairlines > 0)
    warnings.push(
      `${hairlines} hairline${hairlines === 1 ? ' is' : 's are'} thinner than half a pixel of the picture and will be sewn as running stitch.`,
    );
  return {
    colors,
    width: options.targetWidth,
    height: designHeight,
    background: backgroundIndex >= 0 ? quantized.palette[backgroundIndex] : null,
    droppedColors,
    rasterWidth: working.width,
    rasterHeight: working.height,
    trimmedSourceBox: trimmed.sourceBox,
    backgroundConfidence,
    warnings,
    segmentation,
    textLines,
  };
}

/** Bounding box of a mask's set pixels, or an empty box. */
function maskBox(mask: Mask): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = mask.width;
  let minY = mask.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < mask.height; y++) {
    const row = y * mask.width;
    for (let x = 0; x < mask.width; x++) {
      if (mask.data[row + x] === 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return { minX, minY, maxX, maxY };
}

/** Coverage at which a pixel counts toward a hairline at all. */
const HAIRLINE_MIN_COVERAGE = 0.2;
/** Fewest pixels along a hairline; shorter runs are edge noise. */
const HAIRLINE_MIN_PIXELS = 4;

/**
 * Strokes thinner than half a pixel of the picture.
 *
 * A serif's hairline drawn narrower than a pixel never reaches half coverage
 * anywhere, so an iso-contour at 0.5 cannot see it — the stroke would simply
 * be missing from the letter. Here the faint ridge is found directly: pixels
 * with real but minority coverage that are not the soft rim of the traced
 * shape itself (rim pixels touch it). Each ridge is thinned to a centreline,
 * and its width is the ink it holds divided by its length.
 */
function traceHairlines(
  field: Float32Array,
  traced: Mask,
  width: number,
  height: number,
  scale: number,
): TracedStroke[] {
  // Padded by two pixels, as `thinMask` and `extractChains` expect.
  const pw = width + 4;
  const ph = height + 4;
  const ridge = new Uint8Array(pw * ph);
  let any = false;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (traced.data[i] !== 0 || field[i] < HAIRLINE_MIN_COVERAGE) continue;
      let rim = false;
      for (let dy = -1; dy <= 1 && !rim; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < width && ny < height && traced.data[ny * width + nx]) {
            rim = true;
            break;
          }
        }
      }
      if (rim) continue;
      ridge[(y + 2) * pw + x + 2] = 1;
      any = true;
    }
  }
  if (!any) return [];

  const thinned = thinMask({ width: pw, height: ph, cell: 1, originX: 0, originY: 0, data: ridge });
  const strokes: TracedStroke[] = [];
  for (const chain of extractChains(thinned, pw, ph)) {
    if (chain.indices.length < HAIRLINE_MIN_PIXELS) continue;
    const points = chain.indices.map((index) => {
      const y = Math.floor(index / pw) - 2;
      const x = index - (y + 2) * pw - 2;
      return { x: (x + 0.5) * scale, y: (y + 0.5) * scale };
    });
    // Ink across the ridge, summed along it: a 0.3-pixel stroke holds 0.3
    // pixels of coverage per pixel of length.
    let ink = 0;
    for (const index of chain.indices) {
      const y = Math.floor(index / pw) - 2;
      const x = index - (y + 2) * pw - 2;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          if (ridge[(ny + 2) * pw + nx + 2]) ink += field[ny * width + nx] / 3;
        }
      }
    }
    strokes.push({ points, width: Math.min(1, ink / chain.indices.length) * scale });
  }
  return strokes;
}

/**
 * Marks the regions that are letters of a line of text, and returns the lines.
 * Regions of every colour take part, so a two-colour word is still one line.
 */
function markTextLines(colors: TracedColor[]): { color: number; region: number }[][] {
  const refs: { color: number; region: number }[] = [];
  const boxes: { l: number; r: number; t: number; b: number }[] = [];
  colors.forEach((c, color) =>
    c.regions.forEach((region, index) => {
      const box = boundingBoxOfMany([region.outer]);
      if (!box) return;
      refs.push({ color, region: index });
      boxes.push({ l: box.minX, r: box.maxX, t: box.minY, b: box.maxY });
    }),
  );
  if (boxes.length > 2000) return [];
  const lines = findTextLines(boxes).map((line) => line.map((i) => refs[i]));
  for (const line of lines) {
    for (const { color, region } of line) colors[color].regions[region].role = 'letter';
  }
  return lines;
}

/**
 * Merges colours that are visually near-identical.
 *
 * A quantizer asked for eight colours will give eight, even when two of them
 * differ by less than any thread you can buy. Collapsing those saves a whole
 * thread change for no visible loss.
 */
export function mergeSimilarColors(result: AutoDigitizeResult, threshold = 40): AutoDigitizeResult {
  const merged: TracedColor[] = [];
  for (const candidate of result.colors) {
    const existing = merged.find(
      (entry) => threadDistance(entry.color, candidate.color) < threshold,
    );
    if (!existing) {
      merged.push({ ...candidate, regions: [...candidate.regions] });
      continue;
    }
    existing.regions.push(...candidate.regions);
    existing.pixelCount += candidate.pixelCount;
    existing.coverage += candidate.coverage;
  }
  merged.sort((a, b) => b.coverage - a.coverage);
  return { ...result, colors: merged };
}
