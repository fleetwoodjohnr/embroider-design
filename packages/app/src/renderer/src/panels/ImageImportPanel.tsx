import { useCompileRevision } from '../state/use-compiled-pattern.js';
import { LetteringImport } from './LetteringImport.js';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  createDesignDocument,
  FABRICS,
  materialSettings,
  threadWidthUnits,
  type FabricId,
  type MaterialKey,
  type StitchabilityReport,
  type ThreadWeight,
  createLayerId,
  geometry,
  layersFromTrace,
  hoopSizeUnits,
  threadToHex,
  unitsToMm,
  type AutoDigitizeResult,
  type BoundingBox,
  type ImageBackgroundMode,
  type ImageTraceProfile,
  type TraceRecommendation,
} from '@embroider-design/engine';
import { useDocumentStore, type ViewTransform } from '../state/document-store.js';
import { useUiStore, type PictureMode } from '../state/ui-store.js';
import { drawPattern } from '../canvas/preview-render.js';
import { toast } from '../components/Toast.js';
import { UiIcon } from '../components/UiIcon.js';
import { useCustomShapeStore } from '../state/custom-shape-store.js';
import { decodeRgbaImage, rasterizeSvg, type DecodedImage } from '../utils/decode-image.js';
import type {
  ImageImportWorkerRequest,
  ImageImportWorkerResponse,
  SheetCellDescriptor,
} from '../workers/image-import-types.js';
import {
  CheckboxField,
  Field,
  NumberField,
  PanelSection,
  SelectField,
  SliderField,
} from '../components/controls.js';

type SheetResult = Extract<ImageImportWorkerResponse, { type: 'sheet-result' }>['scan'];
type EditableCell = SheetCellDescriptor & { edited: boolean };

function baseNameOf(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').trim() || 'Icon';
}

async function decodeFile(name: string, data: Uint8Array): Promise<DecodedImage | 'unreadable'> {
  // Vector art is drawn at 2048 px: flat inks unmix to sub-pixel edges, so
  // the extra resolution is what keeps a hairline that 1024 px would blur.
  const decoded = name.toLowerCase().endsWith('.svg')
    ? await rasterizeSvg(name, data, 2048)
    : await decodeRgbaImage(name, data);
  if (!decoded) return 'unreadable';
  decoded.original = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([new Uint8Array(data)]));
  });
  return decoded;
}

async function pickImage(): Promise<DecodedImage | null | 'unreadable'> {
  const file = await window.embroider.openImage();
  if (!file) return null;
  return decodeFile(file.name, file.data);
}

const UNREADABLE = 'That picture could not be read. Try a PNG, JPEG, WebP, BMP, GIF or SVG.';

function createImportWorker(): Worker {
  return new Worker(new URL('../workers/image-import.worker.ts', import.meta.url), {
    type: 'module',
  });
}

function ProfilePicker({
  value,
  onChange,
}: {
  value: ImageTraceProfile;
  onChange(value: ImageTraceProfile): void;
}): JSX.Element {
  return (
    <div className="quality-picker">
      <button
        type="button"
        className={value === 'stitch-ready' ? 'quality-card quality-card-active' : 'quality-card'}
        onClick={() => onChange('stitch-ready')}
      >
        <strong>Stitch-ready clarity</strong>
        <span>Clean edges, fewer tiny shapes, sensible thread changes</span>
        <em>Recommended</em>
      </button>
      <button
        type="button"
        className={value === 'maximum-detail' ? 'quality-card quality-card-active' : 'quality-card'}
        onClick={() => onChange('maximum-detail')}
      >
        <strong>Maximum detail</strong>
        <span>Keeps finer artwork for large or intricate designs</span>
      </button>
    </div>
  );
}

export function ImageImportPanel({ mode }: { mode: PictureMode }): JSX.Element {
  const openPicture = useUiStore((state) => state.openPicture);
  return (
    <>
      {mode === 'design' ? <DesignImport /> : <SheetImport />}
      <button
        type="button"
        className="link-button switch-link"
        onClick={() => openPicture(mode === 'design' ? 'sheet' : 'design')}
      >
        {mode === 'design'
          ? 'Have a page of many icons? Save them all as shapes instead'
          : 'Back to turning one picture into stitches'}
      </button>
    </>
  );
}

/** Fits a pattern into a canvas of the given size, with a small margin. */
function fitView(bounds: BoundingBox, width: number, height: number): ViewTransform {
  const spanX = Math.max(1, bounds.maxX - bounds.minX);
  const spanY = Math.max(1, bounds.maxY - bounds.minY);
  const zoom = Math.min(width / spanX, height / spanY) * 0.92;
  return {
    zoom,
    panX: (width - spanX * zoom) / 2 - bounds.minX * zoom,
    panY: (height - spanY * zoom) / 2 - bounds.minY * zoom,
  };
}

