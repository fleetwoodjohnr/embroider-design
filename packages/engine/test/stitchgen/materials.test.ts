import { describe, expect, it } from 'vitest';
import { FABRICS, materialSettings, THREADS } from '../../src/stitchgen/materials.js';
import { MATERIAL_SETTINGS } from '../../src/stitchgen/settings.js';
import { createDesignDocument } from '../../src/document/design-document.js';
import { createImageTraceLayer } from '../../src/document/layer.js';
import { compileDesignDocument } from '../../src/document/compile.js';

describe('materialSettings', () => {
  it('keeps the keys saved projects use exactly as they were', () => {
    for (const key of Object.keys(MATERIAL_SETTINGS) as (keyof typeof MATERIAL_SETTINGS)[]) {
      expect(materialSettings(key)).toEqual(MATERIAL_SETTINGS[key]);
    }
  });

  it('gives every fabric a recipe in both thread weights', () => {
    for (const fabric of Object.keys(FABRICS)) {
      const forty = materialSettings(`${fabric}-40`);
      const sixty = materialSettings(`${fabric}-60`);
      // Finer thread: closer rows, narrower satin.
      expect(sixty.satinDensity!).toBeLessThan(forty.satinDensity!);
      expect(sixty.minSatinWidth!).toBeLessThan(forty.minSatinWidth!);
    }
    expect(Object.keys(FABRICS)).toHaveLength(10);
    expect(THREADS[60].widthMm).toBeLessThan(THREADS[40].widthMm);
  });

  it('asks more of pile and stretch than of a stable woven', () => {
    const woven = materialSettings('woven-cotton-40');
    const towel = materialSettings('towel-40');
    const knit = materialSettings('knit-40');
    expect(towel.minSatinWidth!).toBeGreaterThan(woven.minSatinWidth!);
    expect(knit.pullCompensation!).toBeGreaterThan(woven.pullCompensation!);
  });
});

describe('resizing', () => {
  /** A 0.6 mm wide, 20 mm long bar. */
  const bar = {
    outer: [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 6 },
      { x: 0, y: 6 },
    ],
    holes: [],
  };
  const compileAt = (scale: number) =>
    compileDesignDocument({
      ...createDesignDocument(),
      layers: [
        {
          ...createImageTraceLayer([bar], { name: 'Bar' }),
          adaptive: true,
          transform: { a: scale, b: 0, c: 0, d: scale, e: 0, f: 0 },
        },
      ],
    });

  it('re-plans the stitches for the new size instead of scaling them', () => {
    const small = compileAt(1);
    const large = compileAt(3);
    expect(small.layers[0].types).toEqual(['bean']);
    expect(large.layers[0].types).toEqual(['satin']);
  });
});
