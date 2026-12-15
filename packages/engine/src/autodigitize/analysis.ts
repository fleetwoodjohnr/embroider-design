import { createMask, labelComponents } from './mask-ops.js';
import { borderColor } from './image-data.js';
import { flattenTexture, fitWithin, type RgbaImage } from './image-data.js';

/** High-frequency reversals inside opaque areas distinguish photographed thread from flat edges. */
export function analyzeSurface(image: RgbaImage) {
  const { width, height, data } = image;
  let n = 0,
    textured = 0,
    flat = 0;
  const stride = Math.max(1, Math.floor(Math.sqrt((width * height) / 100000)));
  for (let y = 1; y < height - 1; y += stride)
    for (let x = 1; x < width - 1; x += stride) {
      const i = 4 * (y * width + x);
      if (data[i + 3] < 245 || data[i - 1] < 245 || data[i + 7] < 245) continue;
      const a = data[i + 1] - data[i - 3],
        b = data[i + 1] - data[i + 5];
      n++;
      if (a * b > 45) textured++;
      if (Math.abs(a) + Math.abs(b) < 4) flat++;
    }
  return n > 100 && flat / n < 0.45 && textured / n > 0.065
    ? 'textured'
    : flat > n * 0.7
      ? 'flat'
      : 'continuous';
}

export function prepareArtwork(
  image: RgbaImage,
  widthMm: number,
  detail: boolean,
  texture?: boolean,
) {
  const surface = analyzeSurface(image);
  const limit = Math.min(
    3072,
    Math.max(
      detail ? 1280 : 896,
      Math.ceil(widthMm * (detail ? 24 : 16) * Math.max(1, image.height / image.width)),
    ),
  );
  const fitted = fitWithin(image, limit);
  const suppress = texture ?? surface === 'textured';
  return {
    image: suppress
      ? flattenTexture(
          fitted,
          Math.min(5, Math.max(2, Math.round(Math.max(fitted.width, fitted.height) / 125))),
          2,
        )
      : fitted,
    suppress,
    limit,
  };
}

/** Detect runs of aligned glyph-sized components before filtering punctuation. */
export function hasTextLine(source: RgbaImage) {
  const image = fitWithin(source, 1024);
  const { width, height, data } = image;
  const [r, g, b] = borderColor(image);
  const mask = createMask(width, height);
  let transparent = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 64) transparent++;
  const alpha = transparent > width * height * 0.1;
  for (let i = 0; i < mask.data.length; i++) {
    const at = 4 * i;
    if (
      data[at + 3] >= 128 &&
      (alpha ||
        Math.abs(data[at] - r) + Math.abs(data[at + 1] - g) + Math.abs(data[at + 2] - b) > 120)
    )
      mask.data[i] = 1;
  }
  const { labels, sizes } = labelComponents(mask);
  if (sizes.length < 3 || sizes.length > 3000) return false;
  const boxes = sizes.map(() => ({ l: width, r: 0, t: height, b: 0 }));
  for (let i = 0; i < labels.length; i++) {
    const box = boxes[labels[i]];
    if (!box) continue;
    const x = i % width,
      y = Math.floor(i / width);
    box.l = Math.min(box.l, x);
    box.r = Math.max(box.r, x);
    box.t = Math.min(box.t, y);
    box.b = Math.max(box.b, y);
  }
  return findTextLines(boxes.filter((q) => q.b - q.t >= 5)).length > 0;
}

export interface GlyphBox {
  l: number;
  r: number;
  t: number;
  b: number;
}

/**
 * Groups glyph-like boxes into lines of text: at least three, side by side,
 * sharing a baseline and a height, no further apart than three heights. Returns
 * the members of each line as indices into `boxes`, left to right.
 *
 * Geometry alone, on purpose. OCR reads words it knows in fonts it knows; a
 * monogram, a script logo or widely tracked capitals still sit on a baseline,
 * and that is what decides whether a shape should be digitized as a letter.
 */
export function findTextLines(boxes: readonly GlyphBox[]): number[][] {
  const candidates = boxes
    .map((q, index) => ({ q, index }))
    .filter(({ q }) => q.b - q.t > 0 && q.r - q.l < 1.6 * (q.b - q.t))
    .sort((a, b) => a.q.l - b.q.l);
  const parent = new Map<number, number>();
  const find = (i: number): number => {
    let root = i;
    while (parent.get(root) !== root) root = parent.get(root) as number;
    return root;
  };
  for (const { index } of candidates) parent.set(index, index);
  for (const { q: a, index: ia } of candidates) {
    const h = a.b - a.t;
    for (const { q: c, index: ic } of candidates) {
      if (
        c.l <= a.r ||
        c.l > a.r + 3 * h ||
        Math.abs(c.b - a.b) > 0.28 * h ||
        Math.abs(c.b - c.t - h) > 0.42 * h
      )
        continue;
      parent.set(find(ic), find(ia));
    }
  }
  const lines = new Map<number, number[]>();
  for (const { index } of candidates) {
    const root = find(index);
    const line = lines.get(root);
    if (line) line.push(index);
    else lines.set(root, [index]);
  }
  return [...lines.values()].filter((line) => line.length >= 3);
}
