import { thread, threadDistance, type ThreadColor } from '../pattern/thread.js';
import type { Rgb, RgbaImage } from './image-data.js';
import { cloneMask, createMask, type Mask } from './mask-ops.js';

/**
 * Operations on the quantized index map that never lose a pixel.
 *
 * The older cleanup worked one colour at a time: build a binary mask, open it,
 * despeckle it, trace what survives. Every step *removed* pixels, and a pixel
 * removed from one colour's mask was never handed to another — the deficit
 * came back as unfilled ground inside the icon: hairline seams along every
 * colour boundary, mottled holes in textured fills, and whole pale interiors
 * struck off with the page background.
 *
 * These helpers treat the index map as a partition instead. Smoothing is a
 * majority vote, so a stray pixel changes colour rather than disappearing;
 * a component too small to sew is reassigned to whatever surrounds it rather
 * than deleted; and the background is only what a flood from the border can
 * actually reach, so an eye-white enclosed by an outline keeps its colour
 * instead of vanishing along with the page it happens to match.
 */

/**
 * Every palette entry a ground flood may travel through.
 *
 * A JPEG's page ground rarely quantizes to one entry — "white" routinely
 * splits into two or three near-whites. Flooding only the nearest of them
 * would leave the others behind as giant foreground blobs. The default
 * threshold matches `mergeSimilarColors`: entries closer than any thread you
 * could buy are the same ground.
 */
export function backgroundLikeIndices(
  palette: readonly ThreadColor[],
  rgb: Rgb,
  threshold = 40,
): Set<number> {
  const target = thread(rgb[0], rgb[1], rgb[2]);
  const like = new Set<number>();
  for (let index = 0; index < palette.length; index++) {
    if (threadDistance(palette[index], target) < threshold) like.add(index);
  }
  return like;
}

/**
 * The background a flood from the border can reach.
 *
 * 4-connected on purpose: foreground is 8-connected everywhere else
 * (`labelComponents`, the tracer's saddle rule), and the complement of an
 * 8-connected foreground has to be 4-connected or a one-pixel diagonal
 * outline would not hold the flood out of the pocket it encloses.
 */
