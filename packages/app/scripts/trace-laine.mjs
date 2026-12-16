import {finalize} from './finalize-templates.mjs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { app, BrowserWindow, nativeImage } from 'electron';

/**
 * Traces the Laine Store icons in art/laine-store into the shipped catalogue.
 *
 *     npm run build -w @embroider-design/engine
 *     xvfb-run -a npx electron packages/app/scripts/trace-laine.mjs
 *
 * Writes packages/engine/src/library/data/laine.generated.ts, and review
 * sheets (each original beside its trace) to packages/app/sheet-scan/
 * laine-review/, which is gitignored. Re-run it when the tracer improves.
 *
 * Electron rather than Node for the same reason as scan-sheets.mjs: it already
 * ships a PNG decoder, and the engine takes decoded pixels.
 *
 * Give words to trace only the icons whose path contains one of them, for
 * tuning: that writes the review sheets and leaves the catalogue alone.
 * --review redraws the sheets from the catalogue already written.
 */
const filters = process.argv.slice(2).filter((argument) => !argument.startsWith('-'));
const reviewOnly = process.argv.includes('--review');

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..', '..');
const artDirectory = join(root, 'art', 'laine-store');
const output = join(root, 'packages', 'engine', 'src', 'library', 'data', 'laine.generated.ts');
const reviewDirectory = join(root, 'packages', 'app', 'sheet-scan', 'laine-review');

const PET_SETS = new Set(['pets-and-animals', 'dog-profiles', 'dogs-at-play', 'small-pets']);

/**
 * Sets drawn with real shading: fur, folds, light on a curve. Even flattened,
 * the tracer spent its threads on shades of one surface and sewed them as
 * patches, so these merge colours up to 80 apart rather than 40. Flat art
 * keeps 40, or a small accent (a blue bow on green leaves) merges away.
 */
const SHADED_SETS = new Set([...PET_SETS, 'holidays', 'life-events-and-occasions', 'seasons']);

/**
 * Per-icon trace settings, by id, for icons the defaults do not suit.
 *
 * `split` is the correction a digitizer makes by hand when two objects share
 * a traced colour that no threshold separates: regions of a thread whose
 * centre lies in `box` (authoring units, 0-100: [minX, minY, maxX, maxY]) move
 * to a thread of their own, sewn straight after the one they came from.
 * `from` lists traced colours, matched within a small distance so a re-trace
 * that shifts a shade slightly still finds them.
 */
const OVERRIDES = {
  // The photographed apple is the cider's brown and its leaves the bands'
  // blue-grey, within the cream's own spread of shades: a red apple and green
  // leaves, as drawn, need a hand correction.
  'laine-more-seasonal-minis-fall-apple-cider': {
    split: [
      { from: ['#b06d4b'], box: [18, 56, 56, 90], to: '#b5452f', name: 'Apple' },
      { from: ['#949c9f', '#848881'], box: [16, 44, 58, 60], to: '#6e8b3d', name: 'Leaves' },
    ],
  },
  // At 80 the tail's orange, gold and red feathers become one brown, the
  // tree's ornaments go green, and the rocking horse's saddle goes tan.
  'laine-holidays-thanksgiving': { mergeThreshold: 40 },
  'laine-holidays-christmas': { mergeThreshold: 40 },
  'laine-life-events-and-occasions-new-baby': { mergeThreshold: 40 },
  // A curly coat spans more shades than 80 folds together.
  'laine-pets-and-animals-doodle-trot': { mergeThreshold: 100 },
};

/** Filename keyword → catalogue category, first match wins. */
const CATEGORY_RULES = [
  [/sailboat/, 'nautical'],
  [/\bpet\b/, 'pets'],
  [/halloween/, 'halloween'],
  [/christmas|winter/, 'christmas'],
  [/valentine/, 'valentine'],
  [/easter|spring/, 'easter'],
  [/thanksgiving|fall/, 'thanksgiving'],
  [/independence|fourth-of-july/, 'patriotic'],
  [/hanukkah/, 'jewish'],
  [/summer/, 'summer'],
  [/birthday/, 'birthday'],
  [/graduation|school/, 'school'],
  [/engagement|wedding|anniversary|bridal|just-married/, 'wedding'],
];

