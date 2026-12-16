import { describe, expect, it } from 'vitest';
import { assessStitchability, autoDigitizeImage } from '../../src/autodigitize/index.js';
import { INK, paint, polygon, ring, union } from '../fixtures/artwork.js';

/** Four glyph-like shapes on a baseline: two rings, a bar and a ring. */
const word = paint(320, 90, [
  {
    shape: union(
      ring(40, 45, 26, 18),
      polygon([
        { x: 90, y: 19 },
        { x: 98, y: 19 },
        { x: 98, y: 71 },
        { x: 90, y: 71 },
      ]),
      ring(150, 45, 26, 18),
      ring(230, 45, 26, 18),
    ),
    color: INK,
  },
]);

function traceAt(mm: number) {
  return autoDigitizeImage(word, {
    targetWidth: mm * 10,
    colors: 2,
    backgroundMode: 'remove',
    trimBackground: true,
    segmentation: 'unmix',
  });
}

describe('assessStitchability', () => {
  it('asks for a larger size when lettering is too small to read', () => {
    const report = assessStitchability(traceAt(15));
    expect(report.capHeightMm).toBeGreaterThan(2.5);
    expect(report.capHeightMm).toBeLessThan(3.5);
    expect(report.recommendedWidthMm).toBeGreaterThan(15);
    expect(report.issues.join(' ')).toMatch(/Lettering is .* mm tall/);
  });

  it('is content at a size where everything sews', () => {
    const report = assessStitchability(traceAt(80));
    expect(report.recommendedWidthMm).toBeLessThanOrEqual(80);
    expect(report.issues.join(' ')).not.toMatch(/Lettering/);
  });

  it('recommends about the same size whatever size it was measured at', () => {
    const a = assessStitchability(traceAt(15)).recommendedWidthMm;
    const b = assessStitchability(traceAt(40)).recommendedWidthMm;
    expect(Math.abs(a - b)).toBeLessThanOrEqual(5);
  });

  it('allows finer work in 60 wt', () => {
    const trace = traceAt(15);
    expect(assessStitchability(trace, 'woven-cotton-60').recommendedWidthMm).toBeLessThan(
      assessStitchability(trace, 'woven-cotton-40').recommendedWidthMm,
    );
  });
});

describe('assessStitchability on artwork that is not lettering', () => {
  const square = (x0: number, y0: number, size: number) => [
    { x: x0, y: y0 },
    { x: x0 + size, y: y0 },
    { x: x0 + size, y: y0 + size },
    { x: x0, y: y0 + size },
  ];

  it('is not set by a thin rim or a speck of a hole', () => {
    // A 40 mm block with a 0.1 mm hole of tracing noise, framed by a hairline
    // rim of blend colour: a large box, next to no thread.
    const block = { outer: square(20, 20, 400), holes: [square(200, 200, 1)] };
    const rim = { outer: square(10, 10, 420), holes: [square(11, 11, 418)] };
    const report = assessStitchability({
      width: 440,
      colors: [{ regions: [block] }, { regions: [rim] }] as never,
    });
    expect(report.recommendedWidthMm).toBeLessThanOrEqual(44);
  });
});
