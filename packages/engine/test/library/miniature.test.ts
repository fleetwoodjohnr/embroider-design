import { it, expect } from 'vitest';
import { instantiateShape, shapeById } from '../../src/library/index.js';
import { compileDesignDocument, createDesignDocument } from '../../src/document/index.js';
import { MATERIAL_SETTINGS } from '../../src/stitchgen/settings.js';
import { getFormat, writePattern } from '../../src/formats/format-registry.js';
const shape = shapeById('laine-more-seasonal-minis-spring-kite')!;
it.each([10, 15, 20, 25, 30, 40, 60])('replans the stock kite at %d mm', (mm) => {
  const layers = instantiateShape(shape, { x: 0, y: 0, width: mm * 10, height: mm * 10 });
  for (const settings of Object.values(MATERIAL_SETTINGS)) {
    const r = compileDesignDocument({
      ...createDesignDocument(),
      layers: layers.map((l) => ({ ...l, settings })),
    });
    expect(r.colorBlocks).toBe(3);
    expect(r.quality.emptyLayers).toBe(0);
    expect(r.quality.longStitches).toBe(0);
    if (mm >= 20 && mm <= 40) {
      // The panels are sharp triangles. Until 0.8.5 their inset failed and
      // they sewed with no underlay; now each gets an edge run and a zigzag,
      // two more jumps a panel, all inside it and under its fill.
      expect(r.quality.jumps).toBeLessThanOrEqual(21);
      expect(
        r.layers
          .slice(0, 2)
          .flatMap((l) => l.types)
          .filter((t) => t === 'fill').length,
      ).toBeGreaterThanOrEqual(4);
    }
  }
});
it('keeps the miniature extent and block order through six writers', () => {
  const layers = instantiateShape(shape, { x: 0, y: 0, width: 200, height: 200 });
  const { pattern } = compileDesignDocument({ ...createDesignDocument(), layers });
  for (const format of ['pes', 'dst', 'exp', 'jef', 'vp3', 'xxx'] as const) {
    const read = getFormat(format).read(writePattern(pattern, format));
    expect(read.getColorBlockCount(), format).toBe(3);
    for (const key of ['width', 'height'] as const)
      expect(
        Math.abs(read.getBounds()[key] - pattern.getBounds()[key]),
        format,
      ).toBeLessThanOrEqual(2);
  }
});
