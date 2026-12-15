import { thread, type ThreadColor } from '../pattern/thread.js';
import type { RgbaImage } from './image-data.js';

/**
 * Flat artwork as a few inks and the blends between them.
 *
 * A logo is drawn in a handful of exact colours. Everything else in the file —
 * the soft rim along every edge, the whole of a hairline serif — is those
 * colours mixed by anti-aliasing, pixel by pixel, in proportion to how much of
 * the pixel each one covers. A general quantizer cannot know that: it spends
 * palette entries on the mixes, and once a hairline is "a pale green of its
 * own" the cleanup that removes halo rings removes the hairline with it.
 *
 * So the palette here is taken only from *flat* pixels — ones that match their
 * neighbours — which are the inks. Every pixel is then explained as a mix of
 * at most two inks, `share` of the first. The share is the coverage the tracer
 * needs: the edge between two colours sits where each covers half the pixel,
 * found to a fraction of a pixel, and a stroke one pixel wide is still a stroke
 * of the ink it was drawn in.
 */

export interface UnmixOptions {
  /** Most inks to return. Closest pairs merge first. */
  maxColors: number;
  /**
   * Inks closer than this (weighted RGB distance) are one ink. The distance
   * actually used grows with the artwork's contrast: a scanned or compressed
   * logo's single ink drifts across shades a tenth of the way to the paper,
   * and each shade is not a thread.
   */
  mergeDistance?: number;
  /** A pixel whose neighbours differ by less than this (sum of RGB) is flat. */
  flatThreshold?: number;
  /** Fewest flat pixels that make an ink. Tiny solid dots are real colours. */
  minPixels?: number;
  /** Pixels to leave out of palette building, such as a transparent ground. */
  ignore?: Uint8Array;
}

export interface UnmixResult {
  palette: ThreadColor[];
  /** Flat-pixel count per ink. */
  counts: number[];
  /** Per pixel: the ink covering most of it. */
  indices: Uint8Array;
  /** Per pixel: the other ink in its mix (equal to `indices` when unmixed). */
  second: Uint8Array;
  /** Per pixel: share of `indices` in 0..255, always at least 128. */
  share: Uint8Array;
}

/** The weighted RGB distance `threadDistance` uses. */
function weighted(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const mean = (r1 + r2) / 2;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt((2 + mean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - mean) / 256) * db * db);
}

interface Cluster {
  count: number;
  r: number;
  g: number;
  b: number;
}

function mean(c: Cluster): [number, number, number] {
  return [c.r / c.count, c.g / c.count, c.b / c.count];
}

/** Greedy clustering of colour bins, most populous first. */
function clusterBins(bins: Map<number, Cluster>, mergeDistance: number): Cluster[] {
  const clusters: Cluster[] = [];
  for (const bin of [...bins.values()].sort((a, b) => b.count - a.count)) {
    const [r, g, b] = mean(bin);
    const into = clusters.find((c) => {
      const [cr, cg, cb] = mean(c);
      return weighted(r, g, b, cr, cg, cb) < mergeDistance;
    });
    if (into) {
      into.count += bin.count;
      into.r += bin.r;
      into.g += bin.g;
      into.b += bin.b;
    } else {
      clusters.push({ ...bin });
    }
  }
  return clusters;
}

function binKey(r: number, g: number, b: number): number {
  return ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
}

function addTo(bins: Map<number, Cluster>, r: number, g: number, b: number): void {
  const key = binKey(r, g, b);
  const bin = bins.get(key);
  if (bin) {
    bin.count++;
    bin.r += r;
    bin.g += g;
    bin.b += b;
  } else {
    bins.set(key, { count: 1, r, g, b });
  }
}

/**
 * Best explanation of one colour as a mix of two inks: the pair, the share of
 * the first, and the leftover error. Only pairs containing the nearest ink are
 * tried — a blend always sits closer to one of its own inks than to a third.
 */
