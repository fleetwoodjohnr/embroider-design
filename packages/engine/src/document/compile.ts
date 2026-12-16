import { planObject } from '../stitchgen/object-plan.js';
import { mergeOverlappingRings } from '../geometry/boolean.js';
import { boundingBoxOfMany, pointInPolygonWithHoles, type BoundingBox } from '../geometry/path.js';
import type { Point } from '../geometry/point.js';
import { regionToRings } from '../geometry/regions.js';
import { applyToPoint, applyToPoints, compose, translation } from '../geometry/transform.js';
import { EmbPattern } from '../pattern/emb-pattern.js';
import {
  appendStitchPath,
  beginColorBlock,
  DEFAULT_AUTO_TRIM_UNITS,
  finishPattern,
} from '../pattern/pattern-builder.js';
import { StitchCommand, type StitchPoint } from '../pattern/stitch.js';
import { threadsEqual, type ThreadColor } from '../pattern/thread.js';
import { mmToUnits, unitsToMm } from '../pattern/units.js';
import { resolveStitchSettings, type StitchSettings } from '../stitchgen/settings.js';
import {
  generateCenterlineStroke,
  generatePathStitches,
  generateRegionStitches,
} from '../stitchgen/region.js';
import {
  orientRunsFrom,
  runKinds,
  sewNearestFirst,
  tagRuns,
  underlayRuns,
  type RunKind,
} from '../stitchgen/run-order.js';
import type { ResolvedStitchType } from '../stitchgen/stitch-router.js';
import { groupRingsIntoRegions, type RingRegion } from '../geometry/regions.js';
import type { EmbroideryFont } from '../lettering/font.js';
import { generateTextStitches } from '../lettering/glyph-to-stitch.js';
import type { DesignDocument } from './design-document.js';
import { validateHoopFit, type HoopFit } from './hoop.js';
import type { FontReference, Layer } from './layer.js';
import { shapeToOpenPaths, shapeToRings } from './shapes.js';
import { measureCoverage, type CoverageReport } from '../stitchgen/coverage.js';

/**
 * The one place a design becomes stitches.
 *
 * Preview and export both call this and use the same result, so what you see
 * on screen is what lands in the file — there is no second, slightly different
 * rendering path to drift out of sync.
 */

export interface CompileContext {
  /**
   * Supplies a parsed font for a text layer. The engine cannot read files, so
   * the app resolves the reference against its font catalog and hands the
   * parsed font back. A layer whose font is missing is reported, not guessed.
   */
  resolveFont?: (reference: FontReference) => EmbroideryFont | null;
  /** Gap above which a travel move gets a trim. */
  autoTrimDistance?: number;
  /** Stitches per minute, for the time estimate. The PE900 runs at 650. */
  stitchesPerMinute?: number;
  /** Seconds a thread change costs, for the time estimate. */
  secondsPerColorChange?: number;
  /** Measure thread coverage of the artwork. On unless set to false. */
  coverage?: boolean;
}

export interface LayerCompileResult {
  layerId: string;
  name: string;
  /** Stitch points contributed, underlay included. */
  stitchCount: number;
  /** What each region of the layer was stitched as. */
  types: ResolvedStitchType[];
  /** Why, in the router's words. Shown next to the layer. */
  reasons: string[];
  warnings: string[];
  skipped: boolean;
  bounds: BoundingBox | null;
  /** Regions of the layer too small or thin to produce any stitches. */
  emptyRegions: number;
}

export interface QualityCheck {
  level: 'ok' | 'warn';
  /** One short line, in plain words. */
  title: string;
  /** What to do about it, when there is something to do. */
  detail?: string;
  /**
   * `software`: a fact about the file, true on any machine. `physical`: a
   * prediction about thread on fabric, which a sew-out confirms or refutes.
   */
  risk?: 'software' | 'physical';
  /** A fix the app can apply in one click: these layers, sewn as running stitch. */
  repair?: { action: 'running'; layerIds: string[]; label: string };
}

/**
 * What a digitizer looks at before sending a file to the machine. Every number
 * comes from the compiled pattern, so it describes the file that will be
 * written, not the design as drawn.
 */