const PHRASES = [
  ['new-years', "New Year's"],
  ['st-patricks', "St Patrick's"],
  ['valentines-day', "Valentine's Day"],
  ['mothers-day', "Mother's Day"],
  ['fathers-day', "Father's Day"],
  ['fourth-of-july', 'Fourth of July'],
  ['independence-day', 'Independence Day'],
  ['lunar-new-year', 'Lunar New Year'],
];
const PROPER = new Set([
  'easter', 'christmas', 'hanukkah', 'diwali', 'kwanzaa', 'eid', 'thanksgiving', 'halloween',
  'valentine', 'bernese', 'labrador', 'french', 'cavalier',
]);

function displayName(slug) {
  let text = slug;
  for (const [phrase, display] of PHRASES) text = text.replace(phrase, display.replace(/ /g, '_'));
  const words = text.split('-').map((word) => (PROPER.has(word) ? word[0].toUpperCase() + word.slice(1) : word));
  const joined = words.join(' ').replace(/_/g, ' ');
  return joined[0].toUpperCase() + joined.slice(1);
}

function categoryFor(set, slug) {
  if (PET_SETS.has(set)) return 'pets';
  for (const [pattern, category] of CATEGORY_RULES) if (pattern.test(slug)) return category;
  return 'celebrations';
}

/** Skia hands back BGRA on little-endian machines; the engine wants RGBA. */
function decode(path) {
  const image = nativeImage.createFromPath(path);
  if (image.isEmpty()) return null;
  const { width, height } = image.getSize();
  const bytes = Buffer.from(image.toBitmap());
  for (let i = 0; i < bytes.length; i += 4) {
    const blue = bytes[i];
    bytes[i] = bytes[i + 2];
    bytes[i + 2] = blue;
  }
  return { data: new Uint8ClampedArray(bytes), width, height };
}

async function findIcons() {
  const icons = [];
  for (const pack of (await readdir(artDirectory, { withFileTypes: true })).filter((e) => e.isDirectory())) {
    const iconRoot = join(artDirectory, pack.name, 'Icons');
    for (const set of await readdir(iconRoot, { withFileTypes: true })) {
      if (!set.isDirectory()) continue;
      for (const file of (await readdir(join(iconRoot, set.name))).sort()) {
        if (!file.endsWith('.png')) continue;
        icons.push({ path: join(iconRoot, set.name, file), set: set.name.toLowerCase(), file });
      }
    }
  }
  return icons.sort((a, b) => a.path.localeCompare(b.path));
}

function slugOf(icon) {
  return icon.file.replace(/^\d+-/, '').replace(/\.png$/, '');
}

/**
 * The tracer's path data, smaller: 120 icons at full precision came to 6.5 MB.
 * Simplified to 0.12 units (0.07 mm at 60 mm), one decimal, and implicit
 * linetos, which parsePathData reads per the SVG spec.
 */
function compact(engine, d) {
  const rings = [];
  for (const subpath of engine.parsePathData(d)) {
    const original = [subpath.start, ...subpath.segments.map((s) => s.to)];
    const simplified = engine.geometry.simplifyPolygon(original, 0.12);
    const points = simplified.length >= 3 && Math.abs(engine.geometry.polygonArea(simplified)-engine.geometry.polygonArea(original)) < engine.geometry.polygonArea(original)*0.03 ? simplified : original;
    if (points.length < 3) continue;
    rings.push(`M${points.map((p) => `${+p.x.toFixed(2)} ${+p.y.toFixed(2)}`).join(' ')}Z`);
  }
  return rings.join('');
}

