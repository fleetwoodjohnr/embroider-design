import {
  polygonArea,
  pointInPolygon,
  polygonCentroid,
  boundingBoxOfMany,
} from '../geometry/path.js';
import { simplifyPolygon } from '../geometry/simplify.js';
import type { Point } from '../geometry/point.js';
import type { RingRegion } from '../geometry/regions.js';

function hull(points: Point[]) {
  const sorted = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  function chain(list: Point[]) {
    const result: Point[] = [];
    for (const p of list) {
      while (result.length >= 2) {
        const a = result[result.length - 2],
          b = result[result.length - 1];
        if ((b.x - a.x) * (p.y - a.y) > (b.y - a.y) * (p.x - a.x)) break;
        result.pop();
      }
      result.push(p);
    }
    return result.slice(0, -1);
  }
  return [...chain(sorted), ...chain(sorted.reverse())];
}

/** Recover radial polygon partitions whose opposite colours touch at a single
 * junction. Require evidence throughout every proposed sector and retain
 * independent accents, counters and shapes outside the polygon. */
export function recoverFacets(groups: RingRegion[][]): RingRegion[][] {
  const entries = groups
    .flatMap((regions, index) => regions.map((r) => ({ index, r, area: polygonArea(r.outer) })))
    .sort((a, b) => b.area - a.area);
  if (entries.length < 2 || entries.length > 200) return groups;
  const dominant = entries.filter((e) => e.area >= entries[0].area * 0.26);
  if (dominant.length < 2 || dominant.length > 10 || dominant.some((e) => e.r.holes.length))
    return groups;
  const points = dominant.flatMap((e) => e.r.outer);
  const b = boundingBoxOfMany([points]);
  if (!b) return groups;
  const scale = Math.min(b.maxX - b.minX, b.maxY - b.minY);
  const corners = simplifyPolygon(hull(points), scale * 0.075);
  if (corners.length < 3 || corners.length > 10) return groups;
  const area = polygonArea(corners);
  if (Math.abs(dominant.reduce((s, e) => s + e.area, 0) - area) > area * 0.12) return groups;
  const center = polygonCentroid(corners);
  const labels: number[] = [];
  const sectors = corners.map((a, i) => [a, corners[(i + 1) % corners.length], center]);
  for (const [a, c] of sectors) {
    const votes = groups.map(() => 0);
    let samples = 0;
    for (let i = 1; i < 12; i++)
      for (let j = 1; j < 12 - i; j++) {
        const p = {
          x: center.x + ((a.x - center.x) * i + (c.x - center.x) * j) / 12,
          y: center.y + ((a.y - center.y) * i + (c.y - center.y) * j) / 12,
        };
        samples++;
        const hit = dominant.find((e) => pointInPolygon(p, e.r.outer));
        if (hit) votes[hit.index]++;
      }
    const winner = votes.indexOf(Math.max(...votes));
    if (votes[winner] < samples * 0.85) return groups;
    labels.push(winner);
  }
  if (
    labels.some((v, i) => v === labels[(i + 1) % labels.length]) ||
    dominant.some((e) => !labels.includes(e.index))
  )
    return groups;
  const replaced = new Set(dominant.map((e) => e.r));
  for (const entry of entries) {
    if (replaced.has(entry.r) || !pointInPolygon(polygonCentroid(entry.r.outer), corners)) continue;
    if (!labels.includes(entry.index) || entry.area > area * 0.015 || entry.r.holes.length)
      return groups;
    replaced.add(entry.r);
  }
  return groups.map((regions, index) => [
    ...sectors.filter((_, i) => labels[i] === index).map((outer) => ({ outer, holes: [] })),
    ...regions.filter((r) => !replaced.has(r)),
  ]);
}