export interface StitchQuality {
  /** Sewn stitches shorter than `SHORT_STITCH_UNITS`: they cut thread and bunch. */
  shortStitches: number;
  /** Sewn stitches longer than `LONG_STITCH_UNITS`: they snag and loosen. */
  longStitches: number;
  longestStitch: number;
  jumps: number;
  trims: number;
  /** Visible layers that produced nothing. */
  emptyLayers: number;
  checks: QualityCheck[];
  threadMetres?: number;
  peakPenetrationsPerMm2?: number;
  /** Thread over the artwork's filled areas, with physical thread width. */
  coverage?: CoverageReport;
}

/** 0.3 mm. Below row spacing, so a fill's row turns never count. */
export const SHORT_STITCH_UNITS = 3;
/**
 * 10 mm: the default `maxStitchLength`, past which satin is already split. A
 * stitch longer than this got through a path that should have split it.
 */
export const LONG_STITCH_UNITS = 100;

export interface CompileResult {
  pattern: EmbPattern;
  quality: StitchQuality;
  layers: LayerCompileResult[];
  warnings: string[];
  bounds: BoundingBox | null;
  hoopFit: HoopFit;
  totalStitches: number;
  colorBlocks: number;
  /** Rough sewing time, thread changes included. */
  estimatedMinutes: number;
}

/** One layer's contribution: a colour and the paths to sew in it. */
interface ColorRun {
  commands?: StitchPoint[];
  thread: ThreadColor;
  runs: Point[][];
}

const DEFAULT_STITCHES_PER_MINUTE = 650;
const DEFAULT_SECONDS_PER_COLOR_CHANGE = 45;

function layerSettings(document: DesignDocument, layer: Layer): StitchSettings {
  return resolveStitchSettings({
    ...document.settings,
    ...layer.settings,
    underlay: { ...document.settings.underlay, ...layer.settings.underlay },
  });
}

/** A fill already planned in this design: where it is and which way its rows run. */
interface PlannedFill {
  box: BoundingBox;
  angle: number;
}

/** The objects-view kind for a resolved stitch type. */
function kindOfType(type: string): RunKind {
  return type === 'fill' ? 'fill' : type === 'satin' ? 'satin' : 'running';
}

/** What the compile learns about the design as it goes. */
interface DesignPlan {
  fills: PlannedFill[];
  /** Every area that sewed, for the coverage check. */
  areas: RingRegion[];
}

/** Neighbouring fills closer than this in angle read as one surface. */
const SAME_DIRECTION = 25;
/** How near two fills' boxes must come to count as touching: half a millimetre. */
const TOUCHING = 5;

function angleGap(a: number, b: number): number {
  const d = (((a - b) % 180) + 180) % 180;
  return Math.min(d, 180 - d);
}

/**
 * Turns a fill so it does not run the same way as the fills it touches.
 *
 * Two touching objects filled at the same angle merge into one surface on
 * the fabric, however different their colours — the rows catch the light
 * together. A digitizer turns each one; this tries a quarter and an eighth
 * turn either way and keeps the first that stands apart from every
 * neighbour, so the result does not depend on anything but the design.
 */
function separateFillAngle(angle: number, box: BoundingBox, planned: readonly PlannedFill[]): number {
  const neighbours = planned.filter(
    (other) =>
      other.box.minX <= box.maxX + TOUCHING &&
      other.box.maxX >= box.minX - TOUCHING &&
      other.box.minY <= box.maxY + TOUCHING &&
      other.box.maxY >= box.minY - TOUCHING,
  );
  for (const turn of [0, 90, 45, -45, 67.5, 22.5]) {
    const candidate = angle + turn;
    if (neighbours.every((other) => angleGap(candidate, other.angle) >= SAME_DIRECTION)) {
      return candidate;
    }
  }
  return angle;
}

/**
 * Stitches every region, nearest first from the needle, each pass starting
 * where the last one ended. Regions are picked by their outline's vertices,
 * which is where the first run of a region can begin.
 */
