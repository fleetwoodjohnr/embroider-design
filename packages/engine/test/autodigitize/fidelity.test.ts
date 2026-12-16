import { describe, expect, it } from 'vitest';
import {
  compileDesignDocument,
  createDesignDocument,
  digitizeArtwork,
  layersFromTrace,
} from '../../src/index.js';
import { pointInPolygonWithHoles } from '../../src/geometry/path.js';
import { INK, disc, paint, polygon, ring, stroke, union, type Shape } from '../fixtures/artwork.js';

/**
 * A high-contrast serif monogram in the manner of an equestrian logo, built
 * from primitives so the test owns every pixel: thick stems, hairline
 * crossbars and serifs, a counter, and a line of small capitals beneath.
 */
function monogram(): { shape: Shape; width: number; height: number } {
  const width = 360;
  const height = 300;
  const serif = (x: number, y: number) => stroke({ x: x - 16, y }, { x: x + 16, y }, 3);
  // An N: two hairline uprights and a heavy diagonal.
  const n = union(
    stroke({ x: 60, y: 40 }, { x: 60, y: 180 }, 4),
    stroke({ x: 150, y: 40 }, { x: 150, y: 180 }, 4),
    polygon([
      { x: 52, y: 40 },
      { x: 80, y: 40 },
      { x: 158, y: 180 },
      { x: 130, y: 180 },
    ]),
    serif(60, 40),
    serif(60, 180),
    serif(150, 40),
  );
  // An F: a heavy stem, hairline arms with a terminal serif.
  const f = union(
    stroke({ x: 220, y: 40 }, { x: 220, y: 180 }, 22),
    stroke({ x: 210, y: 42 }, { x: 310, y: 42 }, 4),
    stroke({ x: 210, y: 105 }, { x: 280, y: 105 }, 4),
    stroke({ x: 308, y: 42 }, { x: 308, y: 62 }, 4),
    serif(220, 180),
  );
  // A ring with a counter, and a line of five small capitals.
  const o = ring(180, 255, 20, 12);
  const letters = [40, 80, 120, 240, 280].map((x) =>
    union(
      stroke({ x, y: 230 }, { x, y: 280 }, 6),
      stroke({ x: x - 10, y: 230 }, { x: x + 10, y: 230 }, 5),
    ),
  );
  return { shape: union(n, f, o, ...letters, disc(320, 270, 6)), width, height };
}

const SIZES = [10, 15, 20, 25, 30, 40, 60, 100];
const art = monogram();
const image = paint(art.width, art.height, [{ shape: art.shape, color: INK }]);

describe('digitizing a serif monogram from 10 to 100 mm', () => {
  for (const widthMm of SIZES) {
    it(`keeps the artwork, or says why not, at ${widthMm} mm`, () => {
      const { result, stitchability } = digitizeArtwork(image, {
        preset: 'auto',
        profile: 'balanced',
        widthMm,
        autoColors: true,
        colors: 2,
        backgroundMode: 'auto',
      });
      expect(result.segmentation).toBe('unmix');
      expect(result.colors).toHaveLength(1);
      const regions = result.colors[0].regions;
      // The trace is cropped to the artwork and scaled to the requested width.
      const box = result.trimmedSourceBox;
      const scale = result.width / (box.maxX - box.minX);

      // Geometry: intersection over union with the artwork, sampled on a grid.
      let both = 0;
      let either = 0;
      for (let y = 0.5; y < art.height; y += 1)
        for (let x = 0.5; x < art.width; x += 1) {
          const a = art.shape(x, y);
          const p = { x: (x - box.minX) * scale, y: (y - box.minY) * scale };
          const b = regions.some((r) => pointInPolygonWithHoles(p, r.outer, r.holes));
          if (a && b) both++;
          if (a || b) either++;
        }
      expect(both / either).toBeGreaterThan(0.9);

      // Components: N, F, the ring, five capitals and the dot.
      expect(regions.length).toBeGreaterThanOrEqual(9);
      // The ring's counter stays open.
      expect(regions.some((r) => r.holes.length > 0)).toBe(true);
      // The capitals are recognised as lettering.
      expect(regions.filter((r) => r.role === 'letter').length).toBeGreaterThanOrEqual(3);

      // Stitches: every object sews something, and the thread covers the art
      // wherever the art is wider than the thread.
      const layers = layersFromTrace(result, { name: 'Monogram', adaptive: true });
      const compiled = compileDesignDocument({ ...createDesignDocument(), layers });
      expect(compiled.quality.emptyLayers).toBe(0);
      if (process.env.FIDELITY_LOG)
        console.log(
          JSON.stringify({
            widthMm,
            iou: +(both / either).toFixed(3),
            regions: regions.length,
            letters: regions.filter((r) => r.role === 'letter').length,
            stitches: compiled.totalStitches,
            trims: compiled.quality.trims,
            covered: +(1 - (compiled.quality.coverage?.uncovered ?? 1)).toFixed(3),
            recommended: stitchability.recommendedWidthMm,
            minimum: stitchability.minimumWidthMm,
          }),
        );
      if (widthMm >= 40) expect(compiled.quality.coverage?.uncovered ?? 1).toBeLessThan(0.1);

      // Size advice: small sizes are flagged, with a size that would work.
      if (widthMm <= 15) {
        expect(stitchability.issues.length).toBeGreaterThan(0);
        expect(stitchability.recommendedWidthMm).toBeGreaterThan(widthMm);
      }
      expect(stitchability.minimumWidthMm).toBeLessThanOrEqual(stitchability.recommendedWidthMm);
    }, 30_000); // Traces, plans, compiles and measures: seconds on a slow runner.
  }
});
