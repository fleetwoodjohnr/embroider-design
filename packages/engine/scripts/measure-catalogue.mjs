// One JSON line per size, suitable for comparison with another built engine.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const e = await import(
  process.env.REVIEW_ENGINE
    ? pathToFileURL(resolve(process.env.REVIEW_ENGINE)).href
    : '../dist/index.js'
);
for (const shape of e.allShapes()) {
  for (const mm of [10, 15, 20, 25, 30, 40, 60]) {
    const started = performance.now();
    const layers = e.instantiateShape(shape, { x: 0, y: 0, width: mm * 10, height: mm * 10 });
    const p = e.compileDesignDocument({ ...e.createDesignDocument(), layers });
    console.log(
      JSON.stringify({
        id: shape.id,
        mm,
        stitches: p.totalStitches,
        colors: p.colorBlocks,
        jumps: p.quality.jumps,
        trims: p.quality.trims,
        short: p.quality.shortStitches,
        long: p.quality.longStitches,
        empty: p.layers.filter((l) => !l.stitchCount).length,
        ms: Math.round(performance.now() - started),
      }),
    );
  }
}