function stitchRegions(
  regions: readonly RingRegion[],
  settings: StitchSettings,
  stitchType: Layer['stitchType'],
  result: LayerCompileResult,
  start: Point,
  adaptive?: Layer,
  plan?: DesignPlan,
): Point[][] {
  const planned = plan?.fills;
  return sewNearestFirst(
    regions,
    (region) => region.outer,
    (region, from) => {
      const object = adaptive?.adaptive ? planObject(region) : null;
      const box = boundingBoxOfMany([region.outer]);
      if (object && planned && box && adaptive?.settings.fillAngle === undefined) {
        object.settings.fillAngle = separateFillAngle(object.settings.fillAngle ?? 0, box, planned);
      }
      const recipe = object
        ? resolveStitchSettings({
            ...settings,
            ...object.settings,
            ...adaptive?.settings,
            underlay: {
              ...settings.underlay,
              ...object.settings.underlay,
              ...adaptive?.settings.underlay,
            },
          })
        : settings;
      const generated = generateRegionStitches(
        regionToRings(region),
        recipe,
        stitchType === 'auto' && object ? object.stitchType : stitchType,
        from,
      );
      result.types.push(generated.type);
      result.reasons.push(generated.reason);
      tagRuns(generated.runs, kindOfType(generated.type));
      if (generated.runs.length === 0) result.emptyRegions++;
      if (planned && box && generated.type === 'fill') planned.push({ box, angle: recipe.fillAngle });
      if (plan && generated.runs.length > 0) plan.areas.push(region);
      return generated.runs;
    },
    start,
  );
}

function compileShapeLayer(
  layer: Extract<Layer, { kind: 'shape' }>,
  settings: StitchSettings,
  result: LayerCompileResult,
  start: Point,
  planned: DesignPlan,
): ColorRun[] {
  // Merged first: a part drawn as overlapping blobs is one filled area, and
  // stitching it as several would sew the seams twice in the same thread.
  const transformedRings = shapeToRings(layer.geometry).map((ring) =>
    applyToPoints(layer.transform, ring),
  );
  // Traced parts already form a partition. A union would weld distinct panels
  // to narrow lines that touch their tips and defeat object classification.
  const rings = layer.adaptive ? transformedRings : mergeOverlappingRings(transformedRings);
  const runs = stitchRegions(
    groupRingsIntoRegions(rings),
    settings,
    layer.stitchType,
    result,
    start,
    layer,
    planned,
  );

  for (const path of shapeToOpenPaths(layer.geometry)) {
    const transformed = applyToPoints(layer.transform, path);
    const type = layer.stitchType === 'bean' ? 'bean' : 'running';
    const from = runs.length > 0 ? runs[runs.length - 1][runs[runs.length - 1].length - 1] : start;
    for (const run of orientRunsFrom(generatePathStitches(transformed, settings, type), from)) {
      runs.push(run);
    }
    result.types.push(type);
    result.reasons.push('Open path — stitched as a line');
  }

  return runs.length > 0 ? [{ thread: layer.thread, runs }] : [];
}

function compileTextLayer(
  layer: Extract<Layer, { kind: 'text' }>,
  settings: StitchSettings,
  context: CompileContext,
  result: LayerCompileResult,
  start: Point,
): ColorRun[] {
  if (layer.text.trim().length === 0) {
    result.skipped = true;
    return [];
  }
  const font = context.resolveFont?.(layer.font) ?? null;
  if (!font) {
    result.skipped = true;
    result.warnings.push(
      `Font not available: ${layer.font.family ?? layer.font.path ?? 'unknown'} — install it or pick another`,
    );
    return [];
  }

  const matrix = compose(translation(layer.origin.x, layer.origin.y), layer.transform);
  const stitched = generateTextStitches(
    font,
    layer.text,
    {
      size: layer.size,
      letterSpacing: layer.letterSpacing,
      wordSpacing: layer.wordSpacing,
      lineHeight: layer.lineHeight,
      align: layer.align,
      kerning: layer.kerning,
      maxWidth: layer.maxWidth,
      shape: layer.shape,
    },
    { settings, stitchType: layer.stitchType, matrix },
  );
  for (const warning of stitched.warnings) result.warnings.push(warning);
  for (const glyph of stitched.glyphs) {
    for (const region of glyph.regions) {
      result.types.push(region.type);
      tagRuns(region.runs, kindOfType(region.type));
    }
  }
  if (stitched.glyphs.length > 0) {
    result.reasons.push(`${stitched.glyphs.length} glyphs digitized from the font outlines`);
  }

  const runs = orientRunsFrom(stitched.runs, start);
  return runs.length > 0 ? [{ thread: layer.thread, runs }] : [];
}

