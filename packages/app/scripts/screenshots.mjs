import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog } from 'electron';

/**
 * Takes the README screenshots by driving the real, built app.
 *
 *     npm run build -w @embroider-design/engine
 *     npm run build -w @embroider-design/app
 *     xvfb-run -a -s "-screen 0 1600x1000x24" npx electron packages/app/scripts/screenshots.mjs
 *
 * It starts the app with an empty settings folder, so no one's saved shapes or
 * fonts leak into the pictures, answers the file picker with the sample artwork
 * in docs/screenshots, then clicks through the app the way a person would and
 * saves each step as a PNG next to it.
 */

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, '..');
const output = resolve(appRoot, '..', '..', 'docs', 'screenshots');
const sample = join(output, 'sample-art.svg');
const WIDTH = 1440;
const HEIGHT = 900;

app.setPath('userData', await mkdtemp(join(tmpdir(), 'embroider-shots-')));
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [sample] });

createRequire(import.meta.url)(join(appRoot, 'out', 'main', 'index.js'));

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function mainWindow() {
  for (let i = 0; i < 100; i++) {
    const window = BrowserWindow.getAllWindows()[0];
    if (window) return window;
    await sleep(100);
  }
  throw new Error('The app never opened a window');
}

void app.whenReady().then(async () => {
  try {
    await mkdir(output, { recursive: true });
    const window = await mainWindow();
    window.setContentSize(WIDTH, HEIGHT);
    const run = (code) => window.webContents.executeJavaScript(code, true);
    const waitFor = async (code, what, timeout = 60000) => {
      const started = Date.now();
      while (Date.now() - started < timeout) {
        if (await run(code)) return;
        await sleep(150);
      }
      throw new Error(`Timed out waiting for ${what}`);
    };
    const click = (selector, text) =>
      run(`(() => {
        const all = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const hit = all.find((el) => ${text ? `el.textContent.includes(${JSON.stringify(text)})` : 'true'});
        if (!hit) throw new Error('Nothing to click: ' + ${JSON.stringify(`${selector} ${text ?? ''}`)});
        hit.click();
      })()`);
    const shoot = async (name) => {
      await sleep(600);
      const image = await window.webContents.capturePage();
      await writeFile(join(output, `${name}.png`), image.toPNG());
      console.log(`saved ${name}.png`);
    };

    await waitFor(`document.querySelector('.start-screen') !== null`, 'the start screen');
    // The virtual display may ask for dark; the README leads with light.
    if ((await run(`document.documentElement.dataset.theme`)) === 'dark') {
      await click('.icon-button[aria-label="Switch theme"]');
    }
    await click('.icon-button[aria-label="Fit to window"]');
    await shoot('start');

    await click('.start-option', 'Turn a picture');
    await click('.drop-zone');
    const traced = `document.querySelector('.trace-colors') && !document.querySelector('.trace-busy')`;
    await waitFor(traced, 'the picture to trace');
    // Smaller than the default, to leave room for lettering underneath.
    await run(`(() => {
      const input = [...document.querySelectorAll('.drawer .field')]
        .find((el) => el.textContent.includes('Width on the fabric'))
        .querySelector('input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '62');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    })()`);
    await sleep(400);
    await waitFor(traced, 'the picture to trace again');
    await shoot('picture');

    await click('button.primary', 'Add to design');
    await waitFor(`!document.querySelector('.drawer')`, 'the drawer to close');
    await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', shiftKey: true }))`);
    await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', shiftKey: true }))`);
    await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', shiftKey: true }))`);
    await waitFor(`document.querySelector('.status-chip') !== null`, 'the stitches');
    await shoot('design');

    // The shape library on Pets, scrolled to the traced Laine Store dogs.
    await click('.rail-button', 'Shapes');
    await click('.chip', 'Pets');
    await run(`[...document.querySelectorAll('.shape-card')].find((el) => el.textContent.includes('Golden retriever'))?.scrollIntoView({ block: 'start' })`);
    await shoot('shapes');
    await click('.drawer .icon-button[aria-label="Close"]');

    // Lettering underneath, in a bold face if this machine has one.
    await click('.rail-button', 'Text');
    await waitFor(`!document.body.textContent.includes('Looking for fonts')`, 'the font scan', 180000);
    await click('button.primary', 'Add text to the hoop');
    await waitFor(`document.querySelector('textarea.text-area') !== null`, 'the text inspector');
    await run(`(() => {
      const area = document.querySelector('textarea.text-area');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(area, 'Bloom');
      area.dispatchEvent(new Event('input', { bubbles: true }));
      area.blur();
    })()`);
    await run(`(() => {
      for (const wanted of ['Noto Sans', 'Cantarell', 'DejaVu Sans', 'Ubuntu']) {
        const family = [...document.querySelectorAll('.font-family')].find(
          (el) => el.querySelector('.font-family-name')?.textContent === wanted,
        );
        const bold = family && [...family.querySelectorAll('.chip')].find((el) => /Bold/.test(el.textContent));
        if (bold) { bold.click(); return; }
      }
    })()`);
    for (let i = 0; i < 10; i++) {
      await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true }))`);
    }
    await sleep(1500);
    await shoot('lettering');

    await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
    await click('.segment', 'Stitches');
    await waitFor(`document.querySelector('.preview-canvas') !== null`, 'the stitch view');
    await shoot('stitches');

    await click('.topbar button.primary', 'Export');
    await waitFor(`document.querySelector('dialog[open] .machine-list') !== null`, 'the export dialog');
    await shoot('export');
    await run(`document.querySelector('dialog[open] .modal-footer button').click()`);

    await click('.icon-button[aria-label="Switch theme"]');
    await click('.segment', 'Design');
    await click('.rail-button', 'Layers');
    await shoot('dark');
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    app.exit(process.exitCode ?? 0);
  }
});
