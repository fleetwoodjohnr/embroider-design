import { expect, it } from 'vitest';
import {
  createRgbaImage,
  setPixel,
  autoDigitizeImage,
  recoverFacets,
} from '../../src/autodigitize/index.js';
import { planObject } from '../../src/stitchgen/object-plan.js';

it('protects detached dots and warns about physical size', () => {
  const image = createRgbaImage(600, 200, [255, 255, 255]);
  for (let y = 0; y < 200; y++)
    for (let x = 0; x < 600; x++)
      if (
        (x >= 30 && x < 48 && ((y >= 60 && y < 186) || (y >= 20 && y < 38))) ||
        (x >= 100 && x < 580 && y >= 60 && y < 186)
      )
        setPixel(image, x, y, [0, 0, 0]);
  const result = autoDigitizeImage(image, {
    targetWidth: 200,
    colors: 2,
    trimBackground: true,
    backgroundMode: 'auto',
    minRegionAreaMm2: 0.5,
    preserveFeatures: true,
  });
  expect(result.colors[0].regions).toHaveLength(3);
  expect(result.warnings.join(' ')).toContain('dots');
});
it('recovers shared corners across alternating radial panels', () => {
  const center = { x: 50, y: 50 };
  const points = Array.from({ length: 6 }, (_, i) => ({
    x: 50 + 50 * Math.cos((i * Math.PI) / 3),
    y: 50 + 50 * Math.sin((i * Math.PI) / 3),
  }));
  const regions = points.map((a, i) => ({ outer: [a, points[(i + 1) % 6], center], holes: [] }));
  const groups = [regions.filter((_, i) => i % 2 === 0), regions.filter((_, i) => i % 2 === 1)];
  const result = recoverFacets(groups);
  expect(result).not.toBe(groups);
  expect(result.flat()).toHaveLength(6);
  expect(result.flat().every((r) => planObject(r).stitchType === 'fill')).toBe(true);
});