function compileImageLayer(
  layer: Extract<Layer, { kind: 'image' }>,
  settings: StitchSettings,
  result: LayerCompileResult,
  start: Point,
  planned: DesignPlan,
): ColorRun[] {
  const regions = layer.regions.map((region) => ({
    outer: applyToPoints(layer.transform, region.outer),
    holes: region.holes.map((hole) => applyToPoints(layer.transform, hole)),
  }));
  const runs = stitchRegions(regions, settings, layer.stitchType, result, start, layer, planned);
  const strokes = layer.strokes ?? [];
  if (strokes.length > 0) {
    // Widths scale with the layer, as the regions do.
    const { a, b, c, d } = layer.transform;
    const scale = Math.sqrt(Math.abs(a * d - b * c));
    const from = runs.length > 0 ? runs[runs.length - 1][runs[runs.length - 1].length - 1] : start;
    const sewn = sewNearestFirst(
      strokes.map((stroke) => ({
        points: applyToPoints(layer.transform, stroke.points),
        width: stroke.width * scale,
      })),
      (stroke) => [stroke.points[0], stroke.points[stroke.points.length - 1]],
      (stroke, at) => {
        const generated = generateCenterlineStroke(stroke.points, stroke.width, settings);
        result.types.push(generated.type);
        result.reasons.push(generated.reason);
        return orientRunsFrom(tagRuns(generated.runs, kindOfType(generated.type)), at);
      },
      from,
    );
    runs.push(...sewn);
  }
  return runs.length > 0 ? [{ thread: layer.thread, runs }] : [];
}

/**
 * Imported stitches pass through unchanged, keeping their own palette.
 *
 * There is no vector behind them to re-generate from, so re-deriving anything
 * would be guesswork. Splitting on the file's own colour changes preserves
 * exactly what the original machine file said to do.
 */
function compileStitchLayer(
  layer: Extract<Layer, { kind: 'stitch' }>,
  result: LayerCompileResult,
): ColorRun[] {
  const source = new EmbPattern({ stitches: layer.stitches, threads: layer.threads });
  const out: ColorRun[] = source.getColorBlocks().map((block) => ({
    thread: block.thread,
    runs: [],
    commands: block.stitches.map((s) => ({
      ...applyToPoint(layer.transform, s),
      command: s.command,
    })),
  }));
  result.types.push('running');
  result.reasons.push(
    `Imported from ${layer.sourceFormat?.toUpperCase() ?? 'a machine file'} — stitches used as-is`,
  );
  return out;
}