export function floodBackgroundMask(
  indices: Uint8Array,
  width: number,
  height: number,
  candidates: ReadonlySet<number>,
): Mask {
  const mask = createMask(width, height);
  if (candidates.size === 0 || width === 0 || height === 0) return mask;

  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  const push = (index: number): void => {
    if (mask.data[index] !== 0 || !candidates.has(indices[index])) return;
    mask.data[index] = 1;
    queue[tail++] = index;
  };

  for (let x = 0; x < width; x++) {
    push(x);
    push((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    push(y * width);
    push(y * width + width - 1);
  }

  while (head < tail) {
    const index = queue[head++];
    const y = (index / width) | 0;
    const x = index - y * width;
    if (x > 0) push(index - 1);
    if (x + 1 < width) push(index + 1);
    if (y > 0) push(index - width);
    if (y + 1 < height) push(index + width);
  }
  return mask;
}

/**
 * The background a transparent image declares itself.
 *
 * Every pixel below `opaqueAlpha` seeds the mask, which then grows 4-connected
 * through the anti-aliased fringe (alpha below `fringeAlpha`) so the
 * half-transparent rind goes with the ground it belongs to. The growth never
 * crosses a fully opaque pixel, so deliberate artwork — including white
 * artwork on a transparent page — is untouchable. Unlike the border flood, an
 * *enclosed* transparent hole counts as background too: the author put no
 * pixels there, so no thread belongs there.
 *
 * The growth stops `maxFringeDepth` pixels in. A rind is a pixel or two wide;
 * generated artwork is often translucent all the way through (a leaf at alpha
 * 230), and unbounded growth deleted such shapes whole.
 */
export function alphaBackgroundMask(
  image: RgbaImage,
  opaqueAlpha = 128,
  fringeAlpha = 250,
  maxFringeDepth = Infinity,
): Mask {
  const { width, height } = image;
  const mask = createMask(width, height);
  const size = width * height;
  if (size === 0) return mask;

  const queue = new Int32Array(size);
  const depth = new Float64Array(size);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < size; i++) {
    if (image.data[i * 4 + 3] < opaqueAlpha) {
      mask.data[i] = 1;
      queue[tail++] = i;
    }
  }

  let reached = 0;
  const grow = (index: number): void => {
    if (mask.data[index] !== 0 || image.data[index * 4 + 3] >= fringeAlpha) return;
    mask.data[index] = 1;
    depth[index] = reached + 1;
    queue[tail++] = index;
  };
  while (head < tail) {
    const index = queue[head++];
    reached = depth[index];
    if (reached >= maxFringeDepth) continue;
    const y = (index / width) | 0;
    const x = index - y * width;
    if (x > 0) grow(index - 1);
    if (x + 1 < width) grow(index + 1);
    if (y > 0) grow(index - width);
    if (y + 1 < height) grow(index + width);
  }
  return mask;
}

export interface FringeOptions {
  /**
   * Pixels per boundary pixel above which a component is a shape rather than a
   * ribbon. A ribbon of width w has a ratio of roughly w/2.
   */
  maxThickness: number;
}

export interface FringeResult {
  background: Mask;
  /** Palette entries that lost components to the ground. */
  absorbed: Set<number>;
}

/** Share of a fringe component's boundary that must touch the ground. */
const GROUND_HUG = 0.35;
/** Ribbons can stack one on another; each pass peels the outermost. */
const FRINGE_PASSES = 3;

/**
 * Absorbs anti-alias ribbons into the ground.
 *
 * Quantization turns the blend pixels along a silhouette into their own thin
 * components, which survive the border flood and come back as halo rings. A
 * same-index 8-connected component joins the background only when all three
 * hold: it hugs the ground (at least `GROUND_HUG` of its boundary touches
 * background), it is thin (`maxThickness`), and its colour sits *between* the
 * ground and its dominant foreground neighbour. A dark keyline on a white page
 * fails the betweenness test — black is farther from white than any of its
 * neighbours — and is never touched, which is why this absorbs components
 * instead of dilating the background over everything near it.
 */
export function absorbFringeComponents(
  indices: Uint8Array,
  width: number,
  height: number,
  palette: readonly ThreadColor[],
  ground: Rgb,
  background: Mask,
  options: FringeOptions,
): FringeResult {
  const result = cloneMask(background);
  const absorbed = new Set<number>();
  const groundColor = thread(ground[0], ground[1], ground[2]);
  for (let pass = 0; pass < FRINGE_PASSES; pass++) {
    if (absorbFringePass(indices, width, height, palette, groundColor, result, absorbed, options) === 0) {
      break;
    }
  }
  return { background: result, absorbed };
}

function absorbFringePass(
  indices: Uint8Array,
  width: number,
  height: number,
  palette: readonly ThreadColor[],
  groundColor: ThreadColor,
  ground: Mask,
  absorbed: Set<number>,
  options: FringeOptions,
): number {
  const size = width * height;
  const labels = new Int32Array(size).fill(-1);
  const order = new Int32Array(size);
  const stack = new Int32Array(size);
  const componentStart: number[] = [];
  const componentSize: number[] = [];
  let cursor = 0;

  for (let start = 0; start < size; start++) {
    if (ground.data[start] !== 0 || labels[start] !== -1) continue;
    const label = componentStart.length;
    const index = indices[start];
    componentStart.push(cursor);
    let top = 0;
    stack[top++] = start;
    labels[start] = label;
    while (top > 0) {
      const at = stack[--top];
      order[cursor++] = at;
      const y = (at / width) | 0;
      const x = at - y * width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const neighbour = ny * width + nx;
          if (ground.data[neighbour] !== 0 || labels[neighbour] !== -1) continue;
          if (indices[neighbour] !== index) continue;
          labels[neighbour] = label;
          stack[top++] = neighbour;
        }
      }
    }
    componentSize.push(cursor - componentStart[label]);
  }

  const votes = new Int32Array(palette.length);
  let changed = 0;
  for (let label = 0; label < componentSize.length; label++) {
    const start = componentStart[label];
    const end = start + componentSize[label];

    votes.fill(0);
    let boundary = 0;
    let groundBoundary = 0;
    for (let i = start; i < end; i++) {
      const at = order[i];
      const y = (at / width) | 0;
      const x = at - y * width;
      let onBoundary = false;
      let onGround = false;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) {
            onBoundary = true;
            continue;
          }
          const neighbour = ny * width + nx;
          if (labels[neighbour] === label) continue;
          onBoundary = true;
          if (ground.data[neighbour] !== 0) onGround = true;
          else votes[indices[neighbour]]++;
        }
      }
      if (onBoundary) boundary++;
      if (onGround) groundBoundary++;
    }

    if (boundary === 0) continue; // The component is the whole image.
    if (groundBoundary / boundary < GROUND_HUG) continue;
    if (componentSize[label] / boundary > options.maxThickness) continue;

    // The dominant foreground neighbour is what the ribbon blends toward. A
    // component with no foreground neighbour at all — a fleck floating in the
    // ground — is left for `reassignSmallComponents` to judge by size.
    let best = -1;
    let bestVotes = 0;
    for (let index = 0; index < votes.length; index++) {
      if (votes[index] > bestVotes) {
        best = index;
        bestVotes = votes[index];
      }
    }
    if (best < 0) continue;

    const own = palette[indices[order[start]]];
    const neighbourDistance = threadDistance(palette[best], groundColor);
    if (threadDistance(own, groundColor) >= neighbourDistance) continue;
    if (threadDistance(own, palette[best]) >= neighbourDistance) continue;

    for (let i = start; i < end; i++) ground.data[order[i]] = 1;
    absorbed.add(indices[order[start]]);
    changed++;
  }
  return changed;
}

