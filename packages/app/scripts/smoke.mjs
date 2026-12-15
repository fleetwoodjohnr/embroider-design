import { mkdtemp, readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog } from 'electron';

/**
 * A click-through of the built app, for the paths no unit test reaches: the
 * in-app dialogs, the shape library, export and re-import, save and reopen.
 *
 *     npm run build -w @embroider-design/engine
 *     npm run build -w @embroider-design/app
 *     xvfb-run -a npx electron packages/app/scripts/smoke.mjs
 *
 * Runs with an empty settings folder and answers every file dialog itself,
 * so it touches nothing of the user's. Prints one line per check and exits
 * non-zero if any failed.
 */

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, '..');
const sample = resolve(appRoot, '..', '..', 'docs', 'screenshots', 'sample-art.svg');
const work = await mkdtemp(join(tmpdir(), 'embroider-smoke-'));
app.setPath('userData', join(work, 'settings'));

let nextOpen = sample;
let nextSave = '';
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [nextOpen] });
dialog.showSaveDialog = async () => ({ canceled: false, filePath: nextSave });
dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false }); // "Don't save"

createRequire(import.meta.url)(join(appRoot, 'out', 'main', 'index.js'));

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
let failures = 0;
function check(ok, what) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`);
  if (!ok) failures++;
}

void app.whenReady().then(async () => {
  try {
    let window;
    while (!(window = BrowserWindow.getAllWindows()[0])) await sleep(100);
    window.setContentSize(1440, 900);
    const contents = window.webContents;
    const run = (code) => contents.executeJavaScript(code, true);
    const waitFor = async (code, what, timeout = 60000) => {
      const started = Date.now();
      while (Date.now() - started < timeout) {
        if (await run(code)) return true;
        await sleep(150);
      }
      check(false, `timed out waiting for ${what}`);
      return false;
    };
    const click = (selector, text) =>
      run(`(() => {
        const hit = [...document.querySelectorAll(${JSON.stringify(selector)})].find((el) =>
          ${text ? `el.textContent.includes(${JSON.stringify(text)})` : 'true'});
        if (hit) hit.click();
        return Boolean(hit);
      })()`);
    const menu = (command) => contents.send('menu:command', command);
    const type = async (text) => {
      for (const char of text) contents.sendInputEvent({ type: 'char', keyCode: char });
      contents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
      contents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
      await sleep(300);
    };
    const toastSays = (text) =>
      waitFor(`[...document.querySelectorAll('.toast')].some((t) => t.textContent.includes(${JSON.stringify(text)}))`, `a toast saying "${text}"`);
    const layerCount = () =>
      run(`(() => { const s = document.querySelector('.status-bar').textContent; return s; })()`);

    await waitFor(`document.querySelector('.start-screen') !== null`, 'the start screen');
    window.focus();

    // A picture becomes layers.
    await click('.start-option', 'Turn a picture');
    await click('.drop-zone');
    await waitFor(`document.querySelector('.trace-colors') && !document.querySelector('.trace-busy')`, 'the trace');
    await click('button.primary', 'Add to design');
    check(await toastSays('Added'), 'a picture is added to the design');
    await waitFor(`document.querySelector('.status-chip') !== null`, 'the stitch check');

    // Save as a shape: the name dialog must take typing and Enter.
    menu('save-custom-shape');
    await waitFor(`document.querySelector('dialog[open] input') !== null`, 'the name dialog');
    check(
      await run(`document.activeElement === document.querySelector('dialog[open] input')`),
      'the name dialog starts in its text field',
    );
    await type('Smoke cactus');
    check(await toastSays('Smoke cactus'), 'Save as a shape names the shape from the dialog');

    // Rename it from the shape library's ⋯ menu.
    await click('.rail-button', 'Shapes');
    await click('.chip', 'My shapes');
    await waitFor(`[...document.querySelectorAll('.shape-name')].some((el) => el.textContent === 'Smoke cactus')`, 'the saved shape');
    await run(`(() => {
      const card = [...document.querySelectorAll('.shape-card-wrap')].find((el) => el.textContent.includes('Smoke cactus'));
      card.querySelector('.shape-card-tools button').click();
    })()`);
    const menuInside = await run(`(() => {
      const menu = document.querySelector('.shape-card-tools .menu');
      const box = menu.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + 4, box.top + 4);
      return box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight && menu.contains(top);
    })()`);
    check(menuInside, 'the shape ⋯ menu shows in full, on top');
    await click('.menu-item', 'Rename');
    await waitFor(`document.querySelector('dialog[open] input') !== null`, 'the rename dialog');
    await type('Renamed cactus');
    check(
      await waitFor(`[...document.querySelectorAll('.shape-name')].some((el) => el.textContent === 'Renamed cactus')`, 'the new name'),
      'Rename renames a saved shape',
    );

    // A traced Laine Store icon is found by search, placed, and stitched.
    await run(`document.querySelector('.shape-search').focus()`);
    for (const char of 'golden retriever') contents.sendInputEvent({ type: 'char', keyCode: char });
    check(
      await waitFor(`[...document.querySelectorAll('.shape-name')].some((el) => el.textContent === 'Golden retriever standing')`, 'the golden retriever'),
      'search finds a Laine Store icon',
    );
    await click('.shape-card', 'Golden retriever standing');
    await click('.drawer .icon-button[aria-label="Close"]');
    const unplaced = await layerCount();
    const spot = await run(`(() => {
      const box = document.querySelector('.design-canvas').getBoundingClientRect();
      return { x: Math.round(box.left + box.width * 0.4), y: Math.round(box.top + box.height * 0.4) };
    })()`);
    contents.sendInputEvent({ type: 'mouseDown', x: spot.x, y: spot.y, button: 'left', clickCount: 1 });
    contents.sendInputEvent({ type: 'mouseUp', x: spot.x, y: spot.y, button: 'left', clickCount: 1 });
    check(
      await waitFor(`document.querySelector('.status-bar').textContent !== ${JSON.stringify(unplaced)}`, 'the placed icon'),
      'a placed Laine Store icon adds stitches',
    );

    // Export a PES, then read it back in.

    nextSave = join(work, 'smoke.pes');
    await waitFor(`document.querySelector('.topbar button.primary:enabled') !== null`, 'compilation of placed layers');
    const before = await layerCount();
    await click('.topbar button.primary', 'Export');
    await waitFor(`document.querySelector('dialog[open] .machine-list') !== null`, 'the export dialog');
    await waitFor(`document.querySelector('dialog[open] .modal-footer button.primary:enabled') !== null`, 'the latest compile before export');
    await click('dialog[open] .modal-footer button.primary');
    check(await toastSays('Saved'), 'Export writes a file');
    const pes = await stat(nextSave).catch(() => null);
    check(Boolean(pes && pes.size > 100), 'the PES file is on disk');
    nextOpen = nextSave;
    menu('import-embroidery');
    check(await toastSays('stitches from smoke.pes'), 'the exported PES reads back in');

    // Save the design, then open it again.
    nextSave = join(work, 'smoke');
    menu('save');
    check(await toastSays('Saved to'), 'Save writes the design');
    const saved = await readFile(`${nextSave}.embd`, 'utf8').catch(() => '');
    check(saved.includes('"layers"'), 'a save without an extension still gets .embd');
    nextOpen = `${nextSave}.embd`;
    menu('open');
    check(await toastSays('Opened smoke.embd'), 'the saved design opens');
    await waitFor(`document.querySelector('.topbar button.primary:enabled') !== null`, 'the reopened compile');
    check(saved.includes('"kind": "stitch"') && (await layerCount()) !== before, 'the reopened design has the imported stitches too');
  } catch (error) {
    console.error(error);
    failures++;
  } finally {
    console.log(failures === 0 ? 'smoke: all passed' : `smoke: ${failures} failed`);
    app.exit(failures === 0 ? 0 : 1);
  }
});
