// Run with Electron after building the engine. Optional positional filters match catalogue IDs.
// Set BASELINE_ENGINE to a built earlier dist/index.js to include a second, independent compile.
//
// --image <file.png> [--image <file2.png>] reviews uploaded artwork instead of the catalogue:
// each picture is digitized at every size by both engines, exactly as the importer would.
// --preset <id> and --material <id> choose the importer settings (auto, woven40 by default).
import { app, BrowserWindow, nativeImage } from 'electron';
import { mkdir, writeFile, readdir } from 'node:fs/promises';
import { basename, join, resolve, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const out = resolve(process.env.REVIEW_OUT ?? join(root, 'packages/app/sheet-scan/stitch-review'));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : fallback;
};
const images = args.flatMap((a, i) => (args[i - 1] === '--image' ? [resolve(a)] : []));
const filters = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
const preset = option('--preset', 'auto');
const material = option('--material', 'woven40');
const sizes = process.env.REVIEW_SIZES
  ? process.env.REVIEW_SIZES.split(',').map(Number)
  : images.length
    ? [10, 20, 40, 60, 100]
    : [10, 15, 20, 25, 30, 40, 60];
const renderSize = Number(process.env.REVIEW_RENDER_MM ?? (images.length ? 60 : 20));

/** Skia hands back BGRA on little-endian machines; the engine wants RGBA. */
function decode(path) {
  const image = nativeImage.createFromPath(path);
  if (image.isEmpty()) throw Error('Could not decode ' + path);
  const { width, height } = image.getSize();
  const bytes = Buffer.from(image.toBitmap());
  for (let i = 0; i < bytes.length; i += 4) {
    const blue = bytes[i];
    bytes[i] = bytes[i + 2];
    bytes[i + 2] = blue;
  }
  return { data: new Uint8ClampedArray(bytes), width, height };
}

/** What 0.8.4's import worker did, for an engine that predates `digitizeArtwork`. */
function legacyDigitize(e, image, request) {
  const lettering = request.preset === 'text' || (request.preset === 'auto' && e.hasTextLine(image));
  const detail = lettering || request.profile === 'maximum-detail' || request.preset === 'line';
  const p = request.preset;
  const prepared = e.prepareArtwork(
    image,
    request.widthMm,
    detail,
    lettering || p === 'photo' || p === 'logo' || p === 'line' || p === 'legacy' ? false : undefined,
  );
  const recommendation = e.analyzeImageForTrace(prepared.image, request.profile, 'design');
  const settings = e.resolveTraceProfile(request.profile, 'design');
  const result = e.autoDigitizeImage(prepared.image, {
    targetWidth: e.mmToUnits(request.widthMm),
    colors: recommendation.colors,
    backgroundMode: request.backgroundMode,
    trimBackground: true,
    morphology: lettering && p === 'auto' ? 0 : settings.morphology,
    maxDimension: prepared.limit,
    preserveFeatures: !prepared.suppress && p !== 'legacy' && p !== 'photo',
    minDimension: settings.minDimension,
    contourSmoothing: settings.contourSmoothing,
    simplifyPixelRatio: settings.simplifyPixelRatio,
    minRegionAreaMm2: settings.minRegionAreaMm2,
    mergeThreshold: settings.mergeSimilar ? (prepared.suppress ? 65 : 40) : 0,
  });
  if (p !== 'legacy' && p !== 'photo') {
    const groups = e.recoverFacets(result.colors.map((c) => c.regions));
    result.colors.forEach((c, i) => (c.regions = groups[i]));
  }
  return { result, recommendation };
}

function imageLayers(e, result) {
  const settings = e.MATERIAL_SETTINGS[material];
  const adaptive = preset !== 'legacy';
  if (e.layersFromTrace) return e.layersFromTrace(result, { name: 'Artwork', settings, adaptive });
  return result.colors.flatMap((traced, index) =>
    traced.regions.map((region) => ({
      ...e.createImageTraceLayer([region], { name: 'Artwork', index, thread: traced.color }),
      settings,
      adaptive,
    })),
  );
}