/**
 * Majority-vote smoothing over the index map.
 *
 * The partition-preserving replacement for running a morphological open on
 * each colour separately: an anti-aliasing ribbon a pixel or two wide loses
 * the vote to the solid colour beside it and *becomes* that colour, where the
 * open simply erased it and left a seam of bare ground. Ties keep the pixel's
 * own index, so a chequerboard is left alone rather than flickering.
 */
export function smoothIndexMap(
  indices: Uint8Array,
  width: number,
  height: number,
  paletteSize: number,
  radius: number,
): Uint8Array {
  const out = Uint8Array.from(indices);
  if (radius <= 0 || paletteSize <= 1) return out;

  const counts = new Int32Array(paletteSize);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      for (let sy = y0; sy <= y1; sy++) {
        const row = sy * width;
        for (let sx = x0; sx <= x1; sx++) counts[indices[row + sx]]++;
      }

      const own = indices[y * width + x];
      let best = own;
      let bestCount = counts[own];
      for (let index = 0; index < paletteSize; index++) {
        if (counts[index] > bestCount) {
          best = index;
          bestCount = counts[index];
        }
      }
      out[y * width + x] = best;
      counts.fill(0);
    }
  }
  return out;
}

export interface ReassignOptions {
  /** Components under this many pixels are speckle wherever they sit. */
  minPixels: number;
  /**
   * Components whose pixel bounding box covers less than this are below the
   * tracer's own keep-threshold. Merging them here paints the pixels the
   * surrounding colour; letting them through would trace a region the size
   * filter then deletes, which is exactly the hole this module exists to
   * prevent.
   */
  minBoxPixels?: number;
}

export interface ReassignResult {
  indices: Uint8Array;
  background: Mask;
}

