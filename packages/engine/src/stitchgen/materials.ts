import { mmToUnits } from '../pattern/units.js';
import { MATERIAL_SETTINGS, type PartialStitchSettings } from './settings.js';

/**
 * Fabric and thread: the physical recipe a design is digitized for.
 *
 * Every figure here is a starting point taken from common digitizing
 * practice, not a measurement of this software's output on a machine: a
 * sew-out on the real fabric (see docs/physical-validation.md) is what
 * confirms or corrects them. They are kept in one table so that correcting
 * one is a one-line change.
 */

export type FabricId =
  | 'woven-cotton'
  | 'stretch-woven'
  | 'knit'
  | 'sweatshirt'
  | 't-shirt'
  | 'towel'
  | 'canvas'
  | 'denim'
  | 'fleece'
  | 'delicate';

export type ThreadWeight = 40 | 60;

export interface ThreadProfile {
  weight: ThreadWeight;
  /** How wide one pass of the thread lies on the fabric, in mm. */
  widthMm: number;
  /** Satin and fill spacing that covers without piling, in mm. */
  densityMm: number;
  /** Narrowest satin the thread can turn cleanly, in mm. */
  minSatinMm: number;
  /** Running stitch length, in mm. */
  stitchMm: number;
}

export const THREADS: Record<ThreadWeight, ThreadProfile> = {
  40: { weight: 40, widthMm: 0.4, densityMm: 0.4, minSatinMm: 0.8, stitchMm: 2.5 },
  60: { weight: 60, widthMm: 0.3, densityMm: 0.32, minSatinMm: 0.6, stitchMm: 2 },
};

export interface FabricProfile {
  id: FabricId;
  name: string;
  /** Pull compensation per side, in mm: stretchier fabric pulls in further. */
  pullMm: number;
  /** Spacing multiplier: above 1 sews lighter, below 1 denser. */
  spacing: number;
  /** Underlay inset from the edge, in mm. */
  underlayInsetMm: number;
  /** Underlay row spacing, in mm: tighter on pile and stretch. */
  underlayMm: number;
  /** Extra satin width the fabric needs before thin columns sink, in mm. */
  satinExtraMm: number;
  /** What to hoop it with; shown next to the choice. */
  stabilizer: string;
}

export const FABRICS: Record<FabricId, FabricProfile> = {
  'woven-cotton': {
    id: 'woven-cotton',
    name: 'Woven cotton',
    pullMm: 0.2,
    spacing: 1,
    underlayInsetMm: 0.5,
    underlayMm: 2,
    satinExtraMm: 0,
    stabilizer: 'Tear-away',
  },
  'stretch-woven': {
    id: 'stretch-woven',
    name: 'Stretch woven',
    pullMm: 0.3,
    spacing: 1.05,
    underlayInsetMm: 0.5,
    underlayMm: 1.8,
    satinExtraMm: 0,
    stabilizer: 'Cut-away',
  },
  knit: {
    id: 'knit',
    name: 'Knit (polo, jersey)',
    pullMm: 0.3,
    spacing: 1.1,
    underlayInsetMm: 0.6,
    underlayMm: 1.6,
    satinExtraMm: 0.1,
    stabilizer: 'Cut-away',
  },
  sweatshirt: {
    id: 'sweatshirt',
    name: 'Sweatshirt',
    pullMm: 0.35,
    spacing: 1.05,
    underlayInsetMm: 0.6,
    underlayMm: 1.6,
    satinExtraMm: 0.2,
    stabilizer: 'Cut-away, water-soluble topping',
  },
  't-shirt': {
    id: 't-shirt',
    name: 'T-shirt',
    pullMm: 0.3,
    spacing: 1.12,
    underlayInsetMm: 0.6,
    underlayMm: 1.8,
    satinExtraMm: 0.2,
    stabilizer: 'No-show mesh cut-away',
  },
  towel: {
    id: 'towel',
    name: 'Towel (terry)',
    pullMm: 0.3,
    spacing: 0.95,
    underlayInsetMm: 0.5,
    underlayMm: 1.4,
    satinExtraMm: 0.4,
    stabilizer: 'Tear-away, water-soluble topping',
  },
  canvas: {
    id: 'canvas',
    name: 'Canvas',
    pullMm: 0.15,
    spacing: 1,
    underlayInsetMm: 0.4,
    underlayMm: 2.5,
    satinExtraMm: 0,
    stabilizer: 'Tear-away',
  },
  denim: {
    id: 'denim',
    name: 'Denim',
    pullMm: 0.15,
    spacing: 0.95,
    underlayInsetMm: 0.4,
    underlayMm: 2,
    satinExtraMm: 0,
    stabilizer: 'Tear-away',
  },
  fleece: {
    id: 'fleece',
    name: 'Fleece',
    pullMm: 0.35,
    spacing: 1.05,
    underlayInsetMm: 0.6,
    underlayMm: 1.4,
    satinExtraMm: 0.4,
    stabilizer: 'Cut-away, water-soluble topping',
  },
  delicate: {
    id: 'delicate',
    name: 'Delicate (silk, lightweight)',
    pullMm: 0.15,
    spacing: 1.15,
    underlayInsetMm: 0.5,
    underlayMm: 3,
    satinExtraMm: 0,
    stabilizer: 'Wash-away mesh',
  },
};

export type MaterialKey = `${FabricId}-${ThreadWeight}` | keyof typeof MATERIAL_SETTINGS;

const LEGACY: Record<keyof typeof MATERIAL_SETTINGS, [FabricId, ThreadWeight]> = {
  woven40: ['woven-cotton', 40],
  woven60: ['woven-cotton', 60],
  knit40: ['knit', 40],
};

/** The fabric and thread a key names, legacy keys included. */
export function parseMaterial(key: string): { fabric: FabricProfile; thread: ThreadProfile } {
  const legacy = LEGACY[key as keyof typeof LEGACY];
  const [fabricId, weight] = legacy ?? [
    key.slice(0, key.lastIndexOf('-')),
    Number(key.slice(key.lastIndexOf('-') + 1)),
  ];
  return {
    fabric: FABRICS[fabricId as FabricId] ?? FABRICS['woven-cotton'],
    thread: THREADS[weight as ThreadWeight] ?? THREADS[40],
  };
}

/**
 * Stitch settings for a fabric and thread. The three keys saved projects use
 * (`woven40`, `woven60`, `knit40`) return exactly what they always did, so an
 * old design compiles unchanged.
 */
export function materialSettings(key: MaterialKey | string): PartialStitchSettings {
  if (key in MATERIAL_SETTINGS) return MATERIAL_SETTINGS[key as keyof typeof MATERIAL_SETTINGS];
  const { fabric, thread } = parseMaterial(key);
  const density = mmToUnits(thread.densityMm * fabric.spacing);
  return {
    fillSpacing: density,
    satinDensity: density,
    stitchLength: mmToUnits(thread.stitchMm),
    minSatinWidth: mmToUnits(thread.minSatinMm + fabric.satinExtraMm),
    pullCompensation: mmToUnits(fabric.pullMm),
    underlay: {
      inset: mmToUnits(fabric.underlayInsetMm),
      fillSpacing: mmToUnits(fabric.underlayMm),
    },
  };
}

/** The physical width one pass of thread covers, in design units. */
export function threadWidthUnits(key: MaterialKey | string): number {
  return mmToUnits(parseMaterial(key).thread.widthMm);
}
