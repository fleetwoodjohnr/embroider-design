import { describe, expect, it } from 'vitest';
import { createRgbaImage, setPixel, type RgbaImage } from '../../src/autodigitize/image-data.js';
import { createMask } from '../../src/autodigitize/mask-ops.js';
import { absorbBlendRibbons } from '../../src/autodigitize/partition.js';
import { autoDigitizeImage } from '../../src/autodigitize/pipeline.js';
import { compileDesignDocument } from '../../src/document/compile.js';
import { createDesignDocument } from '../../src/document/design-document.js';
import { createImageTraceLayer, createShapeLayer } from '../../src/document/layer.js';
import { pathFromData } from '../../src/library/path-data.js';
import type { EmbPattern } from '../../src/pattern/emb-pattern.js';
import { StitchCommand } from '../../src/pattern/stitch.js';
import { thread, threadDistance } from '../../src/pattern/thread.js';
import { mmToUnits } from '../../src/pattern/units.js';
import { orientRun, orientRunsFrom } from '../../src/stitchgen/run-order.js';

/**
 * Properties a stitch-out needs, checked on whole compiled designs rather
 * than on one generator at a time: the defects these guard against — untied
 * trims, a needle crossing back over a column, one long stitch over a notch —
 * only show up once the pieces are joined.
 */

const p = (x: number, y: number) => ({ x, y });

/** A traced-looking design: a ring, a satin-width stripe, two near-identical reds, a disc. */
function syntheticArtwork(): RgbaImage {
  const image = createRgbaImage(300, 300, [255, 255, 255]);
  for (let y = 0; y < 300; y++) {
    for (let x = 0; x < 300; x++) {
      const ring = Math.hypot(x - 90, y - 90);
      if (ring > 50 && ring < 70) setPixel(image, x, y, [200, 30, 30]);
      if (y > 180 && y < 192 && x > 20 && x < 280) setPixel(image, x, y, [30, 60, 200]);
      if (x > 170 && x < 280 && y > 30 && y < 150) {
        setPixel(image, x, y, x < 225 ? [200, 30, 30] : [206, 36, 34]);
      }
      if (Math.hypot(x - 90, y - 250) < 30) setPixel(image, x, y, [40, 150, 60]);
    }
  }
  return image;
}

function sewnStitches(pattern: EmbPattern): number[] {
  const lengths: number[] = [];
  const stitches = pattern.stitches;
  for (let i = 1; i < stitches.length; i++) {
    if (stitches[i].command !== StitchCommand.STITCH) continue;
    if (stitches[i - 1].command !== StitchCommand.STITCH) continue;
    lengths.push(Math.hypot(stitches[i].x - stitches[i - 1].x, stitches[i].y - stitches[i - 1].y));
  }
  return lengths;
}

/** A tie is a back-and-forth: the needle returns to where it was, twice. */
function isLock(pattern: EmbPattern, end: number): boolean {
  const s = pattern.stitches;
  if (end < 4) return false;
  const run = s.slice(end - 4, end + 1);
  if (run.some((stitch) => stitch.command !== StitchCommand.STITCH)) return false;
  const same = (a: (typeof s)[number], b: (typeof s)[number]) =>
    Math.hypot(a.x - b.x, a.y - b.y) < 0.01;
  return same(run[0], run[2]) && same(run[2], run[4]) && same(run[1], run[3]);
}

function expectEveryCutTied(pattern: EmbPattern): void {
  const s = pattern.stitches;
  for (let i = 0; i < s.length; i++) {
    const command = s[i].command;
    if (command !== StitchCommand.TRIM && command !== StitchCommand.COLOR_CHANGE) continue;
    // A colour change follows its own trim, which was checked already.
    if (s[i - 1]?.command === StitchCommand.TRIM) continue;
    expect(isLock(pattern, i - 1), `cut at ${i} is not tied off`).toBe(true);
    // Sewing resumes after any jumps: anchor stitch, then the tie-in.
    let next = i + 1;
    while (next < s.length && s[next].command === StitchCommand.JUMP) next++;
    if (next >= s.length || s[next].command !== StitchCommand.STITCH) continue;
    expect(isLock(pattern, next + 4), `resume at ${next} is not tied in`).toBe(true);
  }
}

