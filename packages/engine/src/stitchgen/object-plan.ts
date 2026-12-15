import { polygonArea, polylineLength, boundingBoxOfMany } from '../geometry/path.js';
import type { RingRegion } from '../geometry/regions.js';
import type { PartialStitchSettings, StitchType } from './settings.js';
import { simplifyPolygon } from '../geometry/simplify.js';

/** Below this length-to-width ratio an outline has no direction for fill rows to follow. */
const COMPACT_ELONGATION = 1.5;

/** Measurements are taken after placement so edits and resizing change the recipe. */
export interface EmbroideryObject {
  role: 'panel' | 'stroke' | 'accent' | 'area' | 'letter';
  region: RingRegion;
  stitchType: StitchType;
  settings: PartialStitchSettings;
  minimumWidthMm: number;
}
export function planObject(region: RingRegion, letter = false): EmbroideryObject {
  const { outer, holes } = region;
  const area = polygonArea(outer) - holes.reduce((sum, h) => sum + polygonArea(h), 0);
  const perimeter = polylineLength(outer, true);
  const width = (2 * area) / Math.max(1, perimeter);
  const compactness = (4 * Math.PI * area) / Math.max(1, perimeter * perimeter);
  const box = boundingBoxOfMany([outer]);
  const span = box ? Math.max(box.maxX - box.minX, box.maxY - box.minY) : 0;
  const corners = simplifyPolygon(outer, Math.min(2, span * 0.035));
  const panel =
    !holes.length &&
    corners.length >= 3 &&
    corners.length <= 5 &&
    compactness > 0.37 &&
    Math.abs(polygonArea(corners) - area) < 0.08 * area;
  const role = letter
    ? 'letter'
    : span < 8
      ? 'accent'
      : panel
        ? 'panel'
        : compactness < 0.3
          ? 'stroke'
          : 'area';
  let xx = 0,
    xy = 0,
    yy = 0;
  // Length-weighted boundary covariance is independent of contour sampling density.
  let x = 0,
    y = 0;
  for (let i = 0; i < outer.length; i++) {
    const a = outer[i],
      b = outer[(i + 1) % outer.length],
      w = Math.hypot(b.x - a.x, b.y - a.y) / Math.max(perimeter, 1);
    x += (w * (a.x + b.x)) / 2;
    y += (w * (a.y + b.y)) / 2;
    xx += (w * (a.x * a.x + a.x * b.x + b.x * b.x)) / 3;
    yy += (w * (a.y * a.y + a.y * b.y + b.y * b.y)) / 3;
    xy += (w * (2 * a.x * a.y + a.x * b.y + b.x * a.y + 2 * b.x * b.y)) / 6;
  }
  const cxx = xx - x * x;
  const cyy = yy - y * y;
  const cxy = xy - x * y;
  const angle = (Math.atan2(2 * cxy, cxx - cyy) * 90) / Math.PI;
  // Square root of the eigenvalue ratio: how much longer than wide the
  // outline is. A near-round shape has no axis worth following; its PCA angle
  // is noise, and a diagonal reads better than whatever the noise picked.
  const spread = Math.hypot((cxx - cyy) / 2, cxy);
  const major = (cxx + cyy) / 2 + spread;
  const minor = Math.max(1e-9, (cxx + cyy) / 2 - spread);
  const elongation = Math.sqrt(major / minor);
  // Short, lobed solids lose their tips when the medial axis is pruned.
  // Scan across the major axis so the end rows reach both lobes.
  const lobed =
    role === 'area' && !holes.length && compactness < 0.58 && width >= 6 && span / width < 7;
  const settings: PartialStitchSettings = {
    fillAngle: lobed ? angle + 90 : elongation < COMPACT_ELONGATION ? 45 : angle,
  };
  if (width < 9 && !holes.length) settings.underlay = { type: 'none' };
  if (width < 12) settings.pullCompensation = Math.max(0, width * 0.12);
  return {
    role,
    region,
    stitchType: lobed || (role === 'panel' && width >= 7) ? 'fill' : 'auto',
    settings,
    minimumWidthMm: role === 'stroke' ? 0.3 : 0.8,
  };
}
