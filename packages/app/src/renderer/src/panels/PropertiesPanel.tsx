import { useCallback, useMemo } from 'react';
import {
  compose,
  DEFAULT_STITCH_SETTINGS,
  frameCentrePoint,
  mmToUnits,
  resolveStitchSettings,
  rotateAround,
  rotation,
  scaleAround,
  translation,
  unitsToMm,
  type AffineMatrix,
  type StitchSettings,
  type CompileResult,
  type EmbroideryFont,
  type Layer,
  type StitchType,
  type UnderlayType,
} from '@embroider-design/engine';
import { useDocumentStore } from '../state/document-store.js';
import { useFontStore } from '../state/font-store.js';
import { frameForLayers, layerOutline, outlineBounds } from '../canvas/geometry.js';
import {
  CheckboxField,
  ColorField,
  NumberField,
  PanelSection,
  SelectField,
  SliderField,
} from '../components/controls.js';
import { CombinePanel } from './CombinePanel.js';
import { TextProperties } from './TextPanel.js';
import { StitchCheck, stitchCheckSummary } from '../components/StitchCheck.js';
import { UiIcon } from '../components/UiIcon.js';

/**
 * Per-layer settings.
 *
 * These are machine parameters, not styling: density decides whether the
 * fabric puckers, underlay decides whether the satin sinks into it, and pull
 * compensation decides whether adjacent shapes leave a gap. Each control says
 * what it is for, because "0.4" means nothing on its own.
 */

const STITCH_TYPES: { value: StitchType; label: string }[] = [
  { value: 'auto', label: 'Automatic — chosen for the shape' },
  { value: 'satin', label: 'Satin — smooth and shiny, for narrow parts' },
  { value: 'fill', label: 'Fill — even rows, for large areas' },
  { value: 'running', label: 'Outline — a single running line' },
  { value: 'bean', label: 'Bold outline — a triple-sewn line' },
];

/**
 * Density in words. Each step scales both the fill-row and the satin spacing
 * from the defaults, so "Light" on a sweatshirt and "Dense" on a thin cotton
 * do what people expect without anyone reading millimetres.
 */
const DENSITIES: { label: string; title: string; factor: number }[] = [
  { label: 'Light', title: 'Fewer stitches; softer, for thin or stretchy fabric', factor: 1.3 },
  { label: 'Normal', title: 'The default for 40-weight thread on medium fabric', factor: 1 },
  { label: 'Dense', title: 'More coverage, for thick or textured fabric', factor: 0.8 },
];