function hexDistance(a, b) {
  const channel = (hex, i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return Math.hypot(...[0, 1, 2].map((i) => channel(a, i) - channel(b, i)));
}

/** Applies an override's `split` corrections to traced parts. */
function splitParts(engine, parts, corrections = []) {
  let out = parts;
  for (const { from, box, to, name } of corrections) {
    const [minX, minY, maxX, maxY] = box;
    const next = [];
    for (const part of out) {
      if (!from.some((hex) => hexDistance(hex, part.color ?? '#000000') < 24)) {
        next.push(part);
        continue;
      }
      const rings = engine.parsePathData(part.d).map((sub) => [sub.start, ...sub.segments.map((seg) => seg.to)]);
      const keep = [];
      const move = [];
      for (const region of engine.geometry.groupRingsIntoRegions(rings)) {
        const c = engine.geometry.polygonCentroid(region.outer);
        const inside = c.x >= minX && c.x <= maxX && c.y >= minY && c.y <= maxY;
        (inside ? move : keep).push(region.outer, ...region.holes);
      }
      if (keep.length) next.push({ ...part, d: engine.pathDataFromRings(keep, 2) });
      const moved = next.find((p) => p.color === to);
      if (move.length && moved) moved.d += ' ' + engine.pathDataFromRings(move, 2);
      else if (move.length) next.push({ ...part, name: name ?? part.name, color: to, d: engine.pathDataFromRings(move, 2) });
    }
    out = next;
  }
  return out;
}

const SIZE_STEPS = [20, 25, 30, 35, 40, 45, 50, 60, 70, 80];

/**
 * The width a stock icon sews best from, and below which it loses detail.
 * The minimum is the stitchability estimate. The recommendation is measured:
 * from that estimate up, the first size at which the compiled icon has no
 * fabric-side warning — bare artwork, crowded or tiny stitches.
 */
function shapeSizes(engine, shape) {
  const scale = 6;
  const colors = shape.parts.map((part) => ({
    regions: engine.geometry.groupRingsIntoRegions(
      engine.parsePathData(part.d).map((sub) =>
        [sub.start, ...sub.segments.map((seg) => seg.to)].map((p) => ({ x: p.x * scale, y: p.y * scale })),
      ),
    ),
  }));
  const report = engine.assessStitchability({ colors, width: 600 });
  const estimate = Math.max(20, report.recommendedWidthMm);
  const clean = (mm) => {
    const layers = engine.instantiateShape(shape, { x: 0, y: 0, width: mm * 10, height: mm * 10 });
    const compiled = engine.compileDesignDocument({ ...engine.createDesignDocument(), layers });
    return !compiled.quality.checks.some((check) => check.level === 'warn' && check.risk === 'physical');
  };
  const recommendedMm =
    SIZE_STEPS.find((mm) => mm >= estimate && clean(mm)) ?? SIZE_STEPS[SIZE_STEPS.length - 1];
  return {
    recommendedMm,
    minimumMm: Math.min(Math.max(20, report.minimumWidthMm || 20), recommendedMm),
  };
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * Draws the review sheets, 20 icons each, original beside trace.
 *
 * One page, refilled for each sheet, in a shown window: capturing a hidden
 * one a second time never returns under xvfb.
 */
async function renderReviews(traced) {
  const window = new BrowserWindow({ width: 1500, height: 860 });
  const page = join(reviewDirectory, 'review.html');
  await writeFile(page, `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;padding:8px;background:#f3efe8;font:12px system-ui;display:grid;grid-template-columns:repeat(5,1fr);gap:8px}
    figure{margin:0;background:#fff;border-radius:6px;padding:6px}
    .pair{display:grid;grid-template-columns:1fr 1fr;gap:4px}
    img,svg{width:136px;height:136px;background:#fbf9f6}
    figcaption{margin-top:4px;color:#333}</style><body></body>`);
  await window.loadFile(page);
  for (let start = 0; start < traced.length; start += 20) {
    const cells = traced
      .slice(start, start + 20)
      .map(({ path, shape, stats }) => {
        const paths = shape.parts
          .map((part) => `<path d="${part.d}" fill="${part.color}" fill-rule="evenodd"/>`)
          .join('');
        return `<figure><div class="pair"><img src="${pathToFileURL(path).href}">` +
          `<svg viewBox="-2 -2 104 104">${paths}</svg></div>` +
          `<figcaption>${shape.name} · ${shape.category}<br>${stats}</figcaption></figure>`;
      })
      .join('');
    await window.webContents.executeJavaScript(
      `document.body.innerHTML = ${JSON.stringify(cells)};
       Promise.all([...document.images].map((image) => image.decode().catch(() => {})))`,
    );
    await sleep(300);
    const image = await window.webContents.capturePage();
    await writeFile(join(reviewDirectory, `review-${start / 20 + 1}.png`), image.toPNG());
  }
  window.destroy();
}

void app.whenReady().then(async () => {
  let failed = false;
  try {
    const engine = await import(pathToFileURL(join(root, 'packages', 'engine', 'dist', 'index.js')).href);
    const placement = { x: 50, y: 50, width: 600, height: 600 }; // 60 mm, as the catalogue tests use
    await mkdir(reviewDirectory, { recursive: true });

    if (reviewOnly) {
      const source = await readFile(output, 'utf8');
      const shapes = JSON.parse(source.slice(source.indexOf('= [') + 2, source.lastIndexOf(';')));
      const paths = new Map((await findIcons()).map((icon) => [`laine-${icon.set}-${slugOf(icon)}`, icon.path]));
      await renderReviews(
        shapes.map((shape) => ({ path: paths.get(shape.id), shape, stats: `${shape.parts.length} colours` })),
      );
      console.log(`review sheets in ${relative(root, reviewDirectory)}`);
      return;
    }

    const traced = [];
    const icons = (await findIcons()).filter(
      (icon) => filters.length === 0 || filters.some((word) => icon.path.includes(word)),
    );
    for (const icon of icons) {
      const slug = slugOf(icon);
      const id = `laine-${icon.set}-${slug}`;
      const decoded = decode(icon.path);
      if (!decoded) throw new Error(`could not decode ${icon.path}`);
      // The art is a picture of stitches, lit row by row: traced as it is,
      // every row became a streak to sew. Flatten that before choosing threads.
      const image = engine.prepareArtwork(decoded, 60, true, true).image;
      const recommendation = engine.analyzeImageForTrace(image, 'stitch-ready', 'library-icon');
      const category = categoryFor(icon.set, slug);
      const name = displayName(slug);
      const keywords = [...new Set([...slug.split('-'), category, 'laine'])];
      const { split, ...override } = OVERRIDES[id] ?? {};
      const shape = engine.libraryShapeFromImage(image, {
        name,
        profile: 'stitch-ready',
        colors: recommendation.colors,
        keywords,
        mergeThreshold: SHADED_SETS.has(icon.set) ? 80 : 65,
        // Sub-pixel contours, faired between corners: thread texture is not
        // the artwork's edge, and a staircase is not either.
        contours: 'field',
        ...override,
      });
      if (!shape) throw new Error(`${id} traced to nothing`);

      // Drop any part too small to sew at 60 mm, so no placed icon carries an
      // empty layer. Repeat, as removing one part can change the box the
      // others are scaled into.
      let parts = splitParts(engine, shape.parts, split)
        .map((part) => ({ ...part, d: compact(engine, part.d) }))
        .filter((part) => part.d.length > 0);
      if (filters.length > 0) {
        console.log(`  ${recommendation.colors} recommended, traced ${parts.map((part) => `${part.color}:${part.d.length}`).join(' ')}`);
      }
      for (;;) {
        const document = {
          ...engine.createDesignDocument({ name }),
          layers: engine.instantiateShape({ ...shape, parts }, placement),
        };
        const compiled = engine.compileDesignDocument(document);
        const stitched = new Map(compiled.layers.map((layer) => [layer.layerId, layer.stitchCount]));
        const keep = parts.filter((_, index) => stitched.get(document.layers[index].id) > 0);
        if (keep.length === parts.length || keep.length === 0) {
          traced.push({
            path: icon.path,
            shape: { id, name, category, keywords, parts },
            stats: `${parts.length} colours · ${compiled.totalStitches} st · ${compiled.quality.checks.filter((c) => c.level === 'warn').map((c) => c.title).join(', ') || 'ready'}`,
          });
          break;
        }
        parts = keep;
      }
      const entry = traced[traced.length - 1];
      console.log(`${id.padEnd(62)} ${entry.stats}`);
    }

    if (filters.length === 0) {
      const shapes = traced.map(({ shape }) => {
        const finished = finalize(engine, shape);
        return { ...finished, ...shapeSizes(engine, finished) };
      });
      const source = `/*
 * Generated by packages/app/scripts/trace-laine.mjs from art/laine-store.
 * Do not edit: change the script or the art and run it again.
 *
 * Icon artwork by The Laine Store, contributed under the MIT licence.
 */
import type { LibraryShape } from '../types.js';

export const LAINE_SHAPES: readonly LibraryShape[] = ${JSON.stringify(shapes)};
`;
      await writeFile(output, source);
      console.log(`\nwrote ${shapes.length} shapes, ${(source.length / 1024).toFixed(0)} KB, to ${relative(root, output)}`);
    }

    await renderReviews(traced);
    console.log(`review sheets in ${relative(root, reviewDirectory)}`);
  } catch (error) {
    console.error(error);
    failed = true;
  } finally {
    app.exit(failed ? 1 : 0);
  }
});