function explain(
  r: number,
  g: number,
  b: number,
  palette: readonly [number, number, number][],
  out: { first: number; second: number; share: number; error: number },
): void {
  let nearest = 0;
  let nearestDistance = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const [pr, pg, pb] = palette[i];
    const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (d < nearestDistance) {
      nearestDistance = d;
      nearest = i;
    }
  }
  out.first = nearest;
  out.second = nearest;
  out.share = 1;
  out.error = nearestDistance;
  const [ar, ag, ab] = palette[nearest];
  for (let j = 0; j < palette.length; j++) {
    if (j === nearest) continue;
    const [br, bg, bb] = palette[j];
    const dr = ar - br;
    const dg = ag - bg;
    const db = ab - bb;
    const span = dr * dr + dg * dg + db * db;
    if (span < 1) continue;
    // Share of the nearest ink along the segment from ink j to it. A little
    // past the ink is still the ink: compression and sharpening overshoot
    // along every edge, darker than the ink on the dark side.
    const t = ((r - br) * dr + (g - bg) * dg + (b - bb) * db) / span;
    if (t <= 0 || t > OVERSHOOT) continue;
    const error = (r - (br + t * dr)) ** 2 + (g - (bg + t * dg)) ** 2 + (b - (bb + t * db)) ** 2;
    if (error < out.error) {
      out.error = error;
      out.second = t >= 1 ? nearest : j;
      out.share = Math.min(1, t);
    }
  }
  if (out.share < 0.5) {
    // The pair's other ink covers more of the pixel.
    const swap = out.first;
    out.first = out.second;
    out.second = swap;
    out.share = 1 - out.share;
  }
}

/** Share of the strongest contrast below which two inks are shades of one. */
const CONTRAST_SHARE = 0.1;

/** The largest distance between two inks that each cover a real area. */
function paletteSpan(clusters: readonly Cluster[]): number {
  const total = clusters.reduce((sum, c) => sum + c.count, 0);
  const major = clusters.filter((c) => c.count >= total * 0.002).map(mean);
  let span = 0;
  for (let a = 0; a < major.length; a++) {
    for (let b = a + 1; b < major.length; b++) {
      span = Math.max(span, weighted(...major[a], ...major[b]));
    }
  }
  return span;
}

/** How far past an ink, as a share of the way from its partner, still counts as the ink. */
const OVERSHOOT = 1.5;

/** Residual (plain RGB, squared) above which a pixel is not a mix of the inks found. */
const UNEXPLAINED_ERROR = 40 * 40;

/**
 * Inks from the flat pixels, then every pixel unmixed against them.
 *
 * A colour that never appears flat — a 1 px coloured outline with nothing
 * else in that colour — is caught on a second pass: pixels no pair of inks
 * explains are binned and clustered in their own right.
 */
