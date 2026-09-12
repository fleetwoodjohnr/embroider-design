import { shapeToRings } from '../../document/shapes.js';
import { hollowRings, mergeOverlappingRings, tryBooleanRings } from '../../geometry/boolean.js';
import type { Point } from '../../geometry/point.js';
import { pathFromData } from '../path-data.js';
import type { CategoryId, LibraryPart, LibraryShape } from '../types.js';
import { CHARCOAL, DETAIL_SOFT, INK, INK_SOFT, OUTLINE, OUTLINE_COOL } from './palette.js';

/** Categories whose art is sold as a motif rather than as a drafting primitive. */
export const BOUTIQUE_ICON_CATEGORIES: ReadonlySet<CategoryId> = new Set([
  'halloween',
  'christmas',
  'valentine',
  'wedding',
  'easter',
  'thanksgiving',
  'patriotic',
  'birthday',
  'summer',
  'school',
  'pets',
  'nautical',
  'nature',
  'jewish',
]);

const HAND_KEYLINED: ReadonlySet<CategoryId> = new Set(['thanksgiving', 'pets']);
const COOL_KEYLINE: ReadonlySet<CategoryId> = new Set([
  'patriotic',
  'school',
  'nautical',
  'jewish',
]);

function pathForRings(rings: readonly (readonly Point[])[]): string {
  const n = (value: number): string => String(Number(value.toFixed(2)));
  return rings
    .filter((ring) => ring.length >= 3)
    .map((ring) => `M ${ring.map((point) => `${n(point.x)} ${n(point.y)}`).join(' L ')} Z`)
    .join(' ');
}

/**
 * Builds a slim, inward-only contour from the completed silhouette.
 *
 * Older catalogue art had strong colour and shading but no common finish, so
 * thumbnails from adjacent collections looked unrelated. This finishing pass
 * gives every motif the same clean illustrated edge while preserving its IDs,
 * category, colour order, holes, and authored internal detail. It runs once
 * while the catalogue module loads and produces ordinary path data; placed
 * icons do not pay for geometry work.
 */
function silhouetteKeyline(shape: LibraryShape): string {
  let silhouette: Point[][] = [];
  for (const part of shape.parts) {
    const rings = mergeOverlappingRings(shapeToRings(pathFromData(part.d)));
    if (rings.length === 0) continue;
    if (silhouette.length === 0) {
      silhouette = rings;
      continue;
    }
    const union = tryBooleanRings(silhouette, rings, 'union');
    if (!union.failed) silhouette = union.rings;
  }
  return pathForRings(hollowRings(silhouette, 1.8));
}

function softenLegacyInk(part: LibraryPart): LibraryPart {
  if (part.color === INK) return { ...part, color: CHARCOAL };
  if (part.color === INK_SOFT) return { ...part, color: DETAIL_SOFT };
  return part;
}

export function applyBoutiqueFinish(shape: LibraryShape): LibraryShape {
  if (!BOUTIQUE_ICON_CATEGORIES.has(shape.category)) return shape;

  const keywords = [...new Set([...(shape.keywords ?? []), 'boutique', 'stitch-ready'])];
  if (HAND_KEYLINED.has(shape.category)) return { ...shape, keywords };

  const keyline = silhouetteKeyline(shape);
  if (!keyline) return { ...shape, keywords };
  return {
    ...shape,
    keywords,
    parts: [
      ...shape.parts.map(softenLegacyInk),
      {
        name: 'Keyline',
        d: keyline,
        color: COOL_KEYLINE.has(shape.category) ? OUTLINE_COOL : OUTLINE,
      },
    ],
  };
}
