import type { BoundingBox } from '../geometry/path.js';
import {
  borderColor,
  createRgbaImage,
  fitWithin,
  hasTransparency,
  type Rgb,
  type RgbaImage,
} from './image-data.js';
import { quantizeImage } from './quantize.js';
import { analyzeSurface } from './analysis.js';

/** The two user-facing trade-offs offered by the image importer. */
export type ImageTraceProfile = 'stitch-ready' | 'maximum-detail';

/** A normal design and a reusable library icon need different colour budgets. */
export type ImageTraceContext = 'design' | 'library-icon';

export type ImageBackgroundMode = 'auto' | 'remove' | 'keep';

export interface ResolvedTraceProfile {
  profile: ImageTraceProfile;
  colors: number;
  maxColors: number;
  maxDimension: number;
  minDimension: number;
  morphology: number;
  contourSmoothing: number;
  /** Multiplier of one working-raster pixel. */
  simplifyPixelRatio: number;
  minRegionAreaMm2: number;
  /** Minimum detail in the library's 0-100 authoring box. */
  minFeatureUnits: number;
  mergeSimilar: boolean;
}

export interface TraceRecommendation {
  profile: ImageTraceProfile;
  context: ImageTraceContext;
  colors: number;
  backgroundMode: ImageBackgroundMode;
  backgroundConfidence: number;
  trimBackground: boolean;
  sourceBox: BoundingBox;
  settings: ResolvedTraceProfile;
  warnings: string[];
}

export interface TrimmedImage {
  image: RgbaImage;
  sourceBox: BoundingBox;
}

const PROFILE_SETTINGS: Record<
  ImageTraceProfile,
  Omit<ResolvedTraceProfile, 'profile' | 'colors' | 'maxColors'>
> = {
  'stitch-ready': {
    maxDimension: 768,
    minDimension: 512,
    morphology: 1,
    contourSmoothing: 2,
    simplifyPixelRatio: 0.75,
    minRegionAreaMm2: 0.5,
    minFeatureUnits: 3,
    mergeSimilar: true,
  },
  'maximum-detail': {
    maxDimension: 1024,
    minDimension: 768,
    morphology: 0,
    contourSmoothing: 1,
    simplifyPixelRatio: 0.35,
    minRegionAreaMm2: 0.2,
    minFeatureUnits: 1.5,
    mergeSimilar: false,
  },
};

export function resolveTraceProfile(
  profile: ImageTraceProfile,
  context: ImageTraceContext,
): ResolvedTraceProfile {
  const maxColors =
    profile === 'maximum-detail' ? (context === 'design' ? 12 : 8) : context === 'design' ? 6 : 8;
  return { profile, colors: maxColors, maxColors, ...PROFILE_SETTINGS[profile] };
}

function rgbDistance(r: number, g: number, b: number, target: Rgb): number {
  const mean = (r + target[0]) / 2;
  const dr = r - target[0];
  const dg = g - target[1];
  const db = b - target[2];
  return Math.sqrt((2 + mean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - mean) / 256) * db * db);
}

/**
 * How confidently the image declares a removable page around its subject.
 *
 * Alpha is authoritative. Opaque images are judged from the consistency of the
 * whole border and whether that border differs from a meaningful interior.
 */