/**
 * Gives every too-small component to its surroundings.
 *
 * Each same-index 8-connected component below the thresholds takes the
 * majority index of the pixels around it — the background counting as a
 * candidate, but losing ties to real colours, since a gap shows fabric and an
 * overlap shows nothing. Components are handled smallest first so dust merges
 * before the thing it sits on is judged; a merge that lifts the combined
 * component past the threshold is not revisited, which errs on the side of
 * keeping pixels.
 */
export function reassignSmallComponents(
  indices: Uint8Array,
  width: number,
  height: number,
  paletteSize: number,
  options: ReassignOptions,
  background: Mask,
): ReassignResult {
  const out = Uint8Array.from(indices);
  const ground = cloneMask(background);
  const minPixels = Math.max(0, options.minPixels);
  const minBoxPixels = Math.max(0, options.minBoxPixels ?? 0);
  if (minPixels <= 1 && minBoxPixels <= 1) return { indices: out, background: ground };

  const size = width * height;
  const labels = new Int32Array(size).fill(-1);
  // Pixels in visit order. A flood fill visits one component contiguously, so
  // a start offset and a size are enough to find every pixel of it again.
  const order = new Int32Array(size);
  const stack = new Int32Array(size);
  const componentStart: number[] = [];
  const componentSize: number[] = [];
  const componentBoxArea: number[] = [];
  let cursor = 0;

  for (let start = 0; start < size; start++) {
    if (ground.data[start] !== 0 || labels[start] !== -1) continue;
    const label = componentStart.length;
    const index = out[start];
    componentStart.push(cursor);
    let minX = width;
    let maxX = -1;
    let minY = height;
    let maxY = -1;
    let top = 0;
    stack[top++] = start;
    labels[start] = label;
    while (top > 0) {
      const at = stack[--top];
      order[cursor++] = at;
      const y = (at / width) | 0;
      const x = at - y * width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const neighbour = ny * width + nx;
          if (ground.data[neighbour] !== 0 || labels[neighbour] !== -1) continue;
          if (out[neighbour] !== index) continue;
          labels[neighbour] = label;
          stack[top++] = neighbour;
        }
      }
    }
    componentSize.push(cursor - componentStart[label]);
    componentBoxArea.push((maxX - minX + 1) * (maxY - minY + 1));
  }

  const small: number[] = [];
  for (let label = 0; label < componentSize.length; label++) {
    if (componentSize[label] < minPixels || componentBoxArea[label] < minBoxPixels) {
      small.push(label);
    }
  }
  small.sort((a, b) => componentSize[a] - componentSize[b]);

  const BACKGROUND_VOTE = paletteSize;
  const votes = new Int32Array(paletteSize + 1);
  for (const label of small) {
    const start = componentStart[label];
    const end = start + componentSize[label];
    votes.fill(0);
    for (let i = start; i < end; i++) {
      const at = order[i];
      const y = (at / width) | 0;
      const x = at - y * width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const neighbour = ny * width + nx;
          if (labels[neighbour] === label) continue;
          if (ground.data[neighbour] !== 0) votes[BACKGROUND_VOTE]++;
          else votes[out[neighbour]]++;
        }
      }
    }

    let best = -1;
    let bestVotes = 0;
    for (let index = 0; index < paletteSize; index++) {
      if (votes[index] > bestVotes) {
        best = index;
        bestVotes = votes[index];
      }
    }
    if (votes[BACKGROUND_VOTE] > bestVotes) best = BACKGROUND_VOTE;
    if (best < 0) continue; // Borders nothing: the component is the image.

    if (best === BACKGROUND_VOTE) {
      for (let i = start; i < end; i++) ground.data[order[i]] = 1;
    } else {
      for (let i = start; i < end; i++) out[order[i]] = best;
    }
  }

  return { indices: out, background: ground };
}

export interface BlendRibbonOptions {
  /** Pixels per boundary pixel above which a component is a shape, not a ribbon. */
  maxThickness: number;
}

/** The weaker neighbour must hold this share of the stronger one's contact. */
const RIBBON_SECOND_SIDE = 0.25;
/** How far off the straight line between two colours a blend may sit, as a share of their distance. */
const BLEND_TOLERANCE = 0.2;

