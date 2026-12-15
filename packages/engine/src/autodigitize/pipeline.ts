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
import { traceMaskRings } from './trace.js';
import {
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
}

export interface TracedColor {
  color: ThreadColor;
  /** Regions in design units, largest first. */
  regions: RingRegion[];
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
  const upscale =
    minDimension > 0 && longest > 0 && longest < minDimension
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
  const quantized = quantizeImage(working, {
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
  const minBlobPixels = options.preserveFeatures
    ? Math.max(2, Math.min(12, Math.round(0.06 / unitsPerPixel ** 2)))
    : Math.max(2, Math.round(pixelTotal * MIN_BLOB_SHARE));
  const minRegionArea =
    mmToUnits(1) * mmToUnits(1) * (options.minRegionAreaMm2 ?? DEFAULT_MIN_REGION_MM2);
  /** The same keep-threshold the post-trace box filter applies, in pixels. */
  const keepArea = options.preserveFeatures ? Math.min(minRegionArea, 6) : minRegionArea;
  const minRegionPixels = keepArea / (unitsPerPixel * unitsPerPixel);

  // Smooth before finding the ground: smoothing folds the anti-aliasing
  // ribbons along colour boundaries into the solid colours beside them, and
  // the flood then reads a ribbon-free map. The radius rides the upscale so
  // the vote covers the same stretch of the original image; the cap keeps the
  // square window affordable at the slider's top end.
  const remap =
    (options.mergeThreshold ?? 0) > 0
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
  const smoothing = Math.min(6, (options.morphology ?? 1) * upscale);
  let indices =
    smoothing > 0
      ? smoothIndexMap(source, working.width, working.height, paletteSize, smoothing)
      : Uint8Array.from(source);

  // The background is what the image declares through its alpha, or what the
  // border flood reaches — never a palette entry deleted wholesale. An icon's
  // eye-white shares an entry with the page it sits on, and deleting the
  // entry outright is how interiors used to come back as bare fabric.
  let backgroundIndex = -1;
  let groundEntries: Set<number> = new Set<number>();
  let background = createMask(working.width, working.height);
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
      const [r, g, b] = borderColor(working);
      const toEntry = (index: number): number => (remap ? remap[index] : index);
      backgroundIndex = toEntry(nearestPaletteIndex(quantized.palette, r, g, b));
      const like = new Set([...backgroundLikeIndices(quantized.palette, [r, g, b])].map(toEntry));
      like.add(backgroundIndex);
      groundEntries = like;
      const flooded = floodBackgroundMask(indices, working.width, working.height, like);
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

  // Blend strips between two colours go to those colours before the size
  // filter runs, so what is left of them can still be judged on its own.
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
  const threads = dominantColours(working, indices, background, quantized.palette);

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
    // silhouette stays exact.
    if (foregroundEntries > 1 && !options.preserveFeatures) {
      const dilated = dilateMask(mask, 1);
      for (let i = 0; i < dilated.data.length; i++) {
        if (background.data[i] !== 0) dilated.data[i] = 0;
      }
      mask = dilated;
    }

    const rings = traceMaskRings(mask, {
      scale: unitsPerPixel,
      simplifyTolerance:
        options.simplifyTolerance ?? unitsPerPixel * (options.simplifyPixelRatio ?? 1),
      minArea: keepArea * 0.25,
      smoothIterations: options.contourSmoothing ?? 2,
    });
    const regions = groupRingsIntoRegions(rings).filter((region) => {
      const box = boundingBoxOfMany([region.outer]);
      if (!box) return false;
      return (box.maxX - box.minX) * (box.maxY - box.minY) >= keepArea;
    });

    if (regions.length === 0) {
      droppedColors.push(color);
      continue;
    }
    colors.push({
      color,
      regions,
      coverage: pixelCounts[index] / pixelTotal,
      pixelCount: pixelCounts[index],
    });
  }

  // Broadest colour first: it is both the correct stacking order for nested
  // shapes and the right sewing order, since detail belongs on top.
  colors.sort((a, b) => b.coverage - a.coverage);

  const warnings: string[] = [];
  if (backgroundMode === 'auto' && !removeBackground)
    warnings.push('The background was kept because it could not be identified confidently.');
  if (
    options.preserveFeatures &&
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
  };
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
