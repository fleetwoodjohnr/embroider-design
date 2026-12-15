import type { Point } from '../geometry/point.js';
import type { RingRegion } from '../geometry/regions.js';
import { threadToHex, type ThreadColor } from '../pattern/thread.js';
import type { PartialStitchSettings } from '../stitchgen/settings.js';
import { createImageTraceLayer, type CenterlineStroke, type ImageTraceLayer } from './layer.js';

/**
 * A trace as layers: one per region, so each object can be selected, recoloured
 * and resequenced on its own, and one per colour for its hairlines. The import
 * panel and the review scripts share this, so what is reviewed is what is added.
 */

export interface TraceForLayers {
  colors: readonly {
    color: ThreadColor;
    regions: readonly (RingRegion & { role?: 'letter' })[];
    strokes?: readonly CenterlineStroke[];
  }[];
}

export interface TraceLayerOptions {
  /** Base layer name, usually the file name. */
  name: string;
  /** Index of the first layer, which picks default colours before the trace's own. */
  index?: number;
  /** Shift applied to every point, such as centring in the hoop. */
  offset?: Point;
  settings?: PartialStitchSettings;
  adaptive?: boolean;
  traceOptions?: Record<string, unknown>;
}

function shift(points: readonly Point[], offset: Point): Point[] {
  return points.map((p) => ({ x: p.x + offset.x, y: p.y + offset.y }));
}

export function layersFromTrace(
  trace: TraceForLayers,
  options: TraceLayerOptions,
): ImageTraceLayer[] {
  const offset = options.offset ?? { x: 0, y: 0 };
  const shared = (index: number, thread: ThreadColor, name: string): ImageTraceLayer => ({
    ...createImageTraceLayer([], {
      name,
      index: (options.index ?? 0) + index,
      thread,
      traceOptions: options.traceOptions,
    }),
    ...(options.settings ? { settings: options.settings } : {}),
    ...(options.adaptive !== undefined ? { adaptive: options.adaptive } : {}),
  });
  return trace.colors.flatMap((traced, index) => {
    const colour = traced.color.description ?? threadToHex(traced.color);
    const layers = traced.regions.map((region) => ({
      ...shared(
        index,
        traced.color,
        `${options.name} — ${colour}${region.role === 'letter' ? ' lettering' : ''}`,
      ),
      regions: [
        { outer: shift(region.outer, offset), holes: region.holes.map((h) => shift(h, offset)) },
      ],
    }));
    if (traced.strokes?.length) {
      layers.push({
        ...shared(index, traced.color, `${options.name} — ${colour} hairlines`),
        regions: [],
        strokes: traced.strokes.map((s) => ({ points: shift(s.points, offset), width: s.width })),
      });
    }
    return layers;
  });
}
