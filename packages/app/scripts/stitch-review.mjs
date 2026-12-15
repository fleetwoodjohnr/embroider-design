// Run with Electron after building the engine. Optional positional filters match catalogue IDs.
// Set BASELINE_ENGINE to a built 0.8.3 dist/index.js to include a second, independent compile.
import { app, BrowserWindow } from 'electron';
import { mkdir, writeFile, readdir } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const out = join(root, 'packages/app/sheet-scan/stitch-review');
const filters = process.argv.slice(2);
const sizes = [10, 15, 20, 25, 30, 40, 60];

async function run() {
  await mkdir(out, { recursive: true });
  const e = await import(pathToFileURL(join(root, 'packages/engine/dist/index.js')).href);
  const old = process.env.BASELINE_ENGINE
    ? await import(pathToFileURL(resolve(process.env.BASELINE_ENGINE)).href)
    : null;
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
  const window = new BrowserWindow({
    width: 1280,
    height: 885,
    useContentSize: true,
    show: true,
    enableLargerThanScreen:true,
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
    `<!DOCTYPE html><meta charset="utf-8"><style>body{background:#f4f1ea;color:#242e31;margin:28px;font:16px system-ui}section{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;text-align:center}canvas,svg,img{display:block;width:290px;height:290px;margin-top:9px;background:#263033;object-fit:contain}h2{margin:12px 0;font-weight:500}h1{margin:0}</style><script src="renderer.js"></script><body></body>`,
  );
  await window.loadFile(page);
  window.setContentSize(1280,885);
  for (const shape of e
    .allShapes()
    .filter((s) => !filters.length || filters.some((f) => s.id.includes(f)))) {
    const rows = [];
    for (const engine of [old, e].filter(Boolean)) {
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
        const stats = r.pattern.getStatistics();
        const version = engine === old ? '0.8.3' : 'Candidate';
        const summary = {
          id: shape.id,
          version,
          mm,
          stitches: r.totalStitches,
          jumps: stats.jumpCount,
          trims: stats.trimCount,
          colors: r.colorBlocks,
          empty: r.layers.filter((l) => !l.stitchCount).length,
          long: r.quality.longStitches,
          short: r.quality.shortStitches,
          ms: Math.round(performance.now() - start),
        };
        console.log(JSON.stringify(summary));
        if (mm !== 20) continue;
        const svg = template.parts
          .map((p) => `<path fill-rule="evenodd" fill="${p.color ?? '#ccc'}" d="${p.d}"/>`)
          .join('');
        rows.push({ pattern: r.pattern, summary, svg });
      }
    }
    const data = { name: shape.name, rows, url: sources.get(shape.id) };
    await window.webContents.executeJavaScript(`(async()=>{
 const {name,rows,url}=${JSON.stringify(data)};
 document.body.innerHTML='';const h=document.createElement('h1');h.textContent=name+' · 20 mm';document.body.append(h);
 for(const {summary:s,pattern,svg} of rows){
 const r=document.createElement('div');document.body.append(r);
 r.innerHTML='<h2>'+s.version+' · '+s.stitches+' stitches · '+s.jumps+' jumps · '+s.trims+' trims · '+s.colors+' color blocks</h2><section><div>Source'+(url?'<img src="'+url+'">':'<p>Native vector</p>')+'</div><div>Geometry<svg viewBox="-5 -5 110 110">'+svg+'</svg></div><div>Compiled thread<canvas width="580" height="580"></canvas></div><div>Technical<canvas width="580" height="580"></canvas></div></section>';
 Array.from(r.querySelectorAll('canvas')).forEach((c,i)=>preview.drawPattern(c.getContext('2d'),{zoom:2.6,panX:30,panY:30},new preview.EmbPattern(pattern),{technical:!!i,showJumps:!!i}));
 }
 await Promise.all([...document.images].map(i=>i.decode()));
 })()`);
    await new Promise((ok) => setTimeout(ok, 300));
    await writeFile(join(out, shape.id + '.png'), (await window.webContents.capturePage()).toPNG());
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
