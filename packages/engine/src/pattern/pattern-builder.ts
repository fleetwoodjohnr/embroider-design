import { distance, type Point } from '../geometry/point.js';
import { EmbPattern } from './emb-pattern.js';
import { StitchCommand } from './stitch.js';
import type { ThreadColor } from './thread.js';
import { mmToUnits } from './units.js';

/**
 * Small helpers shared by every stitch generator, so that "travel to the next
 * region" and "start a new colour" are decided in one place rather than
 * re-invented in each algorithm.
 */

/**
 * Jumps longer than this get a trim first. 5 mm is a reasonable middle ground:
 * short enough that trailing threads stay off the finished piece, long enough
 * that a dense fill's row-to-row travel does not trigger constant trims (which
 * slow the machine down badly and leave a tail to clip on every one).
 */
export const DEFAULT_AUTO_TRIM_UNITS = mmToUnits(5);

/**
 * Each lock stitch, 0.7 mm: long enough to grip the fabric, short enough to
 * disappear under the run it anchors.
 */
export const TIE_LENGTH_UNITS = mmToUnits(0.7);

export interface TravelOptions {
  /**
   * Lock the thread with tiny back-and-forth stitches wherever it is cut: a
   * tie-off before each trim and colour change, a tie-in where sewing resumes.
   * Without them a trimmed end can pull out and the start of a run unravel.
   * Off by default so hand-built patterns (and the format goldens) stay exact.
   */
  tie?: boolean;
  /** Move without sewing. Default `true`. */
  jump?: boolean;
  /** `'auto'` trims when the gap exceeds `autoTrimDistance`. Default `'auto'`. */
  trimBefore?: boolean | 'auto';
  /** Gap in units above which `'auto'` trims. Default `DEFAULT_AUTO_TRIM_UNITS`. */
  autoTrimDistance?: number;
}

/** Whether the thread is cut at the needle: nothing sewn yet, or a trim or colour change since. */
function threadIsCut(pattern: EmbPattern): boolean {
  for (let i = pattern.stitches.length - 1; i >= 0; i--) {
    const command = pattern.stitches[i].command;
    if (command === StitchCommand.STITCH || command === StitchCommand.SEQUIN) return false;
    if (command === StitchCommand.TRIM || command === StitchCommand.COLOR_CHANGE) return true;
  }
  return true;
}

/** Two lock stitches from `at` toward `toward`, ending back at `at`. */
function lockStitches(pattern: EmbPattern, at: Point, toward: Point): void {
  const gap = distance(at, toward);
  // Too short to know which way the run goes; a lock in a random direction
  // would poke out of the shape.
  if (gap < mmToUnits(0.2)) return;
  const reach = Math.min(TIE_LENGTH_UNITS, gap * 0.9) / gap;
  const step = { x: at.x + (toward.x - at.x) * reach, y: at.y + (toward.y - at.y) * reach };
  pattern.stitchToPoint(step);
  pattern.stitchToPoint(at);
  pattern.stitchToPoint(step);
  pattern.stitchToPoint(at);
}

/** Locks the thread back along the last sewn stitch, if the needle is mid-run. */
export function tieOff(pattern: EmbPattern): void {
  const stitches = pattern.stitches;
  const last = stitches[stitches.length - 1];
  const previous = stitches[stitches.length - 2];
  if (!last || !previous) return;
  if (last.command !== StitchCommand.STITCH || previous.command !== StitchCommand.STITCH) return;
  lockStitches(pattern, last, previous);
}

/** Moves the needle to `target`, trimming and jumping as the gap warrants. Returns whether it trimmed. */
export function travelTo(pattern: EmbPattern, target: Point, options: TravelOptions = {}): boolean {
  const jump = options.jump ?? true;
  const trimBefore = options.trimBefore ?? 'auto';
  const autoTrimDistance = options.autoTrimDistance ?? DEFAULT_AUTO_TRIM_UNITS;

  if (pattern.isEmpty) {
    pattern.jumpTo(target.x, target.y);
    return false;
  }

  const gap = distance(pattern.lastPosition, target);
  if (gap < 1e-6) return false;

  const shouldTrim = trimBefore === true || (trimBefore === 'auto' && gap > autoTrimDistance);
  if (shouldTrim) {
    if (options.tie) tieOff(pattern);
    pattern.trim();
  }
  if (jump || shouldTrim) pattern.jumpTo(target.x, target.y);
  else pattern.stitchTo(target.x, target.y);
  return shouldTrim;
}

export interface AppendPathOptions extends TravelOptions {
  /**
   * Sew straight to the first point instead of travelling to it. Use this when
   * the path continues from where the last one ended, e.g. successive rows of
   * a fill.
   */
  continuous?: boolean;
}

/**
 * Appends an already-resampled path as stitches. The points are taken as-is —
 * spacing is the caller's business, because only the generator knows whether
 * it is laying a running stitch, a satin rail, or a fill row.
 */
export function appendStitchPath(
  pattern: EmbPattern,
  points: readonly Point[],
  options: AppendPathOptions = {},
): void {
  if (points.length === 0) return;
  if (options.continuous && !pattern.isEmpty) {
    pattern.stitchToPoint(points[0]);
  } else {
    const cut = options.tie === true && threadIsCut(pattern);
    const trimmed = travelTo(pattern, points[0], options);
    pattern.stitchToPoint(points[0]);
    if (options.tie && (cut || trimmed) && points.length > 1) {
      lockStitches(pattern, points[0], points[1]);
    }
  }
  for (let i = 1; i < points.length; i++) pattern.stitchToPoint(points[i]);
}

/**
 * Starts a new colour block and registers its thread, keeping `threads[i]`
 * aligned with block `i`.
 */
export function beginColorBlock(
  pattern: EmbPattern,
  thread: ThreadColor,
  options: { tie?: boolean } = {},
): void {
  if (!pattern.isEmpty) {
    if (options.tie) tieOff(pattern);
    pattern.trim();
    pattern.colorChange();
  }
  pattern.addThread(thread);
}

export interface FinishOptions {
  /** Run `normalize()` before terminating. Default `true`. */
  normalize?: boolean;
  /** Pad the palette so every block has a thread. Default `true`. */
  ensureThreads?: boolean;
  /** Tie off the final run. Default `false`; see `TravelOptions.tie`. */
  tie?: boolean;
}

/** Final pass before a pattern is handed to a writer or the preview. */
export function finishPattern(pattern: EmbPattern, options: FinishOptions = {}): EmbPattern {
  if (options.tie) tieOff(pattern);
  if (options.normalize ?? true) pattern.normalize();
  if (options.ensureThreads ?? true) pattern.ensureThreadCount();
  return pattern;
}
