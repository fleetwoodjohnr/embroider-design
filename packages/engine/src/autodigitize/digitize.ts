import { mmToUnits } from '../pattern/units.js';
import { hasTextLine, prepareArtwork } from './analysis.js';
import { recoverFacets } from './facets.js';
import type { RgbaImage } from './image-data.js';
import { autoDigitizeImage, type AutoDigitizeResult } from './pipeline.js';
import { assessStitchability, type StitchabilityReport } from './stitchability.js';
import {
  analyzeImageForTrace,
  isFlatArtwork,
  resolveTraceProfile,
  type ImageBackgroundMode,
  type ImageTraceProfile,
  type TraceRecommendation,
} from './profiles.js';

/**
 * One picture to traced regions, the way the importer does it.
 *
 * The preset logic used to live in the app's import worker, where no test and
 * no review script could reach it. Everything that turns a user's choices into
 * pipeline options is here instead, so the worker, the regression suite and
 * the review scripts all run exactly the same code.
 */

export type ArtworkPreset = 'auto' | 'mini' | 'logo' | 'text' | 'line' | 'photo' | 'legacy';

export interface DigitizeRequest {
  preset: ArtworkPreset;
  profile: ImageTraceProfile;
  /** Finished width on the fabric. */
  widthMm: number;
  /** Let the analysis choose the thread count; otherwise use `colors`. */
  autoColors: boolean;
  colors: number;
  backgroundMode: ImageBackgroundMode;
  smoothing?: number;
  mergeSimilar?: boolean;
  /** Fabric and thread, for the size recommendation. Default `woven40`. */
  material?: string;
}

export interface DigitizeResult {
  result: AutoDigitizeResult;
  recommendation: TraceRecommendation;
  /** Whether the trace survives sewing at this size, with a size recommendation. */
  stitchability: StitchabilityReport;
}

/** Most inks automatic unmixing may find; closer pairs merge past this. */
const MAX_INKS = 12;

/** `mergeSimilarColors`' default: closer than any two threads you could buy. */
const MERGE_THRESHOLD = 40;

export function digitizeArtwork(image: RgbaImage, request: DigitizeRequest): DigitizeResult {
  const { preset } = request;
  const lettering = preset === 'text' || (preset === 'auto' && hasTextLine(image));
  const detail = lettering || request.profile === 'maximum-detail' || preset === 'line';
  const prepared = prepareArtwork(
    image,
    request.widthMm,
    detail,
    lettering || preset === 'photo' || preset === 'logo' || preset === 'line' || preset === 'legacy'
      ? false
      : undefined,
  );
  const legacy = preset === 'legacy' || preset === 'photo';
  // Flat art is unmixed into inks and traced to a fraction of a pixel; the
  // unmixing finds its own inks, so the slow colour recommendation is only
  // run for pictures that need it. Photographed thread stays on the partition
  // path, but its contours are still traced from the field and faired between
  // corners. The legacy and photo presets keep the previous behaviour exactly.
  const unmix = !legacy && !prepared.suppress && isFlatArtwork(prepared.image);
  const recommendation = analyzeImageForTrace(
    prepared.image,
    request.profile,
    'design',
    unmix && request.autoColors ? MAX_INKS : undefined,
  );
  if (lettering)
    recommendation.warnings.push(
      'Possible lettering. Check dots and counters, or use Recognize or correct lettering.',
    );
  const settings = resolveTraceProfile(request.profile, 'design');
  const result = autoDigitizeImage(prepared.image, {
    targetWidth: mmToUnits(request.widthMm),
    colors: request.autoColors ? recommendation.colors : request.colors,
    backgroundMode: request.backgroundMode,
    trimBackground: request.backgroundMode !== 'keep',
    morphology: lettering && preset === 'auto' ? 0 : (request.smoothing ?? settings.morphology),
    maxDimension: prepared.limit,
    preserveFeatures: !prepared.suppress && preset !== 'legacy' && preset !== 'photo',
    minDimension: settings.minDimension,
    contourSmoothing: settings.contourSmoothing,
    simplifyPixelRatio: settings.simplifyPixelRatio,
    minRegionAreaMm2: settings.minRegionAreaMm2,
    mergeThreshold:
      (request.mergeSimilar ?? settings.mergeSimilar)
        ? prepared.suppress
          ? 65
          : MERGE_THRESHOLD
        : 0,
    segmentation: unmix ? 'unmix' : 'partition',
    contours: legacy ? 'pixel' : 'field',
  });
  if (unmix && request.autoColors) recommendation.colors = result.colors.length;
  if (!legacy) {
    const groups = recoverFacets(result.colors.map((c) => c.regions));
    result.colors.forEach((c, i) => {
      c.regions = groups[i];
    });
  }
  const stitchability = assessStitchability(result, request.material);
  return { result, recommendation, stitchability };
}