export function compileDesignDocument(
  document: DesignDocument,
  context: CompileContext = {},
): CompileResult {
  const pattern = new EmbPattern();
  pattern.metadata = { name: document.name };

  const layerResults: LayerCompileResult[] = [];
  const warnings: string[] = [];
  const autoTrimDistance = context.autoTrimDistance ?? DEFAULT_AUTO_TRIM_UNITS;
  const allRuns: Point[][] = [];

  let imported = false;
  let previousThread: ThreadColor | null = null;
  const planned: DesignPlan = { fills: [], areas: [] };
  const covered = coveredAreas(document);

  for (const layer of document.layers) {
    const result: LayerCompileResult = {
      layerId: layer.id,
      name: layer.name,
      stitchCount: 0,
      types: [],
      reasons: [],
      warnings: [],
      skipped: false,
      bounds: null,
      emptyRegions: 0,
    };
    layerResults.push(result);

    if (!layer.visible) {
      result.skipped = true;
      continue;
    }

    const settings = layerSettings(document, layer);
    const needle = pattern.lastPosition;
    let colorRuns: ColorRun[] = [];
    switch (layer.kind) {
      case 'shape':
        colorRuns = compileShapeLayer(layer, settings, result, needle, planned);
        break;
      case 'text':
        colorRuns = compileTextLayer(layer, settings, context, result, needle);
        break;
      case 'image':
        colorRuns = compileImageLayer(layer, settings, result, needle, planned);
        break;
      case 'stitch':
        colorRuns = compileStitchLayer(layer, result);
        break;
    }

    if (result.emptyRegions)
      result.warnings.push(
        `${result.emptyRegions} details produced no stitches. Enlarge this object or choose a running stitch.`,
      );
    if (colorRuns.length === 0) {
      if (!result.skipped) {
        result.skipped = true;
        result.warnings.push('Produced no stitches — too small, or empty');
      }
      for (const warning of result.warnings) warnings.push(`${layer.name}: ${warning}`);
      continue;
    }

    const layerRuns: Point[][] = [];
    for (const entry of colorRuns) {
      // Consecutive layers in the same colour share one block: a colour change
      // between them would stop the machine to rethread the same spool.
      if (
        entry.commands ||
        imported ||
        !previousThread ||
        !threadsEqual(previousThread, entry.thread)
      ) {
        beginColorBlock(pattern, entry.thread, { tie: !imported });
        previousThread = entry.thread;
      }
      imported = !!entry.commands;
      if (entry.commands) {
        const points: Point[] = [];
        const first = entry.commands[0];
        if (first && first.command === 'STITCH' && pattern.stitches.length > 0)
          pattern.jumpToPoint(first);
        for (const command of entry.commands) {
          pattern.addStitchAbsolute(command.x, command.y, command.command);
          if (command.command === 'STITCH' || command.command === 'SEQUIN') points.push(command);
        }
        if (points.length) {
          result.stitchCount += points.length;
          layerRuns.push(points);
          allRuns.push(points);
        }
        continue;
      }
      for (const run of entry.runs) {
        if (run.length < 2) continue;
        const begin = pattern.length;
        const crossesBare =
          !pattern.isEmpty && travelCrossesBareFabric(pattern.lastPosition, run[0], covered);
        appendStitchPath(pattern, run, {
          autoTrimDistance,
          tie: true,
          trimBefore: crossesBare ? true : 'auto',
        });
        const underlay = underlayRuns.has(run);
        const kind = runKinds.get(run) ?? 'running';
        for (let i = begin; i < pattern.length; i++) {
          const stitch = pattern.stitches[i];
          if (stitch.command !== StitchCommand.STITCH) continue;
          if (underlay) stitch.underlay = true;
          if (kind) stitch.kind = kind;
        }
        result.stitchCount += run.length;
        layerRuns.push(run);
        allRuns.push(run);
      }
    }

    result.bounds = boundingBoxOfMany(layerRuns);
    for (const warning of result.warnings) warnings.push(`${layer.name}: ${warning}`);
  }

  finishPattern(pattern, { tie: !imported });

  const bounds = boundingBoxOfMany(allRuns);
  const hoopFit = validateHoopFit(bounds, document.hoop, document.hoopOrientation);
  if (!hoopFit.fits) warnings.push(hoopFit.message);

  const statistics = pattern.getStatistics();
  const colorBlocks = pattern.getColorBlockCount();
  const stitchesPerMinute = context.stitchesPerMinute ?? DEFAULT_STITCHES_PER_MINUTE;
  const secondsPerChange = context.secondsPerColorChange ?? DEFAULT_SECONDS_PER_COLOR_CHANGE;
  const estimatedMinutes =
    statistics.stitchCount / stitchesPerMinute +
    (Math.max(0, colorBlocks - 1) * secondsPerChange) / 60;

  if (statistics.longestStitch > 100) {
    warnings.push(
      `Longest stitch is ${unitsToMm(statistics.longestStitch).toFixed(1)} mm — long stitches snag`,
    );
  }

  return {
    pattern,
    quality: assessQuality(
      pattern,
      layerResults,
      hoopFit,
      statistics.stitchCount,
      context.coverage === false ? null : measureCoverage(planned.areas, pattern),
    ),
    layers: layerResults,
    warnings,
    bounds,
    hoopFit,
    totalStitches: statistics.stitchCount,
    colorBlocks,
    estimatedMinutes,
  };
}

/**
 * A travel shorter than this stays a jump wherever it goes: the machine
 * barely lifts, and trimming costs a tie-off, a cut and a tie-in.
 */
const SHORT_TRAVEL = mmToUnits(2);
/** Spacing of the samples a travel move is checked at. */
const TRAVEL_SAMPLE = mmToUnits(0.5);

interface CoveredArea {
  region: RingRegion;
  box: BoundingBox;
}

/**
 * The filled areas of every visible shape and traced layer: the fabric the
 * design will cover. Text is left out, so a jump over lettering is trimmed —
 * the cautious answer.
 */
