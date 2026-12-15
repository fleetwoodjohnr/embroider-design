import { describe, expect, it } from 'vitest';
import {
  autoDigitizeImage,
  traceFieldContours,
  unmixFlatArtwork,
} from '../../src/autodigitize/index.js';
import { polygonArea } from '../../src/geometry/path.js';
import { simplifyContour } from '../../src/geometry/simplify.js';
import {
  INK,
  PAPER,
  disc,
  paint,
  polygon,
  ring,
  stroke,
  union,
  type Shape,
} from '../fixtures/artwork.js';

/** Supersampled coverage of a shape on a pixel grid. */
function coverage(width: number, height: number, shape: Shape): Float32Array {
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let hits = 0;
      for (let s = 0; s < 64; s++) {
        if (shape(x + ((s % 8) + 0.5) / 8, y + (Math.floor(s / 8) + 0.5) / 8)) hits++;
      }
      out[y * width + x] = hits / 64;
    }
  }
  return out;
}

describe('traceFieldContours', () => {
  it('places a curved edge to a fraction of a pixel', () => {
    const cx = 32.4;
    const cy = 31.7;
    const r = 20.3;
    const rings = traceFieldContours(coverage(64, 64, disc(cx, cy, r)), 64, 64, {
      simplifyTolerance: 0,
    });
    expect(rings).toHaveLength(1);
    const errors = rings[0].map((p) => Math.abs(Math.hypot(p.x - cx, p.y - cy) - r));
    expect(Math.max(...errors)).toBeLessThan(0.15);
    expect(errors.reduce((a, b) => a + b, 0) / errors.length).toBeLessThan(0.05);
  });

  it('keeps every corner of a square through simplification', () => {
    const corners = [
      { x: 10.3, y: 9.6 },
      { x: 50.2, y: 9.6 },
      { x: 50.2, y: 49.4 },
      { x: 10.3, y: 49.4 },
    ];
    const [traced] = traceFieldContours(coverage(64, 64, polygon(corners)), 64, 64, {
      simplifyTolerance: 0.3,
    });
    expect(traced.length).toBeLessThanOrEqual(8);
    for (const corner of corners) {
      const nearest = Math.min(...traced.map((p) => Math.hypot(p.x - corner.x, p.y - corner.y)));
      expect(nearest).toBeLessThan(0.45);
    }
  });

  it('returns the hole of a ring as its own contour', () => {
    const rings = traceFieldContours(coverage(64, 64, ring(32, 32, 24, 12)), 64, 64);
    expect(rings).toHaveLength(2);
    const areas = rings.map((r) => Math.abs(polygonArea(r))).sort((a, b) => a - b);
    expect(Math.abs(areas[0] / (Math.PI * 144) - 1)).toBeLessThan(0.02);
    expect(Math.abs(areas[1] / (Math.PI * 576) - 1)).toBeLessThan(0.02);
  });
});

describe('simplifyContour', () => {
  it('fairs wobble between corners without moving them', () => {
    const wobble: { x: number; y: number }[] = [];
    for (let i = 0; i < 40; i++) wobble.push({ x: i, y: (i % 2) * 0.4 });
    for (let i = 0; i < 40; i++) wobble.push({ x: 40 - (i % 2) * 0.4, y: i });
    for (let i = 0; i < 40; i++) wobble.push({ x: 40 - i, y: 40 - (i % 2) * 0.4 });
    for (let i = 0; i < 40; i++) wobble.push({ x: (i % 2) * 0.4, y: 40 - i });
    const out = simplifyContour(wobble, 0.5, { fairPasses: 3 });
    expect(out.length).toBeLessThanOrEqual(8);
    for (const corner of [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 40 },
      { x: 0, y: 40 },
    ]) {
      expect(Math.min(...out.map((p) => Math.hypot(p.x - corner.x, p.y - corner.y)))).toBeLessThan(
        1,
      );
    }
  });
});

