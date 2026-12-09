import { describe, expect, it } from 'vitest';
import { createRgbaImage, type RgbaImage } from '../../src/autodigitize/image-data.js';
import { autoDigitizeImage } from '../../src/autodigitize/pipeline.js';
import { analyzeImageForTrace, resolveTraceProfile } from '../../src/autodigitize/profiles.js';
import { thread, threadDistance, type ThreadColor } from '../../src/pattern/thread.js';
import { mmToUnits } from '../../src/pattern/units.js';

/**
 * A small patch of a clearly different colour — the yellow centre of a flower
 * on a transparent picture — used to be sewn in the background's white: the
 * colour count was chosen on averaged error, which a small patch barely moves,
 * and the background took one of the threads' palette slots. The thread
 * colours were also averages, dragged off by the anti-aliased edges. Clip-art
 * should come back in exactly its own colours.
 */

type Rgba = [number, number, number, number];

const ARTWORK: Record<string, [number, number, number]> = {
  green: [62, 154, 90],
  stripes: [42, 108, 62],
  pot: [212, 105, 58],
  rim: [180, 82, 42],
  petals: [238, 92, 138],
  centre: [245, 194, 66],
};

function paint(x: number, y: number): Rgba {
  let c: Rgba = [0, 0, 0, 0];
  const put = (name: string): void => {
    c = [...ARTWORK[name], 255];
  };
  if (x > 150 && x < 250 && y > 80 && y < 290) put('green');
  if (((x > 182 && x < 188) || (x > 212 && x < 218)) && y > 100 && y < 270) put('stripes');
  if (x > 120 && x < 280 && y >= 290 && y < 420) put('pot');
  if (x > 104 && x < 296 && y >= 282 && y < 316) put('rim');
  if (Math.hypot((x - 200) / 1.6, y - 55) < 26) put('petals');
  if (Math.hypot(x - 200, y - 62) < 11) put('centre');
  return c;
}

/** Rasterised the way the app rasterises an SVG: 1024 px tall, anti-aliased. */
function flowerPot(): RgbaImage {
  const width = 931;
  const height = 1024;
  const scale = 400 / width;
  const image = createRgbaImage(width, height);
  const samples = [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.25, 0.75],
    [0.75, 0.75],
  ];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (const [dx, dy] of samples) {
        const [pr, pg, pb, pa] = paint((x + dx) * scale, (y + dy) * scale);
        r += pr * pa;
        g += pg * pa;
        b += pb * pa;
        a += pa;
      }
      const at = (y * width + x) * 4;
      if (a > 0) {
        image.data[at] = r / a;
        image.data[at + 1] = g / a;
        image.data[at + 2] = b / a;
      }
      image.data[at + 3] = a / samples.length;
    }
  }
  return image;
}

function nearest(colors: readonly ThreadColor[], rgb: [number, number, number]): number {
  return Math.min(...colors.map((color) => threadDistance(color, thread(...rgb))));
}

describe('small distinct colours', () => {
  it('gives every flat colour of clip-art its own, exact thread', () => {
    const image = flowerPot();
    // Exactly what the import worker does with "choose colours for me".
    const recommendation = analyzeImageForTrace(image, 'stitch-ready', 'design');
    const settings = resolveTraceProfile('stitch-ready', 'design');
    const traced = autoDigitizeImage(image, {
      targetWidth: mmToUnits(62),
      colors: recommendation.colors,
      backgroundMode: 'auto',
      trimBackground: true,
      morphology: settings.morphology,
      maxDimension: settings.maxDimension,
      minDimension: settings.minDimension,
      contourSmoothing: settings.contourSmoothing,
      simplifyPixelRatio: settings.simplifyPixelRatio,
      minRegionAreaMm2: settings.minRegionAreaMm2,
      mergeThreshold: 40,
    });
    const threads = traced.colors.map((entry) => entry.color);
    for (const [name, rgb] of Object.entries(ARTWORK)) {
      expect(nearest(threads, rgb), name).toBeLessThan(8);
    }
    // And nothing pale left over from the transparent page.
    expect(threads.some((color) => color.r > 240 && color.g > 240 && color.b > 240)).toBe(false);
  });
});
