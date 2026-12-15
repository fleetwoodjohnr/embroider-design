import type {
  ArtworkPreset,
  AutoDigitizeResult,
  BoundingBox,
  ImageBackgroundMode,
  ImageTraceProfile,
  LibraryShape,
  RgbaImage,
  SheetScan,
  StitchabilityReport,
  TraceRecommendation,
} from '@embroider-design/engine';

export interface SheetCellDescriptor {
  index: number;
  box: BoundingBox;
  sourceBox: BoundingBox;
  pixelCount: number;
  likelyLabel: boolean;
  labelReason?: string;
}

export type ImageImportWorkerRequest =
  | {
      id: number;
      type: 'trace-design';
      image: RgbaImage;
      profile: ImageTraceProfile;
      preset: ArtworkPreset;
      widthMm: number;
      autoColors: boolean;
      colors: number;
      backgroundMode: ImageBackgroundMode;
      smoothing?: number;
      mergeSimilar?: boolean;
      /** Fabric and thread key, for the size recommendation. */
      material?: string;
    }
  | {
      id: number;
      type: 'scan-sheet';
      image: RgbaImage;
      detection: 'auto' | 'grid';
      rows: number;
      columns: number;
      separation?: number;
      backgroundTolerance?: number;
      minCellFraction: number;
    }
  | {
      id: number;
      type: 'import-sheet';
      image: RgbaImage;
      detection: 'auto' | 'grid';
      rows: number;
      columns: number;
      separation?: number;
      backgroundTolerance?: number;
      minCellFraction: number;
      selections: Array<{
        detectedIndex?: number;
        sourceBox: BoundingBox;
        edited: boolean;
      }>;
      profile: ImageTraceProfile;
      autoColors: boolean;
      colors: number;
      backgroundMode: ImageBackgroundMode;
      baseName: string;
      collection?: string;
    };

export type ImageImportWorkerResponse =
  | {
      id: number;
      type: 'design-result';
      result: AutoDigitizeResult;
      recommendation: TraceRecommendation;
      stitchability: StitchabilityReport;
    }
  | {
      id: number;
      type: 'sheet-result';
      scan: Omit<SheetScan, 'cells'> & { cells: SheetCellDescriptor[] };
    }
  | { id: number; type: 'sheet-progress'; done: number; total: number }
  | { id: number; type: 'sheet-imported'; shapes: LibraryShape[]; skipped: number }
  | { id: number; type: 'error'; message: string };
