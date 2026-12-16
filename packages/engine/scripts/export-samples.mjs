// Writes the sew-out samples described in docs/physical-validation.md.
// Build the engine first: npm run build -w @embroider-design/engine
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const e = await import(join(root, 'packages/engine/dist/index.js'));
const out = join(root, 'docs/samples');
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const fontFile = (name) => join(root, 'packages/app/resources/fonts', name);
async function font(name) {
  const bytes = await readFile(fontFile(name));
  return e.loadFontFromBuffer(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  );
}

const written = [];
async function save(name, layers, fonts = {}) {
  const document = { ...e.createDesignDocument({ name }), layers };
  const compiled = e.compileDesignDocument(document, {
    resolveFont: (reference) => fonts[reference.path] ?? null,
  });
  for (const format of ['pes', 'dst']) {
    await writeFile(join(out, `${name}.${format}`), e.writePattern(compiled.pattern, format));
  }
  const coverage = compiled.quality.coverage;
  written.push({
    name,
    stitches: compiled.totalStitches,
    colours: compiled.colorBlocks,
    trims: compiled.quality.trims,
    covered: coverage ? `${Math.round((1 - coverage.uncovered) * 100)}%` : '—',
    warnings: compiled.quality.checks.filter((c) => c.level === 'warn').map((c) => c.title),
  });
}

// Lettering ladder: one word at five cap heights, in 40 wt and 60 wt.
const graduate = await font('Graduate-Regular.ttf');
for (const weight of [40, 60]) {
  const settings = e.materialSettings(`woven-cotton-${weight}`);
  let y = 100;
  const layers = [3, 4, 5, 6, 8].map((capMm, index) => {
    const size = e.sizeForCapHeight(graduate.metrics, capMm * 10);
    const layer = e.createTextLayer('HANDSTITCHED', { path: 'graduate', family: 'Graduate' }, size, {
      index,
      settings,
      origin: { x: 100, y },
    });
    y += capMm * 10 * 2.2;
    return layer;
  });
  await save(`lettering-ladder-${weight}wt`, layers, { graduate });
}

// A high-contrast serif monogram, drawn as artwork and digitized from pixels,
// so the image pipeline is what gets sewn. Ultra has thick stems and hairlines.
const ultra = await font('Ultra-Regular.ttf');
function rasterize(rings, width) {
  const box = e.geometry.boundingBoxOfMany(rings);
  const pad = 0.08 * (box.maxX - box.minX);
  const scale = width / (box.maxX - box.minX + pad * 2);
  const height = Math.ceil((box.maxY - box.minY + pad * 2) * scale);
  const data = new Uint8ClampedArray(width * height * 4);
  const ink = [30, 54, 32];
  const paper = [250, 247, 240];
  const SUB = 4;
  const cover = new Float32Array(width * height);
  for (let j = 0; j < height * SUB; j++) {
    const y = box.minY - pad + (j + 0.5) / SUB / scale;
    const xs = [];
    for (const ring of rings)
      for (let i = 0, p = ring.length - 1; i < ring.length; p = i++) {
        const a = ring[p];
        const b = ring[i];
        if (a.y > y !== b.y > y) xs.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil((xs[k] - box.minX + pad) * scale * SUB - 0.5));
      const to = Math.min(
        width * SUB - 1,
        Math.floor((xs[k + 1] - box.minX + pad) * scale * SUB - 0.5),
      );
      for (let i = from; i <= to; i++)
        cover[Math.floor(j / SUB) * width + Math.floor(i / SUB)] += 1 / (SUB * SUB);
    }
  }
  for (let i = 0; i < cover.length; i++)
    for (let c = 0; c < 3; c++) {
      data[i * 4 + c] = Math.round(paper[c] + (ink[c] - paper[c]) * Math.min(1, cover[i]));
      data[i * 4 + 3] = 255;
    }
  return { width, height, data };
}
const monogram = rasterize(e.textToRings(ultra, 'AB', { size: 1000 }).rings, 900);
for (const widthMm of [20, 40, 60]) {
  const { result } = e.digitizeArtwork(monogram, {
    preset: 'auto',
    profile: 'balanced',
    widthMm,
    autoColors: true,
    colors: 2,
    backgroundMode: 'auto',
  });
  await save(
    `monogram-${widthMm}mm`,
    e.layersFromTrace(result, { name: 'Monogram', offset: { x: 100, y: 100 }, adaptive: true }),
  );
}

// Stock shapes at their minimum and recommended sizes, and at 60 mm.
for (const id of [
  'laine-more-seasonal-minis-fall-apple-cider',
  'laine-more-seasonal-minis-spring-kite',
  'laine-dog-profiles-golden-retriever-standing',
]) {
  const shape = e.shapeById(id);
  if (!shape) throw new Error(`Missing ${id}`);
  const sizes = [...new Set([shape.minimumMm, shape.recommendedMm, 60].filter(Boolean))];
  for (const mm of sizes) {
    const layers = e.instantiateShape(shape, { x: 100, y: 100, width: mm * 10, height: mm * 10 });
    await save(`${id.replace(/^laine-[a-z-]*?-minis-|^laine-dog-profiles-/, '')}-${mm}mm`, layers);
  }
}

console.table(written.map(({ warnings, ...row }) => ({ ...row, warnings: warnings.join('; ') })));
await writeFile(join(out, 'samples.json'), JSON.stringify(written, null, 2) + '\n');
console.log(`wrote ${written.length * 2} files to docs/samples`);
