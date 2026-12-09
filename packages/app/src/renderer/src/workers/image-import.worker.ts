/// <reference lib="webworker" />

import {
  analyzeImageForTrace,
  autoDigitizeImage,
  cropSheetSelection,
  libraryShapeFromImage,
  mmToUnits,
  resolveTraceProfile,
  scanIconSheet,
  sliceSheetGrid,
  type LibraryShape,
  type SheetScan,
} from '@embroider-design/engine';
import type {
  ImageImportWorkerRequest,
  ImageImportWorkerResponse,
  SheetCellDescriptor,
} from './image-import-types.js';

const worker = self as unknown as DedicatedWorkerGlobalScope;

/** `mergeSimilarColors`' default: closer than any two threads you could buy. */
const MERGE_THRESHOLD = 40;

function send(message: ImageImportWorkerResponse): void {
  worker.postMessage(message);
}

function scanFor(
  request: Extract<ImageImportWorkerRequest, { type: 'scan-sheet' | 'import-sheet' }>,
): SheetScan {
  const options = {
    ...(request.separation === undefined ? {} : { separation: request.separation }),
    ...(request.backgroundTolerance === undefined
      ? {}
      : { backgroundTolerance: request.backgroundTolerance }),
    minCellFraction: request.minCellFraction,
  };
  return request.detection === 'grid'
    ? sliceSheetGrid(request.image, request.rows, request.columns, options)
    : scanIconSheet(request.image, options);
}

worker.onmessage = (event: MessageEvent<ImageImportWorkerRequest>) => {
  const request = event.data;
  try {
    if (request.type === 'trace-design') {
      const recommendation = analyzeImageForTrace(request.image, request.profile, 'design');
      const settings = resolveTraceProfile(request.profile, 'design');
      const result = autoDigitizeImage(request.image, {
        targetWidth: mmToUnits(request.widthMm),
        colors: request.autoColors ? recommendation.colors : request.colors,
        backgroundMode: request.backgroundMode,
        trimBackground: request.backgroundMode !== 'keep',
        morphology: request.smoothing ?? settings.morphology,
        maxDimension: settings.maxDimension,
        minDimension: settings.minDimension,
        contourSmoothing: settings.contourSmoothing,
        simplifyPixelRatio: settings.simplifyPixelRatio,
        minRegionAreaMm2: settings.minRegionAreaMm2,
        mergeThreshold: (request.mergeSimilar ?? settings.mergeSimilar) ? MERGE_THRESHOLD : 0,
      });
      send({ id: request.id, type: 'design-result', result, recommendation });
      return;
    }

    if (request.type === 'scan-sheet') {
      const scan = scanFor(request);
      const cells: SheetCellDescriptor[] = scan.cells.map(({ crop: _crop, ...cell }) => cell);
      send({ id: request.id, type: 'sheet-result', scan: { ...scan, cells } });
      return;
    }

    const scan = scanFor(request);
    const settings = resolveTraceProfile(request.profile, 'library-icon');
    const shapes: LibraryShape[] = [];
    let skipped = 0;
    for (let index = 0; index < request.selections.length; index++) {
      const selection = request.selections[index];
      const detected =
        selection.edited || selection.detectedIndex === undefined
          ? undefined
          : scan.cells.find((cell) => cell.index === selection.detectedIndex);
      const crop = detected
        ? detected.crop()
        : cropSheetSelection(request.image, selection.sourceBox, { background: scan.background });
      const recommendation = request.autoColors
        ? analyzeImageForTrace(crop, request.profile, 'library-icon')
        : null;
      const shape = libraryShapeFromImage(crop, {
        name: `${request.baseName || 'Icon'} ${index + 1}`,
        profile: request.profile,
        colors: recommendation?.colors ?? request.colors,
        mergeSimilar: settings.mergeSimilar,
        backgroundMode: request.backgroundMode,
        ...(request.collection ? { collection: request.collection } : {}),
      });
      if (shape) shapes.push(shape);
      else skipped++;
      send({
        id: request.id,
        type: 'sheet-progress',
        done: index + 1,
        total: request.selections.length,
      });
    }
    send({ id: request.id, type: 'sheet-imported', shapes, skipped });
  } catch (error) {
    send({
      id: request.id,
      type: 'error',
      message: error instanceof Error ? error.message : 'Image processing failed.',
    });
  }
};

export {};