function coveredAreas(document: DesignDocument): CoveredArea[] {
  const out: CoveredArea[] = [];
  for (const layer of document.layers) {
    if (!layer.visible) continue;
    let regions: RingRegion[] = [];
    if (layer.kind === 'image') {
      regions = layer.regions.map((region) => ({
        outer: applyToPoints(layer.transform, region.outer),
        holes: region.holes.map((hole) => applyToPoints(layer.transform, hole)),
      }));
    } else if (layer.kind === 'shape') {
      regions = groupRingsIntoRegions(
        shapeToRings(layer.geometry).map((ring) => applyToPoints(layer.transform, ring)),
      );
    }
    for (const region of regions) {
      const box = boundingBoxOfMany([region.outer]);
      if (box) out.push({ region, box });
    }
  }
  return out;
}

/**
 * Whether a travel move would lay a float across fabric the design leaves
 * bare — a letter's counter, the gap between two shapes. A jump over the
 * design lies on thread, or under thread sewn later, which traps it; one over
 * bare fabric is a loop someone has to clip by hand, so it is trimmed even
 * though it is short.
 */
function travelCrossesBareFabric(from: Point, to: Point, areas: readonly CoveredArea[]): boolean {
  const gap = Math.hypot(to.x - from.x, to.y - from.y);
  if (gap <= SHORT_TRAVEL) return false;
  const steps = Math.ceil(gap / TRAVEL_SAMPLE);
  const minX = Math.min(from.x, to.x);
  const maxX = Math.max(from.x, to.x);
  const minY = Math.min(from.y, to.y);
  const maxY = Math.max(from.y, to.y);
  const nearby = areas
    .filter(({ box }) => box.maxX >= minX && box.minX <= maxX && box.maxY >= minY && box.minY <= maxY)
    .map(({ region }) => region);
  // The ends sit on stitches; only the open stretch between them matters.
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const p = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    if (!nearby.some((region) => pointInPolygonWithHoles(p, region.outer, region.holes))) return true;
  }
  return false;
}

/** Above this share of bare artwork, with a patch at least this big, coverage is a problem. */
const UNCOVERED_SHARE = 0.05;
const UNCOVERED_PATCH_MM2 = 1;

/** Large enough that a home machine is going to be at it for most of an hour. */
const MANY_STITCHES = 30000;

function plural(count: number, word: string): string {
  return `${count.toLocaleString('en-US')} ${word}${count === 1 ? '' : 's'}`;
}

