import { describe, expect, it } from 'vitest';
import { offsetPolygonSafe } from '../../src/geometry/offset.js';
import { distanceToPolyline, pointInPolygon, polygonArea } from '../../src/geometry/path.js';
import type { Point } from '../../src/geometry/point.js';

const outsideBy = (ring: readonly Point[], original: readonly Point[], slack: number) =>
  ring.some((p) => !pointInPolygon(p, original) && distanceToPolyline(p, original, true) > slack);

describe('offsetPolygonSafe', () => {
  it('insets a sharp triangle instead of giving up on it', () => {
    // 30° apex: a bevel there lands outside the triangle and was pruned away.
    const triangle: Point[] = [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 100, y: 373 },
    ];
    const inset = offsetPolygonSafe(triangle, -5);
    expect(inset.length).toBe(3);
    expect(outsideBy(inset, triangle, 0.5)).toBe(false);
  });

  it('grows a snowflake without bridging its notches', () => {
    // The fine snowflake's keyline: long arms with sharp notches between.
    const flake: Point[] = [
      { x: 40, y: 150 },
      { x: 241, y: 227 },
      { x: 219, y: 159 },
      { x: 266, y: 212 },
      { x: 300, y: 0 },
      { x: 334, y: 212 },
      { x: 381, y: 159 },
      { x: 359, y: 227 },
      { x: 560, y: 150 },
      { x: 393, y: 285 },
      { x: 463, y: 300 },
      { x: 393, y: 315 },
      { x: 560, y: 450 },
      { x: 359, y: 373 },
      { x: 381, y: 441 },
      { x: 334, y: 388 },
      { x: 300, y: 600 },
      { x: 266, y: 388 },
      { x: 219, y: 441 },
      { x: 241, y: 373 },
      { x: 40, y: 450 },
      { x: 207, y: 315 },
      { x: 138, y: 300 },
      { x: 207, y: 285 },
    ];
    const grown = offsetPolygonSafe(flake, 2);
    // A 0.2 mm outset adds a sliver; bridging the notches nearly doubled it.
    expect(polygonArea(grown) / polygonArea(flake)).toBeLessThan(1.1);
  });
});