function DesignImport(): JSX.Element {
  const addLayers = useDocumentStore((state) => state.addLayers);
  const hoop = useDocumentStore((state) => state.document.hoop);
  const hoopOrientation = useDocumentStore((state) => state.document.hoopOrientation);
  const layerCount = useDocumentStore((state) => state.document.layers.length);
  const openDrawer = useUiStore((state) => state.openDrawer);
  const droppedImage = useUiStore((state) => state.droppedImage);
  const takeDroppedImage = useUiStore((state) => state.takeDroppedImage);
  const [source, setSource] = useState<DecodedImage | null>(null);
  const [result, setResult] = useState<AutoDigitizeResult | null>(null);
  const [recommendation, setRecommendation] = useState<TraceRecommendation | null>(null);
  const [stitchability, setStitchability] = useState<StitchabilityReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<ImageTraceProfile>('stitch-ready');
  const [autoColors, setAutoColors] = useState(true);
  const [colors, setColors] = useState(5);
  const [backgroundMode, setBackgroundMode] = useState<ImageBackgroundMode>('auto');
  const [smoothing, setSmoothing] = useState(1);
  const [mergeSimilar, setMergeSimilar] = useState(true);
  const [widthMm, setWidthMm] = useState(Math.round(hoop.widthMm * 0.7));
  const [replacedLetters, setReplacedLetters] = useState(false);
  // A new picture starts with its own lettering.
  useEffect(() => setReplacedLetters(false), [source]);
  const [view, setView] = useState<'stitches' | 'objects' | 'vector' | 'original' | 'compare'>(
    'stitches',
  );
  const [fabric, setFabric] = useState<FabricId>('woven-cotton');
  const [threadWeight, setThreadWeight] = useState<ThreadWeight>(40);
  const material: MaterialKey = `${fabric}-${threadWeight}`;
  const [preset, setPreset] =
    useState<Extract<ImageImportWorkerRequest, { type: 'trace-design' }>['preset']>('auto');
  const [dragOver, setDragOver] = useState(false);
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const requestId = useRef(0);

  const acceptDecoded = (picked: DecodedImage | 'unreadable'): void => {
    if (picked === 'unreadable') {
      setError(UNREADABLE);
      return;
    }
    setSource(picked);
    setView('stitches');
    setError(null);
  };

  const chooseFile = async (): Promise<void> => {
    const picked = await pickImage();
    if (picked !== null) acceptDecoded(picked);
  };

  // A picture dropped onto the window lands here.
  useEffect(() => {
    const dropped = droppedImage ? takeDroppedImage() : null;
    if (dropped) void decodeFile(dropped.name, dropped.data).then(acceptDecoded);
    // `acceptDecoded` only sets state, so it need not be a dependency.
  }, [droppedImage, takeDroppedImage]);

  useEffect(() => {
    if (!source) return;
    const worker = createImportWorker();
    const id = ++requestId.current;
    setBusy(true);
    setResult(null);
    setError(null);
    worker.onmessage = (event: MessageEvent<ImageImportWorkerResponse>) => {
      const message = event.data;
      if (message.id !== id) return;
      if (message.type === 'design-result') {
        setResult(message.result);
        setRecommendation(message.recommendation);
        setStitchability(message.stitchability);
        setBusy(false);
        worker.terminate();
      } else if (message.type === 'error') {
        setResult(null);
        setError(message.message);
        setBusy(false);
        worker.terminate();
      }
    };
    worker.onerror = () => {
      if (requestId.current !== id) return;
      setResult(null);
      setError('The picture could not be processed. Please try it again.');
      setBusy(false);
      worker.terminate();
    };
    const request: ImageImportWorkerRequest = {
      id,
      type: 'trace-design',
      preset,
      image: source.image,
      profile,
      widthMm,
      autoColors,
      colors,
      backgroundMode,
      smoothing,
      mergeSimilar,
      material,
    };
    const timer = setTimeout(() => worker.postMessage(request), 160);
    return () => {
      clearTimeout(timer);
      worker.terminate();
    };
  }, [
    source,
    preset,
    profile,
    widthMm,
    autoColors,
    colors,
    backgroundMode,
    smoothing,
    mergeSimilar,
    material,
  ]);

  const usedColors = autoColors ? (recommendation?.colors ?? colors) : colors;

  /** The trace as layers, centred in the hoop, exactly as they would be added. */
  const layers = useMemo(() => {
    if (!result || !source) return [];
    const hoopSize = hoopSizeUnits(hoop, hoopOrientation);
    const dx = (hoopSize.width - result.width) / 2;
    const dy = (hoopSize.height - result.height) / 2;
    const groupId = createLayerId('group');
    // Letters replaced by editable text are left out, so nothing sews twice.
    const trace = replacedLetters
      ? {
          ...result,
          colors: result.colors.map((c) => ({
            ...c,
            regions: c.regions.filter((region) => region.role !== 'letter'),
          })),
        }
      : result;
    return layersFromTrace(trace, {
      name: baseNameOf(source.name),
      index: layerCount,
      offset: { x: dx, y: dy },
      settings: materialSettings(material),
      adaptive: preset !== 'legacy',
      traceOptions: {
        profile,
        material,
        preset,
        colors: usedColors,
        backgroundMode,
        smoothing,
        widthMm,
      },
    }).map((layer, i) => ({
      ...layer,
      groupId,
      source:
        i === 0
          ? {
              name: source.name,
              dataUrl: source.dataUrl,
              original: source.original,
              width: source.image.width,
              height: source.image.height,
            }
          : undefined,
    }));
    // `layerCount` only picks default colours, which every traced layer overrides.
  }, [
    result,
    material,
    preset,
    source,
    hoop,
    hoopOrientation,
    profile,
    usedColors,
    backgroundMode,
    smoothing,
    widthMm,
    replacedLetters,
  ]);

  /** Where the traced lettering would land in the hoop, for editable text to replace it. */
  const letterBox = useMemo(() => {
    if (!result) return null;
    const hoopSize = hoopSizeUnits(hoop, hoopOrientation);
    const dx = (hoopSize.width - result.width) / 2;
    const dy = (hoopSize.height - result.height) / 2;
    const rings = result.colors.flatMap((c) =>
      c.regions.filter((region) => region.role === 'letter').map((region) => region.outer),
    );
    const box = geometry.boundingBoxOfMany(rings);
    return box
      ? { minX: box.minX + dx, minY: box.minY + dy, maxX: box.maxX + dx, maxY: box.maxY + dy }
      : null;
  }, [result, hoop, hoopOrientation]);

  /**
   * The real stitches. Compiled by the same code that writes the machine file,
   * so what this shows is what will be sewn — not a coloured tracing of it.
   */
  const previewDocument = useMemo(
    () => (layers.length ? { ...createDesignDocument({ hoop }), hoopOrientation, layers } : null),
    [layers, hoop, hoopOrientation],
  );
  const { result: stitched, compiling, error: compileError } = useCompileRevision(previewDocument);

  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !stitched?.bounds) return;
    const width = canvas.clientWidth;
    const spanX = stitched.bounds.maxX - stitched.bounds.minX;
    const spanY = stitched.bounds.maxY - stitched.bounds.minY;
    const height = Math.min(320, Math.max(120, Math.round((width * spanY) / Math.max(1, spanX))));
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    canvas.style.height = `${height}px`;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    drawPattern(context, fitView(stitched.bounds, width, height), stitched.pattern, {
      showJumps: false,
      threadWidth: threadWidthUnits(material),
      objects: view === 'objects',
    });
  }, [stitched, view, material]);

  const addToDesign = (): void => {
    if (layers.length === 0) return;
    addLayers(layers);
    toast(
      `Added ${layers.length} object${layers.length === 1 ? '' : 's'} from ${source?.name ?? 'the picture'}`,
      'success',
    );
    setSource(null);
    setResult(null);
    openDrawer(null);
  };

  const warnings = [...(recommendation?.warnings ?? []), ...(result?.warnings ?? [])].filter(
    (warning, index, all) => all.indexOf(warning) === index,
  );
  const sizeMax = Math.round(Math.max(hoop.widthMm, hoop.heightMm));

  return (
    <>
      <PanelSection title="1. Choose a picture">
        <button
          type="button"
          className={dragOver ? 'drop-zone drop-zone-active' : 'drop-zone'}
          onClick={() => void chooseFile()}
          onDragOver={(event) => {
            event.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={() => setDragOver(false)}
        >
          {source ? (
            <img src={source.dataUrl} alt="" className="drop-thumb" />
          ) : (
            <UiIcon name="upload" size={32} />
          )}
          <strong>{source ? source.name : 'Choose a picture, or drop one here'}</strong>
          <span>
            {source
              ? 'Click to pick a different one'
              : 'Logos and flat drawings with a few solid colours work best.'}
          </span>
        </button>
        {error && <p className="warn small">{error}</p>}
      </PanelSection>

      {source && (
        <>
          {busy && (
            <button
              type="button"
              onClick={() => {
                setSource(null);
                setBusy(false);
              }}
            >
              Cancel conversion
            </button>
          )}
          <LetteringImport
            key={source.dataUrl.slice(-80) + source.name}
            image={source.image}
            widthMm={widthMm}
            target={replacedLetters ? null : letterBox}
            onReplace={() => setReplacedLetters(true)}
          />
          <PanelSection title="2. Size and colours">
            <label>
              Fabric
              <select value={fabric} onChange={(e) => setFabric(e.target.value as FabricId)}>
                {Object.values(FABRICS).map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Thread
              <select
                value={threadWeight}
                onChange={(e) => setThreadWeight(Number(e.target.value) as ThreadWeight)}
              >
                <option value={40}>40 wt (standard)</option>
                <option value={60}>60 wt (fine detail, small lettering)</option>
              </select>
            </label>
            <p className="muted small">Stabilizer: {FABRICS[fabric].stabilizer}</p>
            <label>
              Artwork preset
              <select
                value={preset}
                onChange={(e) => {
                  const v = e.target.value as typeof preset;
                  setPreset(v);
                  setSmoothing(v === 'text' || v === 'line' || v === 'logo' ? 0 : 1);
                  setMergeSimilar(v !== 'text' && v !== 'line');
                  setProfile(
                    v === 'text' || v === 'line' || v === 'photo'
                      ? 'maximum-detail'
                      : 'stitch-ready',
                  );
                  setBackgroundMode(v === 'photo' ? 'keep' : 'auto');
                  if (v === 'mini') setWidthMm(20);
                }}
              >
                <option value="auto">Automatic</option>
                <option value="mini">Miniature boutique</option>
                <option value="logo">Logos and flat art</option>
                <option value="text">Text and lettering</option>
                <option value="line">Fine lines</option>
                <option value="photo">Photographic</option>
                <option value="legacy">Stitch-ready classic</option>
              </select>
            </label>
            <NumberField
              label="Width on the fabric"
              unit="mm"
              value={widthMm}
              min={10}
              max={sizeMax}
              step={5}
              decimals={0}
              onChange={setWidthMm}
            />
            <CheckboxField
              label="Choose thread colours for me"
              hint="Fewer thread changes, still clear"
              checked={autoColors}
              onChange={setAutoColors}
            />
            {!autoColors && (
              <SliderField
                label="Thread colours"
                value={colors}
                min={2}
                max={12}
                onChange={setColors}
              />
            )}
            <SelectField<ImageBackgroundMode>
              label="Background"
              value={backgroundMode}
              options={[
                { value: 'auto', label: 'Leave out automatically' },
                { value: 'remove', label: 'Leave out the colour around the edge' },
                { value: 'keep', label: 'Sew everything, background too' },
              ]}
              onChange={setBackgroundMode}
            />
            <details className="more-options">
              <summary>More options</summary>
              <ProfilePicker value={profile} onChange={setProfile} />
              <SliderField
                label="Smooth the edges"
                value={smoothing}
                min={0}
                max={3}
                hint="Raise for blurry or compressed pictures"
                onChange={setSmoothing}
              />
              <CheckboxField
                label="Merge colours that are almost the same"
                checked={mergeSimilar}
                onChange={setMergeSimilar}
              />
            </details>
          </PanelSection>

          <PanelSection
            title="3. Check the stitches"
            action={
              <div className="mini-switch" role="tablist" aria-label="Preview">
                {(
                  [
                    ['stitches', 'Stitches'],
                    ['objects', 'Objects'],
                    ['vector', 'Vector'],
                    ['original', 'Original'],
                    ['compare', 'Compare'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={view === id}
                    className={view === id ? 'mini-active' : ''}
                    onClick={() => setView(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            }
          >
            <div
              className={
                view === 'compare' ? 'trace-preview-frame trace-compare' : 'trace-preview-frame'
              }
            >
              {view === 'original' || view === 'compare' ? (
                <img src={source.dataUrl} alt="The original picture" />
              ) : null}
              {view === 'original' ? null : view === 'vector' && result ? (
                <svg
                  width="100%"
                  style={{ maxHeight: 320 }}
                  viewBox={`0 0 ${result.width} ${result.height}`}
                >
                  {result.colors.map((c, i) => (
                    <path
                      key={i}
                      fillRule="evenodd"
                      fill={threadToHex(c.color)}
                      d={c.regions
                        .flatMap((r) => [r.outer, ...r.holes])
                        .map((r) => 'M' + r.map((p) => p.x + ',' + p.y).join(' ') + 'Z')
                        .join(' ')}
                    />
                  ))}
                </svg>
              ) : (
                <canvas ref={previewRef} className="trace-preview" />
              )}
              {compileError && <p className="warn small">{compileError}</p>}
              {(busy || (previewDocument && compiling)) && (
                <span className="trace-busy">Working out the stitches…</span>
              )}
            </div>
            {result && (
              <>
                <div className="trace-colors">
                  {result.colors.map((traced, index) => (
                    <span key={index} className="trace-color" title={traced.color.description}>
                      <span className="swatch" style={{ background: threadToHex(traced.color) }} />
                      {(traced.coverage * 100).toFixed(0)}%
                    </span>
                  ))}
                </div>
                <p className="muted small">
                  {result.colors.length} thread colour{result.colors.length === 1 ? '' : 's'}
                  {stitched && ` · ${stitched.totalStitches.toLocaleString()} stitches`} ·{' '}
                  {unitsToMm(result.width).toFixed(0)} × {unitsToMm(result.height).toFixed(0)} mm
                </p>
                {result.droppedColors.length > 0 && (
                  <p className="muted small trace-dropped">
                    Left out as too small or too close to another colour:{' '}
                    {result.droppedColors.map((color, index) => (
                      <span
                        key={index}
                        className="swatch"
                        title={color.description ?? threadToHex(color)}
                        style={{ background: threadToHex(color) }}
                      />
                    ))}
                  </p>
                )}
                {stitchability &&
                  stitchability.recommendedWidthMm > widthMm &&
                  (() => {
                    const target = Math.min(sizeMax, stitchability.recommendedWidthMm);
                    return (
                      <p className="warn small">
                        Sews best from {stitchability.recommendedWidthMm} mm wide
                        {stitchability.minimumWidthMm > 0
                          ? ` (no smaller than ${stitchability.minimumWidthMm} mm)`
                          : ''}
                        . These are estimates until a test sew-out.{' '}
                        {target > widthMm && (
                          <button type="button" className="link" onClick={() => setWidthMm(target)}>
                            Use {target} mm
                          </button>
                        )}
                      </p>
                    );
                  })()}
                {stitchability?.issues.map((issue) => (
                  <p key={issue} className="warn small">
                    {issue}
                  </p>
                ))}
                {warnings.map((warning) => (
                  <p key={warning} className="warn small">
                    {warning}
                  </p>
                ))}
                {stitched?.quality.checks
                  .filter((check) => check.level === 'warn')
                  .map((check) => (
                    <p key={check.title} className="warn small">
                      {check.title}
                      {check.detail ? ` — ${check.detail}` : ''}
                    </p>
                  ))}
                <button
                  type="button"
                  className="primary wide"
                  disabled={busy || compiling || !stitched?.totalStitches}
                  onClick={addToDesign}
                >
                  <UiIcon name="add" size={18} /> Add to design
                </button>
              </>
            )}
          </PanelSection>
        </>
      )}
    </>
  );
}

const NEW_COLLECTION = '\u0000new';

interface DragState {
  index: number;
  mode: 'move' | 'resize' | 'create';
  startX: number;
  startY: number;
  original: BoundingBox;
}

function SheetImport(): JSX.Element {
  const customShapes = useCustomShapeStore((state) => state.shapes);
  const saveMany = useCustomShapeStore((state) => state.saveMany);
  const [source, setSource] = useState<DecodedImage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [detection, setDetection] = useState<'auto' | 'grid'>('auto');
  const [rows, setRows] = useState(4);
  const [columns, setColumns] = useState(4);
  const [autoSeparation, setAutoSeparation] = useState(true);
  const [separation, setSeparation] = useState(20);
  const [autoTolerance, setAutoTolerance] = useState(true);
  const [tolerance, setTolerance] = useState(28);
  const [minSize, setMinSize] = useState(4);
  const [profile, setProfile] = useState<ImageTraceProfile>('stitch-ready');
  const [autoColors, setAutoColors] = useState(true);
  const [colors, setColors] = useState(5);
  const [backgroundMode, setBackgroundMode] = useState<ImageBackgroundMode>('auto');
  const [scan, setScan] = useState<SheetResult | null>(null);
  const [cells, setCells] = useState<EditableCell[]>([]);
  const [scanning, setScanning] = useState(false);
  const [excluded, setExcluded] = useState<ReadonlySet<number>>(new Set());
  const [editBoxes, setEditBoxes] = useState(false);
  const [selectedCell, setSelectedCell] = useState<number | null>(null);
  const [destination, setDestination] = useState<string>(NEW_COLLECTION);
  const [newCollection, setNewCollection] = useState('');
  const [baseName, setBaseName] = useState('Icon');
  const [importing, setImporting] = useState<{ done: number; total: number } | null>(null);
  const contactRef = useRef<HTMLCanvasElement | null>(null);
  const requestId = useRef(0);
  const drag = useRef<DragState | null>(null);
  const importWorker = useRef<Worker | null>(null);

  const collections = useMemo(() => {
    const names = new Set<string>();
    for (const shape of customShapes) if (shape.collection) names.add(shape.collection);
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [customShapes]);

  const chooseFile = async (): Promise<void> => {
    const picked = await pickImage();
    if (picked === null) return;
    if (picked === 'unreadable') {
      setError('That image could not be read. Try PNG, JPEG, WebP, BMP, GIF, or SVG.');
      return;
    }
    setSource(picked);
    setBaseName(baseNameOf(picked.name));
    setNewCollection((current) => current || baseNameOf(picked.name));
    setExcluded(new Set());
    setStatus(null);
    setError(null);
  };

  useEffect(() => {
    if (!source) {
      setScan(null);
      setCells([]);
      return;
    }
    const worker = createImportWorker();
    const id = ++requestId.current;
    const timer = window.setTimeout(() => {
      setScanning(true);
      const request: ImageImportWorkerRequest = {
        id,
        type: 'scan-sheet',
        image: source.image,
        detection,
        rows,
        columns,
        ...(autoSeparation ? {} : { separation }),
        ...(autoTolerance ? {} : { backgroundTolerance: tolerance }),
        minCellFraction: minSize / 100,
      };
      worker.postMessage(request);
    }, 150);
    worker.onmessage = (event: MessageEvent<ImageImportWorkerResponse>) => {
      const message = event.data;
      if (message.id !== id) return;
      if (message.type === 'sheet-result') {
        setScan(message.scan);
        setCells(message.scan.cells.map((cell) => ({ ...cell, edited: false })));
        setExcluded(
          new Set(message.scan.cells.filter((cell) => cell.likelyLabel).map((cell) => cell.index)),
        );
        setScanning(false);
        setError(null);
        worker.terminate();
      } else if (message.type === 'error') {
        setError(message.message);
        setScanning(false);
        worker.terminate();
      }
    };
    worker.onerror = () => {
      if (requestId.current !== id) return;
      setError('The sheet processor could not start. Please try the sheet again.');
      setScanning(false);
      worker.terminate();
    };
    return () => {
      clearTimeout(timer);
      worker.terminate();
    };
  }, [
    source,
    detection,
    rows,
    columns,
    autoSeparation,
    separation,
    autoTolerance,
    tolerance,
    minSize,
  ]);

  useEffect(() => {
    const canvas = contactRef.current;
    if (!canvas || !scan || !source) return;
    const image = new Image();
    image.onload = () => {
      const width = canvas.clientWidth;
      const height = Math.round((width * scan.height) / Math.max(1, scan.width));
      const ratio = window.devicePixelRatio || 1;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      canvas.style.height = `${height}px`;
      const context = canvas.getContext('2d');
      if (!context) return;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);
      const scale = width / scan.width;
      context.lineWidth = 1.5;
      context.font = '600 10px system-ui, sans-serif';
      context.textBaseline = 'top';
      for (const cell of cells) {
        const off = excluded.has(cell.index);
        const active = selectedCell === cell.index;
        const x = cell.box.minX * scale;
        const y = cell.box.minY * scale;
        const w = (cell.box.maxX - cell.box.minX) * scale;
        const h = (cell.box.maxY - cell.box.minY) * scale;
        if (off) {
          context.fillStyle = 'rgba(35, 31, 28, 0.55)';
          context.fillRect(x, y, w, h);
        }
        context.setLineDash(cell.likelyLabel ? [4, 3] : []);
        context.lineWidth = active ? 3 : 1.5;
        context.strokeStyle = off ? '#77736f' : cell.likelyLabel ? '#c27a22' : '#0c8c7d';
        context.strokeRect(x, y, w, h);
        context.fillStyle = off ? '#77736f' : '#08766a';
        context.fillText(String(cell.index + 1), x + 3, y + 3);
        if (editBoxes && active) {
          context.fillRect(x + w - 6, y + h - 6, 8, 8);
        }
      }
      context.setLineDash([]);
    };
    image.src = source.dataUrl;
  }, [scan, source, cells, excluded, editBoxes, selectedCell]);

  const canvasPoint = (
    event: ReactPointerEvent<HTMLCanvasElement>,
  ): { x: number; y: number } | null => {
    const canvas = contactRef.current;
    if (!canvas || !scan) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * scan.width,
      y: ((event.clientY - rect.top) / rect.height) * scan.height,
    };
  };

  const hitCell = (x: number, y: number): EditableCell | undefined =>
    [...cells]
      .reverse()
      .find(
        (cell) =>
          x >= cell.box.minX && x <= cell.box.maxX && y >= cell.box.minY && y <= cell.box.maxY,
      );

  const pointerDown = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const point = canvasPoint(event);
    if (!point || !scan) return;
    const hit = hitCell(point.x, point.y);
    if (!editBoxes) {
      if (!hit) return;
      setExcluded((current) => {
        const next = new Set(current);
        if (next.has(hit.index)) next.delete(hit.index);
        else next.add(hit.index);
        return next;
      });
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    if (hit) {
      setSelectedCell(hit.index);
      const handle = Math.max(8, scan.width * 0.015);
      const mode =
        point.x > hit.box.maxX - handle && point.y > hit.box.maxY - handle ? 'resize' : 'move';
      drag.current = {
        index: hit.index,
        mode,
        startX: point.x,
        startY: point.y,
        original: hit.box,
      };
    } else {
      const index = Math.max(-1, ...cells.map((cell) => cell.index)) + 1;
      const box = { minX: point.x, minY: point.y, maxX: point.x + 1, maxY: point.y + 1 };
      setCells((current) => [
        ...current,
        { index, box, sourceBox: box, pixelCount: 0, likelyLabel: false, edited: true },
      ]);
      setSelectedCell(index);
      drag.current = { index, mode: 'create', startX: point.x, startY: point.y, original: box };
    }
  };

  const pointerMove = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const currentDrag = drag.current;
    const point = canvasPoint(event);
    if (!currentDrag || !point || !scan) return;
    const clampX = (value: number): number => Math.max(0, Math.min(scan.width, value));
    const clampY = (value: number): number => Math.max(0, Math.min(scan.height, value));
    setCells((current) =>
      current.map((cell) => {
        if (cell.index !== currentDrag.index) return cell;
        let box: BoundingBox;
        if (currentDrag.mode === 'move') {
          const width = currentDrag.original.maxX - currentDrag.original.minX;
          const height = currentDrag.original.maxY - currentDrag.original.minY;
          const minX = Math.max(
            0,
            Math.min(scan.width - width, currentDrag.original.minX + point.x - currentDrag.startX),
          );
          const minY = Math.max(
            0,
            Math.min(
              scan.height - height,
              currentDrag.original.minY + point.y - currentDrag.startY,
            ),
          );
          box = { minX, minY, maxX: minX + width, maxY: minY + height };
        } else if (currentDrag.mode === 'resize') {
          box = {
            minX: currentDrag.original.minX,
            minY: currentDrag.original.minY,
            maxX: Math.max(currentDrag.original.minX + 3, clampX(point.x)),
            maxY: Math.max(currentDrag.original.minY + 3, clampY(point.y)),
          };
        } else {
          box = {
            minX: Math.min(currentDrag.startX, clampX(point.x)),
            minY: Math.min(currentDrag.startY, clampY(point.y)),
            maxX: Math.max(currentDrag.startX, clampX(point.x)),
            maxY: Math.max(currentDrag.startY, clampY(point.y)),
          };
        }
        const sourceBox = {
          minX: Math.round(box.minX * (scan.sourceWidth / scan.width)),
          minY: Math.round(box.minY * (scan.sourceHeight / scan.height)),
          maxX: Math.round(box.maxX * (scan.sourceWidth / scan.width)),
          maxY: Math.round(box.maxY * (scan.sourceHeight / scan.height)),
        };
        return { ...cell, box, sourceBox, edited: true };
      }),
    );
  };

  const pointerUp = (): void => {
    drag.current = null;
  };

  const included = useMemo(
    () =>
      cells.filter(
        (cell) =>
          !excluded.has(cell.index) &&
          cell.box.maxX - cell.box.minX >= 3 &&
          cell.box.maxY - cell.box.minY >= 3,
      ),
    [cells, excluded],
  );
  const targetCollection = destination === NEW_COLLECTION ? newCollection.trim() : destination;

  const runImport = (): void => {
    if (!source || included.length === 0 || importing) return;
    const worker = createImportWorker();
    importWorker.current = worker;
    const id = ++requestId.current;
    setImporting({ done: 0, total: included.length });
    setStatus(null);
    setError(null);
    worker.onmessage = (event: MessageEvent<ImageImportWorkerResponse>) => {
      const message = event.data;
      if (message.id !== id) return;
      if (message.type === 'sheet-progress') {
        setImporting({ done: message.done, total: message.total });
      } else if (message.type === 'sheet-imported') {
        void saveMany(message.shapes).then((ok) => {
          setImporting(null);
          if (!ok) setError('Those icons could not be saved to your library.');
          else
            setStatus(
              `Added ${message.shapes.length} icon${message.shapes.length === 1 ? '' : 's'}` +
                (targetCollection ? ` to “${targetCollection}”` : '') +
                (message.skipped ? ` · ${message.skipped} empty selection(s) skipped` : ''),
            );
          worker.terminate();
          importWorker.current = null;
        });
      } else if (message.type === 'error') {
        setImporting(null);
        setError(message.message);
        worker.terminate();
        importWorker.current = null;
      }
    };
    worker.onerror = () => {
      if (requestId.current !== id) return;
      setImporting(null);
      setError('The icon import stopped unexpectedly. Nothing was added.');
      importWorker.current = null;
      worker.terminate();
    };
    const request: ImageImportWorkerRequest = {
      id,
      type: 'import-sheet',
      image: source.image,
      detection,
      rows,
      columns,
      ...(autoSeparation ? {} : { separation }),
      ...(autoTolerance ? {} : { backgroundTolerance: tolerance }),
      minCellFraction: minSize / 100,
      selections: included.map((cell) => ({
        detectedIndex: cell.index,
        sourceBox: cell.sourceBox,
        edited: cell.edited,
      })),
      profile,
      autoColors,
      colors,
      backgroundMode,
      baseName: baseName.trim() || 'Icon',
      ...(targetCollection ? { collection: targetCollection } : {}),
    };
    worker.postMessage(request);
  };

  return (
    <>
      <PanelSection title="Choose an icon sheet">
        <p className="muted small">
          We find each drawing, keep its full source resolution, and add it as a reusable shape.
        </p>
        <button type="button" className="primary" onClick={() => void chooseFile()}>
          Choose a sheet…
        </button>
        {source && <p className="file-chip">{source.name}</p>}
        {error && <p className="warn small">{error}</p>}
      </PanelSection>

      {source && (
        <>
          <PanelSection title="Find the icons">
            <div className="segmented segmented-small">
              <button
                type="button"
                className={detection === 'auto' ? 'segment segment-active' : 'segment'}
                onClick={() => setDetection('auto')}
              >
                Auto-detect
              </button>
              <button
                type="button"
                className={detection === 'grid' ? 'segment segment-active' : 'segment'}
                onClick={() => setDetection('grid')}
              >
                Grid
              </button>
            </div>
            {detection === 'grid' ? (
              <>
                <NumberField
                  label="Rows"
                  value={rows}
                  min={1}
                  max={30}
                  decimals={0}
                  onChange={setRows}
                />
                <NumberField
                  label="Columns"
                  value={columns}
                  min={1}
                  max={30}
                  decimals={0}
                  onChange={setColumns}
                />
              </>
            ) : (
              <>
                <CheckboxField
                  label="Measure spacing automatically"
                  checked={autoSeparation}
                  onChange={(next) => {
                    if (!next && scan) setSeparation(scan.separationUsed);
                    setAutoSeparation(next);
                  }}
                />
                {!autoSeparation && (
                  <SliderField
                    label="Joining distance"
                    value={separation}
                    min={0}
                    max={120}
                    format={(value) => `${value} px`}
                    onChange={setSeparation}
                  />
                )}
              </>
            )}
            <CheckboxField
              label="Measure the page background"
              checked={autoTolerance}
              onChange={(next) => {
                if (!next && scan) setTolerance(scan.toleranceUsed);
                setAutoTolerance(next);
              }}
            />
            {!autoTolerance && (
              <SliderField
                label="Background tolerance"
                value={tolerance}
                min={6}
                max={96}
                step={2}
                onChange={setTolerance}
              />
            )}
            <SliderField
              label="Smallest mark to keep"
              value={minSize}
              min={1}
              max={25}
              format={(value) => `${value}%`}
              onChange={setMinSize}
            />
          </PanelSection>

          <PanelSection
            title="Check every selection"
            action={
              cells.length ? (
                <button
                  type="button"
                  className={editBoxes ? 'small-button active' : 'small-button'}
                  onClick={() => setEditBoxes(!editBoxes)}
                >
                  {editBoxes ? 'Done adjusting' : 'Adjust boxes'}
                </button>
              ) : undefined
            }
          >
            {scanning && <p className="muted small">Reading the sheet…</p>}
            <canvas
              ref={contactRef}
              className={
                editBoxes ? 'trace-preview contact-sheet editing' : 'trace-preview contact-sheet'
              }
              onPointerDown={pointerDown}
              onPointerMove={pointerMove}
              onPointerUp={pointerUp}
              onPointerCancel={pointerUp}
            />
            <p className="muted small">
              {scan
                ? `${included.length} of ${cells.length} selected · ${Math.round(scan.confidence * 100)}% detection confidence`
                : 'Nothing found yet'}
            </p>
            <p className="muted small">
              {editBoxes
                ? 'Drag a box to move it, drag its lower-right handle to resize it, or drag on empty space to add a missing icon.'
                : 'Click a box to include or exclude it.'}
            </p>
            <div className="button-row">
              <button type="button" className="link" onClick={() => setExcluded(new Set())}>
                Select all
              </button>
              <button
                type="button"
                className="link"
                onClick={() => setExcluded(new Set(cells.map((cell) => cell.index)))}
              >
                Select none
              </button>
              {editBoxes && selectedCell !== null && (
                <button
                  type="button"
                  className="link danger-link"
                  onClick={() => {
                    setCells((current) => current.filter((cell) => cell.index !== selectedCell));
                    setSelectedCell(null);
                  }}
                >
                  Delete box
                </button>
              )}
            </div>
            {scan?.warnings.map((warning) => (
              <p key={warning} className="warn small">
                {warning}
              </p>
            ))}
          </PanelSection>

          <PanelSection title="Choose the finish">
            <ProfilePicker value={profile} onChange={setProfile} />
            <CheckboxField
              label="Choose colours automatically"
              checked={autoColors}
              onChange={setAutoColors}
            />
            {!autoColors && (
              <SliderField
                label="Thread colours"
                value={colors}
                min={2}
                max={8}
                onChange={setColors}
              />
            )}
            <SelectField<ImageBackgroundMode>
              label="Background"
              value={backgroundMode}
              options={[
                { value: 'auto', label: 'Detect automatically' },
                { value: 'remove', label: 'Remove edge colour' },
                { value: 'keep', label: 'Keep everything' },
              ]}
              onChange={setBackgroundMode}
            />
          </PanelSection>

          <PanelSection title="Save to the library">
            <SelectField
              label="Collection"
              value={destination}
              options={[
                ...collections.map((name) => ({ value: name, label: name })),
                { value: NEW_COLLECTION, label: 'New collection…' },
              ]}
              onChange={setDestination}
            />
            {destination === NEW_COLLECTION && (
              <Field label="Collection name">
                <input
                  type="text"
                  value={newCollection}
                  maxLength={40}
                  placeholder="Autumn Market"
                  onChange={(event) => setNewCollection(event.target.value)}
                />
              </Field>
            )}
            <Field label="Icon names">
              <input
                type="text"
                value={baseName}
                onChange={(event) => setBaseName(event.target.value)}
              />
            </Field>
            <div className="button-row" aria-live="polite">
              <button
                type="button"
                className="primary"
                disabled={!included.length || importing !== null}
                onClick={runImport}
              >
                {importing
                  ? `Creating ${importing.done} of ${importing.total}…`
                  : `Add ${included.length} icon${included.length === 1 ? '' : 's'}`}
              </button>
              {importing && (
                <button
                  type="button"
                  onClick={() => {
                    importWorker.current?.terminate();
                    importWorker.current = null;
                    setImporting(null);
                    setStatus('Import cancelled. Nothing was added.');
                  }}
                >
                  Cancel
                </button>
              )}
            </div>
            {status && <p className="success small">{status}</p>}
          </PanelSection>
        </>
      )}
    </>
  );
}
