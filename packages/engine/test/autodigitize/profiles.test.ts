import { describe, expect, it } from 'vitest';
import { createRgbaImage, setPixel } from '../../src/autodigitize/image-data.js';
import {
  analyzeImageForTrace,
  imageBackgroundConfidence,
  recommendTraceColors,
  resolveTraceProfile,
  trimImageBackground,
} from '../../src/autodigitize/profiles.js';
import { cropSheetSelection } from '../../src/autodigitize/sheet.js';

function artworkOnPage(): ReturnType<typeof createRgbaImage> {
  const image = createRgbaImage(80, 60, [250, 247, 240]);
  for (let y = 18; y < 42; y++) {
    for (let x = 25; x < 55; x++) setPixel(image, x, y, [25, 110, 98]);
  }
  return image;
}

describe('image trace profiles', () => {
  it('uses conservative stitch-ready defaults and exposes a higher-detail alternative', () => {
    const clear = resolveTraceProfile('stitch-ready', 'design');
    const detailed = resolveTraceProfile('maximum-detail', 'design');
    expect(clear.maxColors).toBe(6);
    expect(clear.mergeSimilar).toBe(true);
    expect(detailed.maxColors).toBe(12);
    expect(detailed.maxDimension).toBeGreaterThan(clear.maxDimension);
    expect(detailed.minRegionAreaMm2).toBeLessThan(clear.minRegionAreaMm2);
  });

  it('confidently removes and trims a consistent page around artwork', () => {
    const image = artworkOnPage();
    expect(imageBackgroundConfidence(image)).toBeGreaterThanOrEqual(0.75);
    const trimmed = trimImageBackground(image);
    expect(trimmed.sourceBox.minX).toBeGreaterThan(0);
    expect(trimmed.sourceBox.minY).toBeGreaterThan(0);
    expect(trimmed.image.width).toBeLessThan(image.width);
    expect(trimmed.image.height).toBeLessThan(image.height);
    const advice = analyzeImageForTrace(image);
    expect(advice.trimBackground).toBe(true);
    expect(advice.warnings).not.toContain(
      'The background was kept because it could not be identified confidently.',
    );
  });

  it('treats alpha as authoritative and never exceeds the selected thread budget', () => {
    const image = createRgbaImage(40, 40);
    for (let y = 10; y < 30; y++) {
      for (let x = 10; x < 30; x++) setPixel(image, x, y, [220, 80, 90], 255);
    }
    expect(imageBackgroundConfidence(image)).toBe(1);
    expect(recommendTraceColors(image, 'stitch-ready', 'library-icon')).toBeLessThanOrEqual(5);
    expect(recommendTraceColors(image, 'maximum-detail', 'library-icon')).toBeLessThanOrEqual(8);
  });

  it('recognises a uniform blank page instead of tracing it as a solid rectangle', () => {
    const blank = createRgbaImage(120, 80, [255, 255, 255]);
    const advice = analyzeImageForTrace(blank);
    expect(advice.backgroundConfidence).toBeGreaterThanOrEqual(0.95);
    expect(advice.trimBackground).toBe(true);
  });
});

describe('manual sheet selections', () => {
  it('crops the original pixels with a page-coloured safety margin', () => {
    const image = artworkOnPage();
    const crop = cropSheetSelection(image, { minX: 25, minY: 18, maxX: 55, maxY: 42 });
    expect(crop.width).toBe(36);
    expect(crop.height).toBe(30);
    expect([...crop.data.slice(0, 3)]).toEqual([250, 247, 240]);
    const middle = ((crop.height >> 1) * crop.width + (crop.width >> 1)) * 4;
    expect([...crop.data.slice(middle, middle + 3)]).toEqual([25, 110, 98]);
  });
});
