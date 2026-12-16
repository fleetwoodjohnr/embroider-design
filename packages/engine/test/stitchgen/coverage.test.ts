import { describe, expect, it } from 'vitest';
import {
  StitchCommand,
  compileDesignDocument,
  createDesignDocument,
  createImageTraceLayer,
  generateRegionStitches,
  measureRunCoverage,
  resolveStitchSettings,
  underlayRuns,
  type Point,
} from '../../src/index.js';

const square = (x: number, y: number, size: number): Point[] => [
  { x, y },
  { x: x + size, y },
  { x: x + size, y: y + size },
  { x, y: y + size },
];

describe('measureRunCoverage', () => {
  it('counts a square covered by rows a thread apart, and an empty one as bare', () => {
    const rows = Array.from({ length: 26 }, (_, i) => [
      { x: 0, y: i * 4 },
      { x: 100, y: i * 4 },
    ]);
    const covered = measureRunCoverage([[square(0, 0, 100)]], rows, 4);
    expect(covered?.uncovered).toBeLessThan(0.01);
    const bare = measureRunCoverage([[square(0, 0, 100)]], [], 4);
    expect(bare?.uncovered).toBe(1);
    expect(bare?.largestGapMm2).toBeCloseTo(100, 0);
  });

  it('finds the gap rows spaced wider than the thread leave', () => {
    const rows = Array.from({ length: 11 }, (_, i) => [
      { x: 0, y: i * 10 },
      { x: 100, y: i * 10 },
    ]);
    // 4 units of thread per 10 units of spacing: about 60% bare.
    const sparse = measureRunCoverage([[square(0, 0, 100)]], rows, 4);
    expect(sparse?.uncovered).toBeGreaterThan(0.5);
    expect(sparse?.uncovered).toBeLessThan(0.7);
  });
});

describe('automatic satin is checked against the fabric it leaves bare', () => {
  it('fills a lobed blob whose satin would fan open, and keeps satin on a plain bar', () => {
    const settings = resolveStitchSettings();
    // A blob with three round lobes about 6 mm across, narrow enough to
    // measure as satin, whose medial axis fans at every lobe.
    const blob: Point[] = [];
    for (let i = 0; i < 180; i++) {
      const t = (i / 180) * Math.PI * 2;
      const r = 32 + 14 * Math.cos(3 * t);
      blob.push({ x: r * Math.cos(t), y: r * Math.sin(t) });
    }
    const lobed = generateRegionStitches([blob], settings, 'auto');
    const top = lobed.runs.filter((run) => !underlayRuns.has(run));
    expect(measureRunCoverage([[blob]], top, settings.satinDensity)?.uncovered).toBeLessThan(0.04);

    const bar = generateRegionStitches(
      [
        [
          { x: 0, y: 0 },
          { x: 200, y: 0 },
          { x: 200, y: 30 },
          { x: 0, y: 30 },
        ],
      ],
      settings,
      'auto',
    );
    expect(bar.type).toBe('satin');
  });
});

describe('travel over bare fabric', () => {
  const compileSquares = (between: boolean, bridgeLast = false) => {
    const squares = createImageTraceLayer(
      [
        { outer: square(0, 0, 60), holes: [] },
        { outer: square(90, 0, 60), holes: [] },
      ],
      { name: 'Two squares', index: 1, stitchType: 'fill' },
    );
    // A different colour under everything, so every jump lies on or under thread.
    const gap = [
      { x: -15, y: -15 },
      { x: 165, y: -15 },
      { x: 165, y: 75 },
      { x: -15, y: 75 },
    ];
    const bridge = createImageTraceLayer([{ outer: gap, holes: [] }], {
      name: 'Bridge',
      stitchType: 'fill',
    });
    const layers = !between ? [squares] : bridgeLast ? [squares, bridge] : [bridge, squares];
    // The usual 5 mm trim distance is out of the way, so only bare fabric trims.
    const compiled = compileDesignDocument(
      { ...createDesignDocument(), layers },
      { autoTrimDistance: 10_000 },
    );
    const stitches = compiled.pattern.stitches;
    // Only the squares' own colour block: the trim before a colour change is not travel.
    const change = stitches.findIndex((s) => s.command === StitchCommand.COLOR_CHANGE);
    const block =
      change < 0
        ? stitches
        : bridgeLast
          ? stitches.slice(0, change - 1)
          : stitches.slice(change + 1);
    return block.filter((s) => s.command === StitchCommand.TRIM).length;
  };

  it('trims a jump across a gap the design leaves bare, however short', () => {
    expect(compileSquares(false)).toBeGreaterThanOrEqual(1);
  });

  it('does not trim the same jump when it lies over another colour', () => {
    expect(compileSquares(true)).toBe(0);
  });

  it('does not trim it when a later colour will cover it either', () => {
    expect(compileSquares(true, true)).toBe(0);
  });
});

describe('fill travel', () => {
  it('never crosses a notch in the outline, underlay included', () => {
    const settings = resolveStitchSettings();
    // A square with a slot cut down from the top, narrower than the
    // underlay's rows are apart: every point in the slot is that close to the
    // outline, which once let travel between sections cut straight across.
    const notched: Point[] = [
      { x: 0, y: 0 },
      { x: 85, y: 0 },
      { x: 85, y: 120 },
      { x: 115, y: 120 },
      { x: 115, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 200 },
      { x: 0, y: 200 },
    ];
    const result = generateRegionStitches([notched], settings, 'fill');
    // Pull compensation widens the shape a little, so stitches run just
    // inside the slot's drawn edge; a crossing goes through the middle.
    const inSlot = (p: Point) => p.x > 89 && p.x < 111 && p.y < 116;
    for (const run of result.runs)
      for (let i = 1; i < run.length; i++)
        for (let t = 0.1; t < 1; t += 0.1) {
          const p = {
            x: run[i - 1].x + (run[i].x - run[i - 1].x) * t,
            y: run[i - 1].y + (run[i].y - run[i - 1].y) * t,
          };
          expect(inSlot(p), `stitch ${i} crosses the slot`).toBe(false);
        }
  });
});
