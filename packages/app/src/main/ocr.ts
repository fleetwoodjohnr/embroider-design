import { dialog } from 'electron';
import { stat } from 'node:fs/promises';
import { basename, join, dirname } from 'node:path';
import { createWorker } from 'tesseract.js';

let running = false;
/** Load only locally selected traineddata. Never give Tesseract a language URL. */
export async function recognizeLettering(png: Uint8Array, custom: boolean) {
  if (running || !(png instanceof Uint8Array) || png.length > 48 * 1024 * 1024)
    throw Error('OCR busy or image too large');
  running = true;
  try {
    let file = join(
      dirname(require.resolve('@tesseract.js-data/eng')),
      '4.0.0_best_int',
      'eng.traineddata.gz',
    );
    if (custom) {
      const selected = await dialog.showOpenDialog({
        properties: ['openFile'],
        filters: [{ name: 'Tesseract language', extensions: ['traineddata'] }],
      });
      if (selected.canceled) return null;
      file = selected.filePaths[0];
      if (
        !/^[A-Za-z0-9_]+\.traineddata$/.test(basename(file)) ||
        (await stat(file)).size > 64 * 1024 * 1024
      )
        throw Error('Invalid language file');
    }
    const worker = await createWorker(basename(file).split('.')[0], 1, {
      langPath: dirname(file),
      gzip: !custom,
      cacheMethod: 'none',
      errorHandler: () => undefined,
    });
    try {
      const { data } = await worker.recognize(Buffer.from(png));
      return { text: data.text.trim(), confidence: data.confidence };
    } finally {
      await worker.terminate();
    }
  } finally {
    running = false;
  }
}
