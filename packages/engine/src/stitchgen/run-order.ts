import { distance, type Point } from '../geometry/point.js';

/**
 * Pointing each run at where the needle already is.
 *
 * Generators emit runs in a fixed direction: an underlay walks a column from
 * its first point to its last, and the satin over it starts from the first
 * point again. Sewn in that order the needle crosses the whole column with
 * nothing under it, and on anything longer than the trim distance that is a
 * trim, a jump and two loose tails per column. Sewing each pass from the end
 * nearest the needle turns those into a continuous path.
 *
 * Reversing an open run or starting a closed one at a different vertex sews
 * exactly the same stitches, so this never changes how a design looks.
 */

/** Below this gap (0.1 mm units) a run's ends count as the same point. */
const CLOSED_EPSILON = 1;
// Track pass identity without changing the public point-array API.
export const underlayRuns = new WeakSet<readonly Point[]>();
/** What kind of stitching a run is, for the preview's objects view. */
export type RunKind = 'fill' | 'satin' | 'running';
export const runKinds = new WeakMap<readonly Point[], RunKind>();

/** Tags runs with their kind and returns them. */
export function tagRuns<T extends readonly Point[]>(runs: T[], kind: RunKind): T[] {
  for (const run of runs) if (!runKinds.has(run)) runKinds.set(run, kind);
  return runs;
}

export function isClosedRun(run: readonly Point[]): boolean {
  return run.length > 3 && distance(run[0], run[run.length - 1]) <= CLOSED_EPSILON;
}

/** The run, sewn from whichever of its points is nearest to `from`. */
export function orientRun(run: readonly Point[], from: Point): Point[] {
  if (run.length < 2) return run.map((p) => ({ ...p }));

  if (isClosedRun(run)) {
    // A loop can start at any vertex; drop the closing duplicate, rotate, and
    // close it again at the new start.
    const loop = run.slice(0, -1);
    let best = 0;
    let bestDistance = Infinity;
    for (let i = 0; i < loop.length; i++) {
      const d = distance(from, loop[i]);
      if (d < bestDistance) {
        bestDistance = d;
        best = i;
      }
    }
    const rotated = [...loop.slice(best), ...loop.slice(0, best)];
    rotated.push(rotated[0]);
    return rotated.map((p) => ({ ...p }));
  }

  const forward = distance(from, run[0]) <= distance(from, run[run.length - 1]);
  const copy = run.map((p) => ({ ...p }));
  return forward ? copy : copy.reverse();
}

/**
 * Orients every run in turn, each from where the previous one ended. Order is
 * kept: underlay still goes down before the stitching that covers it.
 */
export function orientRunsFrom(runs: readonly (readonly Point[])[], from: Point): Point[][] {
  const out: Point[][] = [];
  let cursor = from;
  for (const run of runs) {
    const oriented = orientRun(run, cursor);
    if (underlayRuns.has(run)) underlayRuns.add(oriented);
    const kind = runKinds.get(run);
    if (kind) runKinds.set(oriented, kind);
    if (oriented.length > 0) cursor = oriented[oriented.length - 1];
    out.push(oriented);
  }
  return out;
}

/**
 * Sews independent items — the separate regions of one layer — nearest first.
 * Each step picks the item with an anchor point closest to the needle, sews
 * it from there, and continues from where that item's last run ended.
 * ponytail: O(n²) over anchors; fine for the hundreds of regions a trace makes.
 */
export function sewNearestFirst<T>(
  items: readonly T[],
  anchors: (item: T) => readonly Point[],
  sew: (item: T, from: Point) => Point[][],
  from: Point,
): Point[][] {
  const remaining = [...items];
  const out: Point[][] = [];
  let cursor = from;
  while (remaining.length > 0) {
    let bestIndex = 0;
    let bestDistance = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      for (const point of anchors(remaining[i])) {
        const d = distance(cursor, point);
        if (d < bestDistance) {
          bestDistance = d;
          bestIndex = i;
        }
      }
    }
    const item = remaining.splice(bestIndex, 1)[0];
    for (const run of orientRunsFrom(sew(item, cursor), cursor)) {
      if (run.length === 0) continue;
      out.push(run);
      cursor = run[run.length - 1];
    }
  }
  return out;
}
