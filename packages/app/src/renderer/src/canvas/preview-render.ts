import {
  StitchCommand,
  threadToHex,
  type BoundingBox,
  type EmbPattern,
  type Point,
} from '@embroider-design/engine';
import type { ViewTransform } from '../state/document-store.js';
import { toScreen } from './render.js';

/**
 * Drawing a compiled pattern.
 *
 * This is the honest view: every segment drawn is a stitch the machine will
 * make, in the thread it will make it with. Jumps and trims are drawn too,
 * dimmed, because a design that looks right but is full of jumps is a design
 * that sews badly.
 */

export interface PreviewOptions {
  /** Draw travel moves and trims. */
  showJumps?: boolean;
  technical?: boolean;
  /** Stop after this many stitches, for playback. */
  upTo?: number;
  /** Only draw blocks whose index is in this set. */
  visibleBlocks?: Set<number>;
  /** Clip to a region, used to overlay a single text layer on the editor. */
  onlyBounds?: BoundingBox | null;
  /** Highlight the needle position at `upTo`. */
  showNeedle?: boolean;
  /**
   * How wide one pass of thread lies, in design units: 4 (0.4 mm) for 40 wt,
   * 3 for 60 wt. Drawing thread thinner than it is shows gaps between rows
   * that the fabric will never show, and makes good satin look hairy.
   */
  threadWidth?: number;
  /** Colour each stitch by what it is — fill, satin, running, underlay — not by thread. */
  objects?: boolean;
}

/** The objects view's palette: one hue per kind of stitching. */
export const OBJECT_COLORS = {
  fill: '#4f7fc1',
  satin: '#d9822b',
  running: '#3c9a5f',
  underlay: '#9aa1a8',
} as const;

/** One pass of 40 wt thread, the usual machine embroidery thread. */
export const DEFAULT_THREAD_WIDTH = 4;

// Mid-grey and dashed, so travel reads on the light and the dark theme alike
// and is never mistaken for a grey thread.
const JUMP_COLOR = 'rgba(128, 128, 128, 0.75)';
const TRIM_COLOR = 'rgba(214, 69, 69, 0.85)';

/** Below this on-screen width a thread is one plain stroke; shading would be mush. */
const SHADE_MIN_WIDTH = 2.5;