describe('orienting runs', () => {
  it('reverses an open run that is nearer from its far end', () => {
    expect(orientRun([p(0, 0), p(10, 0)], p(12, 0))).toEqual([p(10, 0), p(0, 0)]);
    expect(orientRun([p(0, 0), p(10, 0)], p(-1, 0))).toEqual([p(0, 0), p(10, 0)]);
  });

  it('starts a closed loop at its nearest vertex and closes it there', () => {
    const loop = [p(0, 0), p(10, 0), p(10, 10), p(0, 10), p(0, 0)];
    const oriented = orientRun(loop, p(11, 11));
    expect(oriented[0]).toEqual(p(10, 10));
    expect(oriented[oriented.length - 1]).toEqual(p(10, 10));
    expect(oriented).toHaveLength(loop.length);
  });

  it('chains runs so each starts where the last ended', () => {
    const runs = orientRunsFrom(
      [
        [p(0, 0), p(100, 0)],
        [p(0, 5), p(100, 5)],
      ],
      p(0, 0),
    );
    expect(runs[1][0]).toEqual(p(100, 5));
  });
});

describe('blend ribbons', () => {
  const palette = [thread(220, 30, 30), thread(30, 30, 220), thread(125, 30, 125), thread(0, 0, 0)];

  function map(middle: number): Uint8Array {
    // 20 x 20: red left, a two-pixel column of `middle`, blue right.
    const out = new Uint8Array(400);
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 20; x++) out[y * 20 + x] = x < 9 ? 0 : x < 11 ? middle : 1;
    }
    return out;
  }

  it('gives a blended strip between two colours to one of them', () => {
    const { indices, changed } = absorbBlendRibbons(map(2), 20, 20, palette, createMask(20, 20), {
      maxThickness: 1.5,
    });
    expect(changed).toBe(1);
    expect(indices.includes(2)).toBe(false);
  });

  it('keeps a keyline that is not a blend of its neighbours', () => {
    const { indices, changed } = absorbBlendRibbons(map(3), 20, 20, palette, createMask(20, 20), {
      maxThickness: 1.5,
    });
    expect(changed).toBe(0);
    expect(indices.filter((index) => index === 3)).toHaveLength(40);
  });
});

describe('a compiled design sews cleanly', () => {
  it('sews a satin bar underlay and top pass without a trim between them', () => {
    const bar = createShapeLayer(pathFromData('M 0 0 H 600 V 40 H 0 Z'), { name: 'bar' });
    const result = compileDesignDocument({ ...createDesignDocument(), layers: [bar] });
    expect(result.layers[0].types).toContain('satin');
    expect(result.quality.trims).toBe(0);
  });

  it('ties off before, and ties in after, every trim and colour change', () => {
    const left = createShapeLayer(pathFromData('M 0 0 H 100 V 100 H 0 Z'), { name: 'left' });
    const right = createShapeLayer(pathFromData('M 500 0 H 600 V 100 H 500 Z'), { name: 'right' });
    const blue = {
      ...createShapeLayer(pathFromData('M 0 300 H 100 V 400 H 0 Z'), { name: 'blue' }),
      thread: thread(0, 0, 255),
    };
    const result = compileDesignDocument({ ...createDesignDocument(), layers: [left, right, blue] });
    expect(result.quality.trims).toBeGreaterThan(0);
    expectEveryCutTied(result.pattern);
  });

  it('traces and compiles artwork with no over-long or tiny stitches and no untied trims', () => {
    const traced = autoDigitizeImage(syntheticArtwork(), {
      targetWidth: mmToUnits(100),
      colors: 6,
      backgroundMode: 'auto',
      trimBackground: true,
      minDimension: 512,
      maxDimension: 768,
      mergeThreshold: 40,
    });

    // Two reds a thread apart are one colour, traced as one shape.
    for (let i = 0; i < traced.colors.length; i++) {
      for (let j = i + 1; j < traced.colors.length; j++) {
        expect(threadDistance(traced.colors[i].color, traced.colors[j].color)).toBeGreaterThanOrEqual(40);
      }
    }

    const layers = traced.colors.map((entry, index) => ({
      ...createImageTraceLayer(entry.regions, { name: `colour ${index}`, index }),
      thread: entry.color,
    }));
    const result = compileDesignDocument({ ...createDesignDocument(), layers });
    const lengths = sewnStitches(result.pattern);

    expect(result.totalStitches).toBeGreaterThan(1000);
    expect(Math.max(...lengths)).toBeLessThanOrEqual(mmToUnits(10) + 1);
    expect(result.quality.longStitches).toBe(0);
    expect(result.quality.shortStitches).toBe(0);
    expect(result.quality.emptyLayers).toBe(0);
    // At most a travel into each piece and one inside it: never one per pass.
    const regions = traced.colors.reduce((sum, entry) => sum + entry.regions.length, 0);
    expect(result.quality.trims).toBeLessThanOrEqual(regions * 2);
    expectEveryCutTied(result.pattern);
  });
});