/**
 * Where `colour` sits on the straight RGB line from `a` to `b` (0 at `a`, 1 at
 * `b`), or null when it is not a mix of the two. Anti-aliasing mixes the two
 * colours linearly, so a blend lies on that line; black between red and blue
 * is nowhere near it, however close it is to each.
 */
function blendPosition(colour: ThreadColor, a: ThreadColor, b: ThreadColor): number | null {
  const ab = [b.r - a.r, b.g - a.g, b.b - a.b];
  const ac = [colour.r - a.r, colour.g - a.g, colour.b - a.b];
  const span2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
  if (span2 === 0) return null;
  const t = (ac[0] * ab[0] + ac[1] * ab[1] + ac[2] * ab[2]) / span2;
  if (t <= 0.05 || t >= 0.95) return null;
  const off = Math.hypot(ac[0] - t * ab[0], ac[1] - t * ab[1], ac[2] - t * ab[2]);
  return off <= BLEND_TOLERANCE * Math.sqrt(span2) ? t : null;
}

/**
 * Gives the anti-alias ribbons *between two colours* to the colours they blend.
 *
 * `absorbFringeComponents` handles the ribbon between artwork and the ground.
 * The same thing happens inside the artwork: where red meets blue, quantizing
 * the blended pixels can produce a thin purple strip of its own, which would
 * be traced as a sliver, stitched as a hairline in a thread nobody chose, and
 * cost a colour change. A same-index 8-connected component goes when all hold:
 * it is thin (`maxThickness`), it touches two colours substantially, and its
 * own colour is a mix of theirs (`blendPosition`). A keyline between two
 * colours is not a mix of them, fails that last test and stays.
 *
 * Returns a new index map; the input is not modified.
 */
export function absorbBlendRibbons(
  indices: Uint8Array,
  width: number,
  height: number,
  palette: readonly ThreadColor[],
  background: Mask,
  options: BlendRibbonOptions,
): { indices: Uint8Array; changed: number } {
  const out = Uint8Array.from(indices);
  const size = width * height;
  const labels = new Int32Array(size).fill(-1);
  const stack = new Int32Array(size);
  const members: number[] = [];
  const votes = new Int32Array(palette.length);
  let changed = 0;

  for (let start = 0; start < size; start++) {
    if (background.data[start] !== 0 || labels[start] !== -1) continue;
    const own = indices[start];
    members.length = 0;
    votes.fill(0);
    let boundary = 0;
    let top = 0;
    stack[top++] = start;
    labels[start] = start;
    while (top > 0) {
      const at = stack[--top];
      members.push(at);
      const y = (at / width) | 0;
      const x = at - y * width;
      let onBoundary = false;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) {
            onBoundary = true;
            continue;
          }
          const neighbour = ny * width + nx;
          if (background.data[neighbour] !== 0) {
            onBoundary = true;
            continue;
          }
          if (indices[neighbour] !== own) {
            onBoundary = true;
            votes[indices[neighbour]]++;
            continue;
          }
          if (labels[neighbour] === -1) {
            labels[neighbour] = start;
            stack[top++] = neighbour;
          }
        }
      }
      if (onBoundary) boundary++;
    }

    if (boundary === 0 || members.length / boundary > options.maxThickness) continue;
    let first = -1;
    let second = -1;
    for (let index = 0; index < votes.length; index++) {
      if (votes[index] === 0) continue;
      if (first < 0 || votes[index] > votes[first]) {
        second = first;
        first = index;
      } else if (second < 0 || votes[index] > votes[second]) {
        second = index;
      }
    }
    if (first < 0 || second < 0 || votes[second] < votes[first] * RIBBON_SECOND_SIDE) continue;

    const t = blendPosition(palette[own], palette[first], palette[second]);
    if (t === null) continue;

    const target = t <= 0.5 ? first : second;
    for (const at of members) out[at] = target;
    changed++;
  }
  return { indices: out, changed };
}