export function unmixFlatArtwork(image: RgbaImage, options: UnmixOptions): UnmixResult {
  const { width, height, data } = image;
  const size = width * height;
  const flatThreshold = options.flatThreshold ?? 36;
  const minPixels = options.minPixels ?? 6;
  const ignore = options.ignore;
  const baseDistance = options.mergeDistance ?? 40;

  const bins = new Map<number, Cluster>();
  const differs = (a: number, b: number): number =>
    Math.abs(data[a] - data[b]) +
    Math.abs(data[a + 1] - data[b + 1]) +
    Math.abs(data[a + 2] - data[b + 2]);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (ignore && ignore[i]) continue;
      const at = i * 4;
      let flat = true;
      if (x > 0 && differs(at, at - 4) > flatThreshold) flat = false;
      else if (x + 1 < width && differs(at, at + 4) > flatThreshold) flat = false;
      else if (y > 0 && differs(at, at - width * 4) > flatThreshold) flat = false;
      else if (y + 1 < height && differs(at, at + width * 4) > flatThreshold) flat = false;
      if (flat) addTo(bins, data[at], data[at + 1], data[at + 2]);
    }
  }
  let clusters = clusterBins(bins, baseDistance).filter((c) => c.count >= minPixels);
  const mergeDistance = Math.max(
    baseDistance,
    Math.min(80, CONTRAST_SHARE * paletteSpan(clusters)),
  );
  if (mergeDistance > baseDistance) {
    clusters = clusterBins(bins, mergeDistance).filter((c) => c.count >= minPixels);
  }
  if (clusters.length === 0) clusters = clusterBins(bins, mergeDistance).slice(0, 1);

  const scratch = { first: 0, second: 0, share: 1, error: 0 };
  // Second pass: colours no mix of the inks explains.
  {
    const palette = clusters.map(mean);
    const leftovers = new Map<number, Cluster>();
    if (palette.length > 0) {
      for (let i = 0; i < size; i++) {
        if (ignore && ignore[i]) continue;
        const at = i * 4;
        explain(data[at], data[at + 1], data[at + 2], palette, scratch);
        if (scratch.error > UNEXPLAINED_ERROR)
          addTo(leftovers, data[at], data[at + 1], data[at + 2]);
      }
    }
    for (const extra of clusterBins(leftovers, mergeDistance)) {
      if (extra.count < minPixels * 2) continue;
      const [r, g, b] = mean(extra);
      const close = clusters.some((c) => {
        const [cr, cg, cb] = mean(c);
        return weighted(r, g, b, cr, cg, cb) < mergeDistance;
      });
      if (!close) clusters.push(extra);
    }
  }

  // Fit the budget by merging the closest pair, weighted toward keeping the
  // colour that covers more.
  while (clusters.length > Math.max(1, options.maxColors)) {
    let bestA = 0;
    let bestB = 1;
    let best = Infinity;
    for (let a = 0; a < clusters.length; a++) {
      for (let b = a + 1; b < clusters.length; b++) {
        const [ar, ag, ab] = mean(clusters[a]);
        const [br, bg, bb] = mean(clusters[b]);
        const d = weighted(ar, ag, ab, br, bg, bb);
        if (d < best) {
          best = d;
          bestA = a;
          bestB = b;
        }
      }
    }
    // The colour covering more stays exact rather than averaging toward the
    // other: its pixels are the ones a viewer reads as that colour.
    clusters.splice(clusters[bestA].count >= clusters[bestB].count ? bestB : bestA, 1);
  }

  const palette = clusters.map(mean);
  const indices = new Uint8Array(size);
  const second = new Uint8Array(size);
  const share = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    const at = i * 4;
    explain(data[at], data[at + 1], data[at + 2], palette, scratch);
    indices[i] = scratch.first;
    second[i] = scratch.second;
    share[i] = Math.max(128, Math.round(scratch.share * 255));
  }
  return {
    palette: palette.map(([r, g, b]) => thread(Math.round(r), Math.round(g), Math.round(b))),
    counts: clusters.map((c) => c.count),
    indices,
    second,
    share,
  };
}

/**
 * The coverage of one ink at every pixel, ready for `traceFieldContours`.
 *
 * The partition (`indices`, possibly cleaned up after unmixing) decides which
 * side of the 0.5 level each pixel is on; the unmixed share only moves the
 * crossing within a pixel. A pixel cleanup reassigned to this ink, whose own
 * share says otherwise, counts as fully covered.
 */
export function coverageField(
  unmixed: Pick<UnmixResult, 'second' | 'share'>,
  original: Uint8Array,
  partition: Uint8Array,
  background: Uint8Array | null,
  ink: number,
  out: Float32Array,
): void {
  for (let i = 0; i < partition.length; i++) {
    const s = unmixed.share[i] / 255;
    const own = original[i] === ink ? s : unmixed.second[i] === ink ? 1 - s : 0;
    if (partition[i] === ink && (!background || background[i] === 0)) {
      out[i] = own >= 0.5 ? own : 1;
    } else {
      out[i] = Math.min(own, 0.499);
    }
  }
}
