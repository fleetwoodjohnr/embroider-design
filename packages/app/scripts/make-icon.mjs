import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow } from 'electron';

/**
 * Renders `resources/icon.svg` to every PNG the app ships.
 *
 *     npm run icon -w @embroider-design/app
 *
 * - `resources/icon.png` (512 px): the window icon, and the source
 *   electron-builder turns into the Windows `.ico`.
 * - `resources/icons/<n>x<n>.png`: the Linux icon theme sizes the .deb, .rpm
 *   and AppImage install, so the launcher never has to scale a single bitmap.
 *
 * Run under Electron rather than Node, borrowing Chromium's SVG renderer
 * instead of adding an image library to the build. Each size is rasterised
 * from the vector at that size, not scaled down from the largest one, which is
 * what keeps the 16 px icon sharp.
 */

const here = dirname(fileURLToPath(import.meta.url));
const resources = join(here, '..', 'resources');
const SIZES = [16, 24, 32, 48, 64, 128, 256, 512];

async function render(window, svg, size) {
  const source = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  const png = await window.webContents.executeJavaScript(`(async () => {
    const image = new Image();
    image.src = ${JSON.stringify(source)};
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = ${size};
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, ${size}, ${size});
    return canvas.toDataURL('image/png');
  })()`);
  return Buffer.from(png.slice(png.indexOf(',') + 1), 'base64');
}

// Not a top-level `await app.whenReady()`: in an ES module entry, `ready`
// fires only after the module finishes evaluating, so that await never returns.
void app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false });
  await window.loadURL('data:text/html,<!doctype html><title>icon</title>');
  const svg = readFileSync(join(resources, 'icon.svg'), 'utf8');

  mkdirSync(join(resources, 'icons'), { recursive: true });
  for (const size of SIZES) {
    const png = await render(window, svg, size);
    writeFileSync(join(resources, 'icons', `${size}x${size}.png`), png);
    if (size === 512) writeFileSync(join(resources, 'icon.png'), png);
    console.log(`icon ${size}x${size}: ${png.length} bytes`);
  }
  app.quit();
});