export function imageBackgroundConfidence(image: RgbaImage): number {
  const total = Math.max(1, image.width * image.height);
  if (hasTransparency(image)) {
    let transparent = 0;
    for (let i = 3; i < image.data.length; i += 4) if (image.data[i] < 250) transparent++;
    if (transparent / total >= 0.02) return 1;
  }

  const ground = borderColor(image);
  let border = 0;
  let matchingBorder = 0;
  const record = (x: number, y: number): void => {
    const at = (y * image.width + x) * 4;
    border++;
    if (rgbDistance(image.data[at], image.data[at + 1], image.data[at + 2], ground) <= 42) {
      matchingBorder++;
    }
  };
  for (let x = 0; x < image.width; x++) {
    record(x, 0);
    if (image.height > 1) record(x, image.height - 1);
  }
  for (let y = 1; y + 1 < image.height; y++) {
    record(0, y);
    if (image.width > 1) record(image.width - 1, y);
  }

  let foreground = 0;
  const sample = fitWithin(image, 128);
  for (let i = 0; i < sample.data.length; i += 4) {
    if (rgbDistance(sample.data[i], sample.data[i + 1], sample.data[i + 2], ground) > 54)
      foreground++;
  }
  const foregroundShare = foreground / Math.max(1, sample.width * sample.height);
  const consistency = matchingBorder / Math.max(1, border);
  // A uniform page is also a confident background result: removing it yields
  // the correct empty trace. Treating "no subject evidence" as uncertainty
  // would turn a blank white image into a solid embroidery rectangle.
  if (foregroundShare < 0.005) return consistency;
  const subjectEvidence = Math.min(1, foregroundShare / 0.08);
  return Math.max(0, Math.min(1, consistency * (0.65 + subjectEvidence * 0.35)));
}

/**
 * Removes empty page margin while preserving a small anti-aliased boundary.
 * Call only after deciding the background is safe to remove.
 */
export function trimImageBackground(image: RgbaImage, padding = 2): TrimmedImage {
  const transparent = hasTransparency(image);
  const ground = borderColor(image);
  let minX = image.width;
  let minY = image.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const at = (y * image.width + x) * 4;
      const foreground = transparent
        ? image.data[at + 3] >= 24
        : rgbDistance(image.data[at], image.data[at + 1], image.data[at + 2], ground) > 42;
      if (!foreground) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }

  if (maxX < minX || maxY < minY) {
    return {
      image,
      sourceBox: { minX: 0, minY: 0, maxX: image.width, maxY: image.height },
    };
  }
  const sourceBox = {
    minX: Math.max(0, minX - padding),
    minY: Math.max(0, minY - padding),
    maxX: Math.min(image.width, maxX + padding + 1),
    maxY: Math.min(image.height, maxY + padding + 1),
  };
  if (
    sourceBox.minX === 0 &&
    sourceBox.minY === 0 &&
    sourceBox.maxX === image.width &&
    sourceBox.maxY === image.height
  ) {
    return { image, sourceBox };
  }

  const width = sourceBox.maxX - sourceBox.minX;
  const height = sourceBox.maxY - sourceBox.minY;
  const cropped = createRgbaImage(width, height);
  for (let y = 0; y < height; y++) {
    const from = ((sourceBox.minY + y) * image.width + sourceBox.minX) * 4;
    cropped.data.set(image.data.subarray(from, from + width * 4), y * width * 4);
  }
  return { image: cropped, sourceBox };
}

function paletteError(image: RgbaImage, colors: number): number {
  const quantized = quantizeImage(image, { colors });
  let error = 0;
  for (let i = 0; i < quantized.indices.length; i++) {
    const source = i * 4;
    const target = quantized.palette[quantized.indices[i]];
    error += rgbDistance(image.data[source], image.data[source + 1], image.data[source + 2], [
      target.r,
      target.g,
      target.b,
    ]);
  }
  return error / Math.max(1, quantized.indices.length);
}

/**
 * Two flat colours this far apart (in the weighted distance above) are
 * different threads — a pot and its darker rim measure about 75 — while the
 * blends anti-aliasing leaves along an edge sit around 35–55 from the colours
 * they blend.
 */
const DISTINCT_DISTANCE = 60;
/** A flat colour covering this share of the artwork is worth a thread. */
const DISTINCT_SHARE = 0.003;
/**
 * Drawn rather than photographed: flat fills with anti-aliased edges, the
 * artwork the unmixing path is built for.
 */
export function isFlatArtwork(image: RgbaImage): boolean {
  const surface = analyzeSurface(image);
  return surface === 'flat' || (surface === 'continuous' && distinctFlatColours(image) > 0);
}

/** Clip-art: nearly every pixel sits in one of a few heavily used colours. */
const FLAT_ARTWORK_SHARE = 0.8;