function DensityChips({
  settings,
  onChange,
}: {
  settings: StitchSettings;
  onChange(values: { fillSpacing: number; satinDensity: number }): void;
}): JSX.Element {
  return (
    <div className="field">
      <span className="field-label">Density</span>
      <div className="chip-row" role="radiogroup" aria-label="Density">
        {DENSITIES.map((entry) => {
          const fillSpacing = DEFAULT_STITCH_SETTINGS.fillSpacing * entry.factor;
          const satinDensity = DEFAULT_STITCH_SETTINGS.satinDensity * entry.factor;
          const active =
            Math.abs(settings.fillSpacing - fillSpacing) < 0.05 &&
            Math.abs(settings.satinDensity - satinDensity) < 0.05;
          return (
            <button
              key={entry.label}
              type="button"
              role="radio"
              aria-checked={active}
              className={active ? 'chip chip-active' : 'chip'}
              title={entry.title}
              onClick={() => onChange({ fillSpacing, satinDensity })}
            >
              {entry.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const UNDERLAY_TYPES: { value: UnderlayType; label: string }[] = [
  { value: 'auto', label: 'Automatic' },
  { value: 'none', label: 'None' },
  { value: 'center-walk', label: 'Centre walk' },
  { value: 'edge-run', label: 'Edge run' },
  { value: 'zigzag', label: 'Zigzag' },
  { value: 'center-walk-and-zigzag', label: 'Centre walk + zigzag' },
  { value: 'edge-run-and-zigzag', label: 'Edge run + zigzag' },
];

interface PropertiesPanelProps {
  compiled: CompileResult | null;
}

export function PropertiesPanel({ compiled }: PropertiesPanelProps): JSX.Element | null {
  const selectedLayerId = useDocumentStore((state) => state.selectedLayerId);
  const layers = useDocumentStore((state) => state.document.layers);
  const documentSettings = useDocumentStore((state) => state.document.settings);
  const updateLayer = useDocumentStore((state) => state.updateLayer);
  const updateLayerSettings = useDocumentStore((state) => state.updateLayerSettings);
  const selectedLayerIds = useDocumentStore((state) => state.selectedLayerIds);
  const captureSelectionTransforms = useDocumentStore((state) => state.captureSelectionTransforms);
  const applyToSelection = useDocumentStore((state) => state.applyToSelection);

  const loadedFonts = useFontStore((state) => state.loaded);
  const entryFor = useFontStore((state) => state.entryFor);

  const layer = layers.find((entry) => entry.id === selectedLayerId) ?? null;

  const fontFor = useCallback(
    (target: Layer): EmbroideryFont | null => {
      if (target.kind !== 'text') return null;
      const entry = entryFor(target.font);
      return entry ? (loadedFonts.get(entry.path) ?? null) : null;
    },
    [entryFor, loadedFonts],
  );

  const selection = useMemo(
    () => layers.filter((entry) => selectedLayerIds.includes(entry.id)),
    [layers, selectedLayerIds],
  );

  /**
   * The whole selection's oriented frame, so this panel agrees with the canvas.
   *
   * Everything that changes the selection's size or angle goes through it.
   * Rotating used to turn only the primary layer about its own centre, which
   * meant a multi-selection came apart the moment anyone pressed a rotate
   * button; and the size fields used to *read* the primary layer's upright
   * bounding box while *writing* through the frame, so on a rotated layer the
   * two disagreed by up to a factor of root two and typing back the number
   * already shown would resize the layer.
   *
   * These hooks sit above the "nothing selected" return below because they have
   * to: hooks cannot be called conditionally.
   */
  const frame = useMemo(() => frameForLayers(selection, fontFor), [selection, fontFor]);

  // The inspector shows `DesignSummary` instead when nothing is selected.
  if (!layer) return null;

  const settings = resolveStitchSettings({
    ...documentSettings,
    ...layer.settings,
    underlay: { ...documentSettings.underlay, ...layer.settings.underlay },
  });
  const result = compiled?.layers.find((entry) => entry.layerId === layer.id);
  // This one stays the *layer's* own upright box, deliberately: it labels that
  // layer's compiled stitch count below, so it should describe that layer and
  // not the selection frame around it.
  const layerBounds = outlineBounds(layerOutline(layer, fontFor(layer)));

  const nudge = (dx: number, dy: number): void => {
    updateLayer(layer.id, (current) => ({
      ...current,
      transform: compose(current.transform, translation(dx, dy)),
    }));
  };

  const transformSelection = (matrix: AffineMatrix): void => {
    applyToSelection(captureSelectionTransforms(), matrix);
  };

  const rotate = (degrees: number): void => {
    if (!frame) return;
    transformSelection(rotateAround((degrees * Math.PI) / 180, frameCentrePoint(frame)));
  };

  /** Sets one axis of the selection to an exact size in millimetres. */
  const resizeTo = (axis: 'x' | 'y', mm: number): void => {
    if (!frame || mm <= 0) return;
    const width = frame.bounds.maxX - frame.bounds.minX;
    const height = frame.bounds.maxY - frame.bounds.minY;
    const span = axis === 'x' ? width : height;
    if (span < 1e-6) return;
    const factor = mmToUnits(mm) / span;
    // Anchor the top-left of the frame, so typing a size grows the layer to the
    // right and down rather than shifting it out from under the cursor.
    const pivot = { x: frame.bounds.minX, y: frame.bounds.minY };
    const scale = scaleAround(axis === 'x' ? factor : 1, axis === 'y' ? factor : 1, pivot);
    transformSelection(compose(rotation(-frame.angle), scale, rotation(frame.angle)));
  };

  /** Turns the selection to an exact absolute angle. */
  const setAngle = (degrees: number): void => {
    if (!frame) return;
    const target = (degrees * Math.PI) / 180;
    transformSelection(rotateAround(target - frame.angle, frameCentrePoint(frame)));
  };

  return (
    <>
      <PanelSection title={layer.name}>
        <ColorField
          label="Thread colour"
          value={layer.thread}
          onChange={(thread) => updateLayer(layer.id, { thread })}
        />
        {layer.kind !== 'stitch' && (
          <>
            <SelectField
              label="Stitch"
              hint={result?.reasons[0]}
              value={layer.stitchType}
              options={STITCH_TYPES}
              onChange={(stitchType) => updateLayer(layer.id, { stitchType })}
            />
            <DensityChips
              settings={settings}
              onChange={(values) => updateLayerSettings(layer.id, values)}
            />
          </>
        )}
        {result && !result.skipped && (
          <p className="muted small">
            {result.stitchCount.toLocaleString()} stitches
            {layerBounds && (
              <>
                {' · '}
                {unitsToMm(layerBounds.maxX - layerBounds.minX).toFixed(1)} ×{' '}
                {unitsToMm(layerBounds.maxY - layerBounds.minY).toFixed(1)} mm
              </>
            )}
          </p>
        )}
        {result?.warnings.map((warning) => (
          <p key={warning} className="warn small">
            {warning}
          </p>
        ))}
      </PanelSection>

      {layer.kind === 'text' && <TextProperties key={layer.id} layer={layer} />}

      <PanelSection title="Size and position" collapsible>
        {/*
          Measured on the selection frame, which is what `resizeTo` writes
          through — so typing back the number already shown is exactly a no-op,
          at any rotation and for any number of selected layers.
        */}
        {frame && (
          <div className="field-pair">
            <NumberField
              label="Width"
              unit="mm"
              min={0.1}
              step={0.5}
              decimals={1}
              value={unitsToMm(frame.bounds.maxX - frame.bounds.minX)}
              onChange={(mm) => resizeTo('x', mm)}
            />
            <NumberField
              label="Height"
              unit="mm"
              min={0.1}
              step={0.5}
              decimals={1}
              value={unitsToMm(frame.bounds.maxY - frame.bounds.minY)}
              onChange={(mm) => resizeTo('y', mm)}
            />
          </div>
        )}
        {/*
          Only for a single layer. Several layers have no one angle between
          them, so the frame is upright by definition and an "absolute" field
          over it would really be a relative one — type 45 twice and the
          selection turns 90°. Better to have no field than a lying one.
        */}
        {frame && selection.length === 1 && (
          <NumberField
            label="Angle"
            unit="°"
            step={5}
            decimals={1}
            value={(frame.angle * 180) / Math.PI}
            onChange={setAngle}
          />
        )}
        <div className="arrange-row">
          <div className="button-row">
            <button type="button" onClick={() => rotate(-15)} title="Turn 15° anticlockwise">
              <UiIcon name="rotate" size={16} style={{ transform: 'scaleX(-1)' }} /> 15°
            </button>
            <button type="button" onClick={() => rotate(15)} title="Turn 15° clockwise">
              <UiIcon name="rotate" size={16} /> 15°
            </button>
            <button type="button" onClick={() => rotate(90)} title="Turn a quarter clockwise">
              <UiIcon name="rotate" size={16} /> 90°
            </button>
          </div>
          <div className="nudge-grid" aria-label="Move 1 mm">
            <button type="button" aria-label="Move up 1 mm" onClick={() => nudge(0, -mmToUnits(1))}>
              <UiIcon name="up" size={16} />
            </button>
            <button type="button" aria-label="Move left 1 mm" onClick={() => nudge(-mmToUnits(1), 0)}>
              <UiIcon name="up" size={16} style={{ transform: 'rotate(-90deg)' }} />
            </button>
            <button type="button" aria-label="Move right 1 mm" onClick={() => nudge(mmToUnits(1), 0)}>
              <UiIcon name="up" size={16} style={{ transform: 'rotate(90deg)' }} />
            </button>
            <button type="button" aria-label="Move down 1 mm" onClick={() => nudge(0, mmToUnits(1))}>
              <UiIcon name="down" size={16} />
            </button>
          </div>
        </div>
        <p className="muted small">
          On the hoop: drag to move, drag a handle to resize, or the round handle to turn. Shift
          keeps proportions and snaps turning to 15°.
        </p>
      </PanelSection>

      <CombinePanel />

      {layer.kind !== 'stitch' && (
        <PanelSection title="Advanced stitch settings" collapsible defaultOpen={false}>
          <p className="muted small">
            For this layer only. The defaults suit 40-weight thread on medium fabric with a
            cutaway stabiliser.
          </p>
          <SliderField
            label="Fill row spacing"
            value={unitsToMm(settings.fillSpacing)}
            min={0.2}
            max={1.5}
            step={0.05}
            format={(v) => `${v.toFixed(2)} mm`}
            onChange={(value) => updateLayerSettings(layer.id, { fillSpacing: mmToUnits(value) })}
          />
          <SliderField
            label="Fill angle"
            value={settings.fillAngle}
            min={0}
            max={179}
            step={1}
            format={(v) => `${v}°`}
            onChange={(value) => updateLayerSettings(layer.id, { fillAngle: value })}
          />
          <SliderField
            label="Satin spacing"
            value={unitsToMm(settings.satinDensity)}
            min={0.2}
            max={1}
            step={0.05}
            format={(v) => `${v.toFixed(2)} mm`}
            onChange={(value) => updateLayerSettings(layer.id, { satinDensity: mmToUnits(value) })}
          />
          <SliderField
            label="Pull compensation"
            hint="Widens shapes so the thread pulling in does not leave gaps"
            value={unitsToMm(settings.pullCompensation)}
            min={0}
            max={1}
            step={0.05}
            format={(v) => `${v.toFixed(2)} mm`}
            onChange={(value) =>
              updateLayerSettings(layer.id, { pullCompensation: mmToUnits(value) })
            }
          />
          <NumberField
            label="Stitch length"
            unit="mm"
            value={unitsToMm(settings.stitchLength)}
            min={0.5}
            max={12}
            step={0.1}
            decimals={1}
            onChange={(value) => updateLayerSettings(layer.id, { stitchLength: mmToUnits(value) })}
          />
          <NumberField
            label="Widest satin"
            hint="Anything wider is filled instead"
            unit="mm"
            value={unitsToMm(settings.maxSatinWidth)}
            min={2}
            max={20}
            step={0.5}
            decimals={1}
            onChange={(value) => updateLayerSettings(layer.id, { maxSatinWidth: mmToUnits(value) })}
          />
          <SelectField
            label="Underlay"
            hint="Sewn first, to hold the fabric and lift the top stitches"
            value={settings.underlay.type}
            options={UNDERLAY_TYPES}
            onChange={(value) => updateLayerSettings(layer.id, { underlay: { type: value } })}
          />
          <NumberField
            label="Underlay inset"
            hint="Keeps the underlay from peeking out"
            unit="mm"
            value={unitsToMm(settings.underlay.inset)}
            min={0}
            max={3}
            step={0.1}
            decimals={1}
            onChange={(value) =>
              updateLayerSettings(layer.id, { underlay: { inset: mmToUnits(value) } })
            }
          />
          <CheckboxField
            label="Use the design defaults"
            checked={Object.keys(layer.settings).length === 0}
            hint="Clears every change made on this layer"
            onChange={(checked) => {
              if (checked) updateLayer(layer.id, { settings: {} });
            }}
          />
        </PanelSection>
      )}
    </>
  );
}

function formatDuration(minutes: number): string {
  if (minutes < 1) return 'under a minute';
  const whole = Math.round(minutes);
  if (whole < 60) return `about ${whole} min`;
  return `about ${Math.floor(whole / 60)} h ${whole % 60} min`;
}

/** The inspector with nothing selected: is the design ready, and its defaults. */
export function DesignSummary({ compiled }: { compiled: CompileResult | null }): JSX.Element {
  const documentSettings = useDocumentStore((state) => state.document.settings);
  const setDocumentSettings = useDocumentStore((state) => state.setDocumentSettings);
  const hoop = useDocumentStore((state) => state.document.hoop);
  const defaults = resolveStitchSettings(documentSettings);
  const summary = stitchCheckSummary(compiled);
  const empty = !compiled || compiled.totalStitches === 0;

  return (
    <>
      <PanelSection title="Stitch check">
        {!empty && <p className={summary.ready ? 'ok verdict-line' : 'warn verdict-line'}>{summary.label}</p>}
        <StitchCheck result={compiled} />
      </PanelSection>

      {!empty && compiled && (
        <PanelSection title="At a glance">
          <dl className="stat-grid">
            <dt>Stitches</dt>
            <dd>{compiled.totalStitches.toLocaleString()}</dd>
            <dt>Thread colours</dt>
            <dd>{compiled.colorBlocks}</dd>
            <dt>Size</dt>
            <dd>
              {compiled.bounds
                ? `${unitsToMm(compiled.bounds.maxX - compiled.bounds.minX).toFixed(1)} × ${unitsToMm(
                    compiled.bounds.maxY - compiled.bounds.minY,
                  ).toFixed(1)} mm`
                : '—'}
            </dd>
            <dt>Hoop</dt>
            <dd>
              {hoop.widthMm} × {hoop.heightMm} mm
            </dd>
            <dt>Sewing time</dt>
            <dd>{formatDuration(compiled.estimatedMinutes)}</dd>
          </dl>
        </PanelSection>
      )}

      <p className="muted small inspector-tip">
        <UiIcon name="info" size={16} /> Click something on the hoop to change its colour, stitch
        or size.
      </p>

      <PanelSection title="Design defaults" collapsible defaultOpen={false}>
        <p className="muted small">
          Used by every layer you have not changed yourself.
        </p>
        <DensityChips settings={defaults} onChange={(values) => setDocumentSettings(values)} />
        <SliderField
          label="Fill row spacing"
          value={unitsToMm(defaults.fillSpacing)}
          min={0.2}
          max={1.5}
          step={0.05}
          format={(v) => `${v.toFixed(2)} mm`}
          onChange={(value) => setDocumentSettings({ fillSpacing: mmToUnits(value) })}
        />
        <SliderField
          label="Satin spacing"
          value={unitsToMm(defaults.satinDensity)}
          min={0.2}
          max={1}
          step={0.05}
          format={(v) => `${v.toFixed(2)} mm`}
          onChange={(value) => setDocumentSettings({ satinDensity: mmToUnits(value) })}
        />
        <SliderField
          label="Fill angle"
          value={defaults.fillAngle}
          min={0}
          max={179}
          step={1}
          format={(v) => `${v}°`}
          onChange={(value) => setDocumentSettings({ fillAngle: value })}
        />
        <SliderField
          label="Pull compensation"
          hint="Widens shapes so the thread pulling in does not leave gaps"
          value={unitsToMm(defaults.pullCompensation)}
          min={0}
          max={1}
          step={0.05}
          format={(v) => `${v.toFixed(2)} mm`}
          onChange={(value) => setDocumentSettings({ pullCompensation: mmToUnits(value) })}
        />
        <SelectField
          label="Underlay"
          value={defaults.underlay.type}
          options={UNDERLAY_TYPES}
          onChange={(value) => setDocumentSettings({ underlay: { type: value } })}
        />
      </PanelSection>
    </>
  );
}