describe('unmixFlatArtwork', () => {
  const art = paint(120, 80, [
    {
      shape: union(
        stroke({ x: 10, y: 10 }, { x: 10, y: 70 }, 9),
        stroke({ x: 10, y: 10 }, { x: 60, y: 70 }, 1.2),
        disc(90, 40, 14),
      ),
      color: INK,
    },
  ]);

  it('finds the inks and not the blends between them', () => {
    const result = unmixFlatArtwork(art, { maxColors: 6 });
    expect(result.palette).toHaveLength(2);
  });

  it('gives a pixel half covered by ink a share near one half', () => {
    const result = unmixFlatArtwork(art, { maxColors: 6 });
    const ink = result.palette.findIndex((c) => c.r < 100);
    // x = 5.5 is the stem's left edge: pixel 5 is half ink.
    const i = 40 * 120 + 5;
    const share = result.share[i] / 255;
    const inkShare = result.indices[i] === ink ? share : 1 - share;
    expect(inkShare).toBeGreaterThan(0.35);
    expect(inkShare).toBeLessThan(0.65);
  });
});

describe('autoDigitizeImage with unmixing', () => {
  const options = {
    targetWidth: 600,
    colors: 4,
    backgroundMode: 'remove' as const,
    segmentation: 'unmix' as const,
  };

  it('keeps a hairline thinner than half a pixel', () => {
    const art = paint(160, 100, [
      {
        shape: union(
          stroke({ x: 20, y: 10 }, { x: 20, y: 90 }, 10),
          stroke({ x: 20, y: 10 }, { x: 140, y: 90 }, 0.45),
        ),
        color: INK,
      },
    ]);
    const result = autoDigitizeImage(art, options);
    expect(result.colors).toHaveLength(1);
    const strokes = result.colors[0].strokes ?? [];
    const longest = Math.max(
      0,
      ...strokes.map((s) =>
        Math.hypot(s.points.at(-1)!.x - s.points[0].x, s.points.at(-1)!.y - s.points[0].y),
      ),
    );
    // The diagonal is about 144 px long; its centreline must span most of it.
    expect(longest).toBeGreaterThan(0.6 * 144 * (600 / 160));
  });

  it('leaves the counters of single-ink letters open', () => {
    const art = paint(200, 80, [
      {
        shape: union(ring(40, 40, 24, 12), ring(100, 40, 24, 12), ring(160, 40, 24, 12)),
        color: INK,
      },
    ]);
    const result = autoDigitizeImage(art, options);
    expect(result.colors).toHaveLength(1);
    expect(result.colors[0].regions).toHaveLength(3);
    expect(result.colors[0].regions.every((r) => r.holes.length === 1)).toBe(true);
  });

  it('marks a line of glyphs as lettering', () => {
    const art = paint(260, 80, [
      {
        shape: union(
          ring(40, 40, 22, 12),
          polygon([
            { x: 80, y: 18 },
            { x: 100, y: 18 },
            { x: 100, y: 62 },
            { x: 80, y: 62 },
          ]),
          ring(150, 40, 22, 12),
          disc(210, 40, 22),
        ),
        color: INK,
      },
    ]);
    const result = autoDigitizeImage(art, options);
    expect(result.textLines).toHaveLength(1);
    expect(result.colors[0].regions.filter((r) => r.role === 'letter')).toHaveLength(4);
  });

  it('separates two touching inks without a gap or a blend colour between them', () => {
    const art = paint(120, 80, [
      { shape: disc(40, 40, 30), color: [200, 40, 40] },
      { shape: disc(80, 40, 30), color: INK },
    ]);
    const result = autoDigitizeImage(art, options);
    expect(result.colors).toHaveLength(2);
    const area = result.colors.reduce(
      (sum, c) => sum + c.regions.reduce((s, r) => s + Math.abs(polygonArea(r.outer)), 0),
      0,
    );
    const scale = 600 / 120;
    const union = coverage(120, 80, (x, y) => disc(40, 40, 30)(x, y) || disc(80, 40, 30)(x, y));
    const expected = union.reduce((s, v) => s + v, 0) * scale * scale;
    expect(Math.abs(area - expected) / expected).toBeLessThan(0.01);
  });

  it('keeps the background white even on paper close to the ink', () => {
    const art = paint(80, 80, [{ shape: disc(40, 40, 25), color: INK }], PAPER);
    const result = autoDigitizeImage(art, options);
    expect(result.colors.map((c) => c.color.r < 128)).toEqual([true]);
  });
});