/** The pre-flight checklist shown before export. */
export function assessQuality(
  pattern: EmbPattern,
  layers: readonly LayerCompileResult[],
  hoopFit: HoopFit,
  stitchCount: number,
  coverage: CoverageReport | null = null,
): StitchQuality {
  const cells = new Map<string, number>();
  let peak = 0;
  let shortStitches = 0;
  let longStitches = 0;
  let longestStitch = 0;
  let jumps = 0;
  let trims = 0;
  let previous: StitchPoint | null = null;
  for (const stitch of pattern.stitches) {
    if (stitch.command === StitchCommand.STITCH) {
      const key = Math.floor(stitch.x / 10) + ',' + Math.floor(stitch.y / 10);
      const count = (cells.get(key) ?? 0) + 1;
      cells.set(key, count);
      peak = Math.max(peak, count);
    }
    if (stitch.command === StitchCommand.JUMP) jumps++;
    if (stitch.command === StitchCommand.TRIM) trims++;
    if (
      stitch.command === StitchCommand.STITCH &&
      previous &&
      previous.command === StitchCommand.STITCH
    ) {
      const length = Math.hypot(stitch.x - previous.x, stitch.y - previous.y);
      // Zero-length repeats are anchors, not stitches; normalize keeps them.
      if (length > 0.5 && length < SHORT_STITCH_UNITS) shortStitches++;
      if (length > LONG_STITCH_UNITS) longStitches++;
      if (length > longestStitch) longestStitch = length;
    }
    previous = stitch;
  }
  const emptyLayers = layers.filter(
    (layer) => layer.skipped && layer.warnings.length > 0 && layer.stitchCount === 0,
  ).length;

  if (stitchCount === 0) {
    // The other checks would all pass vacuously, which reads as "ready".
    return {
      shortStitches,
      longStitches,
      longestStitch,
      jumps,
      trims,
      emptyLayers,
      checks: [
        {
          level: 'warn',
          title: 'Nothing to sew yet',
          detail: 'Add a shape, some text or a picture.',
        },
      ],
    };
  }
  const checks: QualityCheck[] = [];
  if (peak > 24)
    checks.push({
      level: 'warn',
      risk: 'physical',
      title: 'Concentrated needle penetrations',
      detail: `Up to ${peak} in one square mm. Inspect overlapping layers and tight turns.`,
    });
  for (const layer of layers)
    if (layer.emptyRegions)
      checks.push({
        level: 'warn',
        title: layer.name,
        detail: 'Some regions did not sew. Increase the size or change stitch type.',
        repair: { action: 'running', layerIds: [layer.layerId], label: 'Sew as running stitch' },
      });
  checks.push(
    hoopFit.fits
      ? { level: 'ok', title: 'Fits the hoop' }
      : { level: 'warn', title: 'Too big for the hoop', detail: hoopFit.message },
  );
  checks.push(
    longStitches === 0
      ? { level: 'ok', risk: 'physical', title: 'No long, loose stitches' }
      : {
          level: 'warn',
          risk: 'physical',
          title: `${plural(longStitches, 'stitch')} longer than ${unitsToMm(LONG_STITCH_UNITS)} mm`,
          detail: 'Long stitches can snag. Switch that part to a fill, or make it narrower.',
        },
  );
  checks.push(
    shortStitches === 0
      ? { level: 'ok', risk: 'physical', title: 'No tiny stitches' }
      : {
          level: 'warn',
          risk: 'physical',
          title: `${plural(shortStitches, 'tiny stitch')} under ${unitsToMm(SHORT_STITCH_UNITS)} mm`,
          detail: 'Very short stitches can cut the thread. Enlarge the smallest details.',
        },
  );
  if (emptyLayers > 0) {
    checks.push({
      level: 'warn',
      title: `${plural(emptyLayers, 'layer')} will not sew`,
      detail: 'They are too small or too thin to stitch. Enlarge or delete them.',
      repair: {
        action: 'running',
        layerIds: layers
          .filter((layer) => layer.skipped && layer.warnings.length > 0 && layer.stitchCount === 0)
          .map((layer) => layer.layerId),
        label: 'Sew them as running stitch',
      },
    });
  }
  if (stitchCount > MANY_STITCHES) {
    checks.push({
      level: 'warn',
      title: `${plural(stitchCount, 'stitch')}: a long sew-out`,
      detail: 'Fewer colours or a lighter density will shorten it.',
    });
  }
  checks.push({
    level: 'ok',
    title:
      trims === 0
        ? 'No thread trims needed'
        : `${plural(trims, 'trim')}, inspect ties before sewing`,
  });
  if (coverage) {
    const share = Math.round(coverage.uncovered * 100);
    checks.push(
      coverage.uncovered > UNCOVERED_SHARE && coverage.largestGapMm2 > UNCOVERED_PATCH_MM2
        ? {
            level: 'warn',
            risk: 'physical',
            title: `${share}% of the artwork has no thread over it`,
            detail: `The largest bare patch is ${coverage.largestGapMm2.toFixed(1)} mm². Gaps show between colours and inside thin parts sewn as a single line; enlarge the design or use a denser stitch there.`,
          }
        : { level: 'ok', risk: 'physical', title: `Thread covers ${100 - share}% of the artwork` },
    );
  }
  // Checks that did not say are facts about the file.
  for (const check of checks) check.risk ??= 'software';

  return {
    shortStitches,
    longStitches,
    longestStitch,
    jumps,
    trims,
    emptyLayers,
    checks,
    threadMetres: pattern.getStatistics().threadLength / 10000,
    peakPenetrationsPerMm2: peak,
    ...(coverage ? { coverage } : {}),
  };
}

/** Pulls the sewn points out of a pattern, for the preview renderer. */
export function patternRuns(pattern: EmbPattern): { thread: ThreadColor; runs: Point[][] }[] {
  const out: { thread: ThreadColor; runs: Point[][] }[] = [];
  for (const block of pattern.getColorBlocks()) {
    const runs: Point[][] = [];
    let current: Point[] = [];
    for (const stitch of block.stitches as StitchPoint[]) {
      if (stitch.command === StitchCommand.STITCH) {
        current.push({ x: stitch.x, y: stitch.y });
        continue;
      }
      if (current.length >= 2) runs.push(current);
      current = [];
    }
    if (current.length >= 2) runs.push(current);
    out.push({ thread: block.thread, runs });
  }
  return out;
}