function traceSvg(result) {
  const paths = result.colors
    .map((c) => {
      const hex = '#' + [c.color.r, c.color.g, c.color.b].map((v) => v.toString(16).padStart(2, '0')).join('');
      const d = c.regions
        .flatMap((r) => [r.outer, ...r.holes])
        .map((ring) => 'M' + ring.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ') + 'Z')
        .join('');
      const strokes = (c.strokes ?? [])
        .map((s) => `<path fill="none" stroke="${hex}" stroke-width="${Math.max(1, s.width).toFixed(1)}" d="M${s.points.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')}"/>`)
        .join('');
      return `<path fill-rule="evenodd" fill="${hex}" d="${d}"/>${strokes}`;
    })
    .join('');
  const pad = result.width * 0.03;
  return { svg: paths, viewBox: `${-pad} ${-pad} ${result.width + pad * 2} ${result.height + pad * 2}` };
}

function summarize(e, r, extra) {
  const stats = r.pattern.getStatistics();
  return {
    ...extra,
    stitches: r.totalStitches,
    jumps: stats.jumpCount,
    trims: stats.trimCount,
    colors: r.colorBlocks,
    empty: r.layers.filter((l) => !l.stitchCount).length,
    emptyRegions: r.layers.reduce((sum, l) => sum + (l.emptyRegions ?? 0), 0),
    long: r.quality.longStitches,
    short: r.quality.shortStitches,
    coverage: r.quality.coverage ? 1 - r.quality.coverage.uncovered : null,
    warnings: r.quality.checks.filter((c) => c.level === 'warn').map((c) => c.title + (c.detail ? ': ' + c.detail : '')),
  };
}

async function render(window, file, title, rows, url) {
  const data = { title, rows, url };
  await window.webContents.executeJavaScript(`(async()=>{
 const {title,rows,url}=${JSON.stringify(data)};
 document.body.innerHTML='';const h=document.createElement('h1');h.textContent=title;document.body.append(h);
 for(const {summary:s,pattern,svg,viewBox} of rows){
 const r=document.createElement('div');document.body.append(r);
 const warn=(s.warnings||[]).slice(0,3).join(' · ');
 r.innerHTML='<h2>'+s.version+' · '+s.stitches+' stitches · '+s.jumps+' jumps · '+s.trims+' trims · '+s.colors+' color blocks'+(s.coverage!=null?' · '+Math.round(s.coverage*100)+'% covered':'')+'</h2>'+(warn?'<p class="w">'+warn.replace(/</g,'&lt;')+'</p>':'')+'<section><div>Source'+(url?'<img src="'+url+'">':'<p>Native vector</p>')+'</div><div>Geometry<svg viewBox="'+viewBox+'">'+svg+'</svg></div><div>Compiled thread<canvas width="580" height="580"></canvas></div><div>Technical<canvas width="580" height="580"></canvas></div></section>';
 const p=new preview.EmbPattern(pattern);const b=p.getBounds?p.getBounds():null;
 const minX=b?b.minX:0,minY=b?b.minY:0,span=b?Math.max(b.maxX-b.minX,b.maxY-b.minY,1):200;
 const zoom=540/span;const view={zoom,panX:20-minX*zoom,panY:20-minY*zoom};
 Array.from(r.querySelectorAll('canvas')).forEach((c,i)=>preview.drawPattern(c.getContext('2d'),view,p,{technical:!!i,showJumps:!!i}));
 }
 await Promise.all([...document.images].map(i=>i.decode()));
 })()`);
  // The sheet's window is shorter than the canvas: grow it for the capture.
  const [width, height] = window.getContentSize();
  window.setContentSize(1220, 1040);
  await new Promise((ok) => setTimeout(ok, 300));
  const shot = await window.webContents.capturePage({ x: 0, y: 0, width: 1220, height: 1040 });
  await writeFile(join(out, file), shot.toPNG());
  window.setContentSize(width, height);
}

/**
 * One large realistic render per row on a light ground, cropped to
 * `REVIEW_DETAIL` (fractions of the design bounds: x0,y0,x1,y1), for judging
 * stitch-level detail that the sheet's thumbnails cannot show.
 */
async function renderDetail(window, file, row, crop) {
  const [x0, y0, x1, y1] = crop;
  await window.webContents.executeJavaScript(`(()=>{
 document.body.style.margin='0';document.body.style.overflow='hidden';document.body.innerHTML='<canvas width="1220" height="1040" style="display:block;width:1220px;height:1040px;background:#efe9dc"></canvas>';
 const p=new preview.EmbPattern(${JSON.stringify(row.pattern)});const b=p.getBounds();
 const w=(b.maxX-b.minX),h=(b.maxY-b.minY);
 const minX=b.minX+w*${x0},minY=b.minY+h*${y0},spanX=w*${x1 - x0},spanY=h*${y1 - y0};
 const zoom=Math.min(1180/spanX,1000/spanY);const view={zoom,panX:20-minX*zoom,panY:20-minY*zoom};
 preview.drawPattern(document.querySelector('canvas').getContext('2d'),view,p,{technical:false,showJumps:false});
 })()`);
  // The sheet's window is shorter than the canvas: grow it for the capture.
  const [width, height] = window.getContentSize();
  window.setContentSize(1220, 1040);
  await new Promise((ok) => setTimeout(ok, 300));
  const shot = await window.webContents.capturePage({ x: 0, y: 0, width: 1220, height: 1040 });
  await writeFile(join(out, file), shot.toPNG());
  window.setContentSize(width, height);
}

async function run() {
  await mkdir(out, { recursive: true });
  const e = await import(pathToFileURL(join(root, 'packages/engine/dist/index.js')).href);
  const old = process.env.BASELINE_ENGINE
    ? await import(pathToFileURL(resolve(process.env.BASELINE_ENGINE)).href)
    : null;
  const engines = [old, e].filter(Boolean);
  const versionOf = (engine) => (engine === old ? 'Baseline' : 'Candidate');
  const window = new BrowserWindow({
    width: 1280,
    height: images.length ? 1100 : 885,
    useContentSize: true,
    show: true,
    enableLargerThanScreen: true,
    webPreferences: { backgroundThrottling: false },
  });
  await build({
    stdin: {
      contents: `export {drawPattern} from './packages/app/src/renderer/src/canvas/preview-render.ts';export {EmbPattern} from '@embroider-design/engine';`,
      resolveDir: root,
    },
    format: 'iife',
    globalName: 'preview',
    bundle: true,
    outfile: join(out, 'renderer.js'),
  });
  const page = join(out, 'index.html');
  await writeFile(
    page,
    `<!DOCTYPE html><meta charset="utf-8"><style>body{background:#f4f1ea;color:#242e31;margin:28px;font:16px system-ui}section{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;text-align:center}canvas,svg,img{display:block;width:290px;height:290px;margin-top:9px;background:#263033;object-fit:contain}h2{margin:12px 0 4px;font-weight:500}h1{margin:0}.w{margin:0;color:#a5442f;font-size:12px}</style><script src="renderer.js"></script><body></body>`,
  );
  await window.loadFile(page);

  if (images.length) {
    for (const path of images) {
      const image = decode(path);
      const name = basename(path).replace(/\.[^.]+$/, '');
      const rows = [];
      for (const engine of engines) {
        for (const mm of sizes) {
          const start = performance.now();
          const request = {
            preset,
            profile: 'stitch-ready',
            widthMm: mm,
            autoColors: true,
            colors: 6,
            backgroundMode: 'auto',
          };
          const traced = engine.digitizeArtwork
            ? engine.digitizeArtwork(image, request)
            : legacyDigitize(engine, image, request);
          const layers = imageLayers(engine, traced.result);
          const r = engine.compileDesignDocument({ ...engine.createDesignDocument(), layers });
          const summary = summarize(engine, r, {
            image: name,
            version: versionOf(engine),
            mm,
            traceColors: traced.result.colors.length,
            regions: traced.result.colors.reduce((s, c) => s + c.regions.length, 0),
            strokes: traced.result.colors.reduce((s, c) => s + (c.strokes?.length ?? 0), 0),
            traceWarnings: [...traced.recommendation.warnings, ...traced.result.warnings],
            ms: Math.round(performance.now() - start),
          });
          console.log(JSON.stringify(summary));
          if (mm !== renderSize) continue;
          rows.push({ pattern: r.pattern, summary, ...traceSvg(traced.result) });
        }
      }
      await render(window, `${name}-${preset}.png`, `${name} · ${preset} · ${renderSize} mm`, rows, pathToFileURL(path).href);
      if (process.env.REVIEW_DETAIL) {
        const crop = process.env.REVIEW_DETAIL === '1' ? [0, 0, 1, 1] : process.env.REVIEW_DETAIL.split(',').map(Number);
        for (const row of rows) {
          await renderDetail(window, `${name}-${preset}-${row.summary.version.toLowerCase()}-detail.png`, row, crop);
        }
        await window.loadFile(page);
      }
    }
    window.destroy();
    return;
  }

  const art = join(root, 'art/laine-store');
  const files = await readdir(art, { recursive: true });
  const sources = new Map(
    files
      .filter((f) => /[/\\]Icons[/\\].+\.png$/.test(f))
      .map((f) => {
        const [set, file] = f.split(/[/\\]/).slice(-2);
        return [
          'laine-' + set.toLowerCase() + '-' + file.replace(/^\d+-/, '').replace(/\.png$/, ''),
          pathToFileURL(join(art, f)).href,
        ];
      }),
  );
  for (const shape of e
    .allShapes()
    .filter((s) => !filters.length || filters.some((f) => s.id.includes(f)))) {
    const rows = [];
    for (const engine of engines) {
      const template = engine.shapeById(shape.id);
      if (!template) throw Error('Missing ' + shape.id);
      for (const mm of sizes) {
        const start = performance.now();
        const layers = engine.instantiateShape(template, {
          x: 0,
          y: 0,
          width: mm * 10,
          height: mm * 10,
        });
        const r = engine.compileDesignDocument({ ...engine.createDesignDocument(), layers });
        const summary = summarize(engine, r, {
          id: shape.id,
          version: versionOf(engine),
          mm,
          ms: Math.round(performance.now() - start),
        });
        console.log(JSON.stringify(summary));
        if (mm !== renderSize) continue;
        const svg = template.parts
          .map((p) => `<path fill-rule="evenodd" fill="${p.color ?? '#ccc'}" d="${p.d}"/>`)
          .join('');
        rows.push({ pattern: r.pattern, summary, svg, viewBox: '-5 -5 110 110' });
      }
    }
    await render(window, shape.id + '.png', `${shape.name} · ${renderSize} mm`, rows, sources.get(shape.id));
    if (process.env.REVIEW_DETAIL) {
      const crop = process.env.REVIEW_DETAIL === '1' ? [0, 0, 1, 1] : process.env.REVIEW_DETAIL.split(',').map(Number);
      for (const row of rows) {
        await renderDetail(window, `${shape.id}-${row.summary.version.toLowerCase()}-detail.png`, row, crop);
      }
      await window.loadFile(page);
    }
  }
  window.destroy();
}
app
  .whenReady()
  .then(run)
  .then(() => app.exit(0))
  .catch((err) => {
    console.error(err);
    app.exit(1);
  });
