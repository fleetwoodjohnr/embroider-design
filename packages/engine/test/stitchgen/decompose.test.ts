import { describe, expect, it } from 'vitest';
import { decomposeMixedRegion } from '../../src/stitchgen/decompose.js';
import { generateCenterlineStroke, generateRegionStitches } from '../../src/stitchgen/region.js';
import { DEFAULT_STITCH_SETTINGS } from '../../src/stitchgen/settings.js';
import { createDesignDocument } from '../../src/document/design-document.js';
import { createImageTraceLayer } from '../../src/document/layer.js';
import { compileDesignDocument } from '../../src/document/compile.js';

const settings = DEFAULT_STITCH_SETTINGS;

/** A 30 × 40 mm body with a 5 mm wide, 30 mm long arm on its right. */
const mug = [
  { x: 0, y: 0 },
  { x: 300, y: 0 },
  { x: 300, y: 175 },
  { x: 600, y: 175 },
  { x: 600, y: 225 },
  { x: 300, y: 225 },
  { x: 300, y: 400 },
  { x: 0, y: 400 },
];

describe('decomposeMixedRegion', () => {
  it('fills the body and sews the arm as a satin column along it', () => {
    const plan = decomposeMixedRegion([mug], settings);
    expect(plan).not.toBeNull();
    expect(plan!.fills).toHaveLength(1);
    expect(plan!.limbs).toHaveLength(1);
    const [limb] = plan!.limbs;
    const xs = limb.center.map((p) => p.x);
    // Runs the length of the arm, a little way into the body for the seam.
    expect(Math.min(...xs)).toBeLessThan(310);
    expect(Math.max(...xs)).toBeGreaterThan(570);
    // Along the arm, so its rungs cross it.
    for (const p of limb.center) expect(Math.abs(p.y - 200)).toBeLessThan(8);
    const widths = [...limb.halfWidths].sort((a, b) => a - b);
    expect(widths[widths.length >> 1] * 2).toBeGreaterThan(40);
  });

  it('leaves a plain broad shape alone', () => {
    const square = [
      { x: 0, y: 0 },
      { x: 400, y: 0 },
      { x: 400, y: 400 },
      { x: 0, y: 400 },
    ];
    expect(decomposeMixedRegion([square], settings)).toBeNull();
  });

  it('says so in the reason the user sees', () => {
    const result = generateRegionStitches([mug], settings);
    expect(result.type).toBe('fill');
    expect(result.reason).toContain('satin');
  });
});

describe('generateCenterlineStroke', () => {
  const line = [
    { x: 0, y: 0 },
    { x: 200, y: 0 },
  ];
  it('chooses by the drawn width', () => {
    expect(generateCenterlineStroke(line, 1.5, settings).type).toBe('running');
    expect(generateCenterlineStroke(line, 5, settings).type).toBe('bean');
    expect(generateCenterlineStroke(line, 20, settings).type).toBe('satin');
  });

  it('is sewn from an image layer, scaled with it', () => {
    const layer = {
      ...createImageTraceLayer([], { name: 'Hairlines' }),
      strokes: [{ points: line, width: 5 }],
    };
    const result = compileDesignDocument({ ...createDesignDocument(), layers: [layer] });
    expect(result.layers[0].types).toEqual(['bean']);
    expect(result.pattern.stitches.length).toBeGreaterThan(10);
    const scaled = compileDesignDocument({
      ...createDesignDocument(),
      layers: [{ ...layer, transform: { a: 4, b: 0, c: 0, d: 4, e: 0, f: 0 } }],
    });
    expect(scaled.layers[0].types).toEqual(['satin']);
  });
});