export function drawPattern(
  context: CanvasRenderingContext2D,
  view: ViewTransform,
  pattern: EmbPattern,
  options: PreviewOptions = {},
): void {
  const stitches = pattern.stitches;
  if (stitches.length === 0) return;

  const limit = Math.min(options.upTo ?? stitches.length, stitches.length);
  const bounds = options.onlyBounds ?? null;
  const inBounds = (p: Point): boolean =>
    !bounds ||
    (p.x >= bounds.minX - 1 &&
      p.x <= bounds.maxX + 1 &&
      p.y >= bounds.minY - 1 &&
      p.y <= bounds.maxY + 1);

  context.save();
  context.lineCap = 'round';
  context.lineJoin = 'round';
  const diameter = (options.threadWidth ?? DEFAULT_THREAD_WIDTH) * view.zoom;
  context.lineWidth = Math.max(1, diameter);

  let blockIndex = 0;
  let blockColor = threadToHex(pattern.getThread(0));
  let previous: Point | null = null;
  let needle: Point | null = null;
  let drawing = false;
  let threadRun = false;

  /**
   * Strokes the pending run. A run of thread is drawn three times — a soft
   * shadow, the colour, then a thin highlight down its middle — so that at
   * working zoom each stitch reads as a strand of thread rather than a line.
   */
  const flush = (): void => {
    if (!drawing) return;
    drawing = false;
    const width = context.lineWidth;
    if (!threadRun || width < SHADE_MIN_WIDTH) {
      context.stroke();
      return;
    }
    const colour = context.strokeStyle;
    context.strokeStyle = 'rgba(0, 0, 0, 0.28)';
    context.lineWidth = width + 1;
    context.stroke();
    context.strokeStyle = colour;
    context.lineWidth = width;
    context.stroke();
    context.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    context.lineWidth = width * 0.3;
    context.stroke();
  };

  const beginPath = (strokeStyle: string, width: number): void => {
    flush();
    context.beginPath();
    context.strokeStyle = strokeStyle;
    context.lineWidth = width;
    context.setLineDash(strokeStyle === JUMP_COLOR ? [4, 4] : []);
    threadRun = strokeStyle !== JUMP_COLOR;
    drawing = true;
  };

  let currentStyle = '';
  for (let i = 0; i < limit; i++) {
    const stitch = stitches[i];
    const point: Point = { x: stitch.x, y: stitch.y };
    const blockVisible = !options.visibleBlocks || options.visibleBlocks.has(blockIndex);

    switch (stitch.command) {
      case StitchCommand.STITCH: {
        if (previous && blockVisible && inBounds(point) && inBounds(previous)) {
          const color = options.objects
            ? OBJECT_COLORS[stitch.underlay ? 'underlay' : (stitch.kind ?? 'running')]
            : blockColor;
          const fromScreen = toScreen(view, previous),
            toScreenPoint = toScreen(view, point);
          const dx = toScreenPoint.x - fromScreen.x,
            dy = toScreenPoint.y - fromScreen.y;
          const len = Math.hypot(dx, dy);
          if (options.technical) {
            flush();
            currentStyle = '';
            context.setLineDash([]);
            context.lineWidth = 1;
            context.strokeStyle = stitch.underlay ? '#36b9cc' : color;
            context.fillStyle = context.strokeStyle;
            context.beginPath();
            context.moveTo(fromScreen.x, fromScreen.y);
            context.lineTo(toScreenPoint.x, toScreenPoint.y);
            if (len > 14) {
              const x = fromScreen.x + dx * 0.55,
                y = fromScreen.y + dy * 0.55;
              context.moveTo(x - (dx * 4 + dy * 2) / len, y - (dy * 4 - dx * 2) / len);
              context.lineTo(x, y);
              context.lineTo(x - (dx * 4 - dy * 2) / len, y - (dy * 4 + dx * 2) / len);
            }
            context.stroke();
            context.beginPath();
            context.arc(toScreenPoint.x, toScreenPoint.y, 1.45, 0, Math.PI * 2);
            context.fill();
            break;
          }
          if (diameter >= SHADE_MIN_WIDTH && len > 0.1 && limit < 40000) {
            flush();
            currentStyle = '';
            context.setLineDash([]);
            const nx = -dy / len,
              ny = dx / len;
            const light = nx + ny > 0 ? -1 : 1;
            for (const [offset, width, shade] of [
              [0, 1, color],
              [-0.31, 0.27, 'rgba(20,10,5,.18)'],
              [0.19, 0.22, 'rgba(255,255,255,.26)'],
            ] as const) {
              const d = offset * diameter * light;
              context.strokeStyle = shade;
              context.lineWidth = diameter * width;
              context.beginPath();
              context.moveTo(fromScreen.x + d * nx, fromScreen.y + d * ny);
              context.lineTo(toScreenPoint.x + d * nx, toScreenPoint.y + d * ny);
              context.stroke();
            }
            break;
          }
          if (currentStyle !== color) {
            beginPath(color, Math.max(1, diameter));
            currentStyle = color;
            const from = toScreen(view, previous);
            context.moveTo(from.x, from.y);
          } else if (!drawing) {
            beginPath(color, Math.max(1, diameter));
            const from = toScreen(view, previous);
            context.moveTo(from.x, from.y);
          }
          const to = toScreen(view, point);
          context.lineTo(to.x, to.y);
        }
        break;
      }
      case StitchCommand.JUMP: {
        if (options.showJumps && previous && blockVisible) {
          beginPath(JUMP_COLOR, 1);
          currentStyle = JUMP_COLOR;
          const from = toScreen(view, previous);
          const to = toScreen(view, point);
          context.moveTo(from.x, from.y);
          context.lineTo(to.x, to.y);
          flush();
          currentStyle = '';
        } else {
          flush();
          currentStyle = '';
        }
        break;
      }
      case StitchCommand.TRIM: {
        if (options.showJumps && blockVisible) {
          flush();
          currentStyle = '';
          const p = toScreen(view, point);
          context.setLineDash([]);
          context.strokeStyle = TRIM_COLOR;
          context.lineWidth = 1.5;
          context.beginPath();
          context.moveTo(p.x - 4, p.y - 4);
          context.lineTo(p.x + 4, p.y + 4);
          context.moveTo(p.x + 4, p.y - 4);
          context.lineTo(p.x - 4, p.y + 4);
          context.stroke();
        }
        flush();
        currentStyle = '';
        break;
      }
      case StitchCommand.COLOR_CHANGE: {
        flush();
        currentStyle = '';
        blockIndex++;
        blockColor = threadToHex(pattern.getThread(blockIndex));
        break;
      }
      default:
        flush();
        currentStyle = '';
        break;
    }

    previous = point;
    needle = point;
  }
  flush();

  if (options.showNeedle && needle && limit < stitches.length) {
    context.setLineDash([]);
    const p = toScreen(view, needle);
    context.beginPath();
    context.arc(p.x, p.y, 5, 0, Math.PI * 2);
    context.fillStyle = '#ffffff';
    context.fill();
    context.strokeStyle = '#000000';
    context.lineWidth = 1.5;
    context.stroke();
  }

  context.restore();
}