/**
 * How many clearly different flat colours a piece of clip-art uses, or 0 for
 * anything that is not flat (a photo, a painting).
 *
 * The averaged error the elbow below works on cannot see a small colour: a
 * flower's yellow centre barely moves it, so the yellow got no thread and was
 * sewn in the nearest one — on a transparent picture, the background's white.
 * Counting the colours outright, on the full-size picture where a small patch
 * is still solid, catches it. Only opaque pixels count; the ground is the
 * caller's to allow for.
 */
export function distinctFlatColours(image: RgbaImage): number {
  const bins = new Map<number, { count: number; r: number; g: number; b: number }>();
  let opaque = 0;
  for (let i = 0; i < image.width * image.height; i++) {
    const at = i * 4;
    if (image.data[at + 3] < 250) continue;
    const r = image.data[at];
    const g = image.data[at + 1];
    const b = image.data[at + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bin = bins.get(key);
    if (bin) {
      bin.count++;
      bin.r += r;
      bin.g += g;
      bin.b += b;
    } else {
      bins.set(key, { count: 1, r, g, b });
    }
    opaque++;
  }
  if (opaque === 0) return 0;

  const heavy = [...bins.values()]
    .filter((bin) => bin.count / opaque >= DISTINCT_SHARE)
    .sort((a, b) => b.count - a.count);
  const covered = heavy.reduce((sum, bin) => sum + bin.count, 0) / opaque;
  if (covered < FLAT_ARTWORK_SHARE) return 0;

  const colours: Rgb[] = [];
  for (const bin of heavy) {
    const colour: Rgb = [bin.r / bin.count, bin.g / bin.count, bin.b / bin.count];
    if (colours.every((other) => rgbDistance(colour[0], colour[1], colour[2], other) >= DISTINCT_DISTANCE)) {
      colours.push(colour);
    }
  }
  return colours.length;
}

/** Selects a useful palette without spending thread changes on imperceptible gains. */
export function recommendTraceColors(
  image: RgbaImage,
  profile: ImageTraceProfile,
  context: ImageTraceContext,
  /**
   * 1 when the background will be removed. The palette measured here
   * includes the ground, but the answer counts threads, and the tracer gives
   * the ground a slot of its own on top of them.
   */
  groundSlot = 0,
): number {
  const { maxColors } = resolveTraceProfile(profile, context);
  const sample = fitWithin(image, 128);
  const threshold = profile === 'stitch-ready' ? 0.1 : 0.04;
  let previous = paletteError(sample, 2);
  let chosen = 2;
  for (let colors = 3; colors <= maxColors + groundSlot; colors++) {
    const error = paletteError(sample, colors);
    const improvement = previous <= 1e-6 ? 0 : (previous - error) / previous;
    if (improvement < threshold) break;
    chosen = colors;
    previous = error;
  }
  // An opaque picture's page is one of its flat colours; a transparent one's
  // ground was never counted.
  const flat = distinctFlatColours(image) - (hasTransparency(image) ? 0 : groundSlot);
  return Math.max(2, Math.min(maxColors, Math.max(chosen - groundSlot, flat)));
}

export function analyzeImageForTrace(
  image: RgbaImage,
  profile: ImageTraceProfile = 'stitch-ready',
  context: ImageTraceContext = 'design',
  /** A thread count already known, which skips the (slow) recommendation. */
  colors?: number,
): TraceRecommendation {
  const settings = resolveTraceProfile(profile, context);
  const backgroundConfidence = imageBackgroundConfidence(image);
  const remove = backgroundConfidence >= 0.75;
  const warnings: string[] = [];
  if (!remove) {
    warnings.push('The background was kept because it could not be identified confidently.');
  }
  if (Math.max(image.width, image.height) < 96) {
    warnings.push(
      'This image is very small; Maximum Detail cannot restore detail that is not present.',
    );
  }
  return {
    profile,
    context,
    colors: colors ?? recommendTraceColors(image, profile, context, remove ? 1 : 0),
    backgroundMode: 'auto',
    backgroundConfidence,
    trimBackground: remove,
    sourceBox: { minX: 0, minY: 0, maxX: image.width, maxY: image.height },
    settings,
    warnings,
  };
}
