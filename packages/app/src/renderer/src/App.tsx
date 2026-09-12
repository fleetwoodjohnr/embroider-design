import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createStitchLayer,
  deserializeDocument,
  formatForExtension,
  readPattern,
  mmToUnits,
  serializeDocument,
  unitsToMm,
  type FormatId,
} from '@embroider-design/engine';
import type { MenuCommand } from '../../shared/ipc-contract.js';
import { useDocumentStore, type ToolId } from './state/document-store.js';
import { useCustomShapeStore } from './state/custom-shape-store.js';
import { useFontStore } from './state/font-store.js';
import {
  applyCombine,
  applyHollow,
  applyOutline,
  saveSelectionAsShape,
} from './state/shape-actions.js';
import { useCompiledPattern } from './state/use-compiled-pattern.js';
import { DesignCanvas } from './canvas/DesignCanvas.js';
import { StitchPreview } from './canvas/StitchPreview.js';
import { LayerPanel } from './panels/LayerPanel.js';
import { PropertiesPanel } from './panels/PropertiesPanel.js';
import { ShapesPanel } from './panels/ShapesPanel.js';
import { ImageImportPanel, type ImageImportMode } from './panels/ImageImportPanel.js';
import { PackageImportPanel } from './panels/PackageImportPanel.js';
import { HoopPanel } from './panels/HoopPanel.js';
import { ExportPanel } from './panels/ExportPanel.js';
import { UpdateBanner, updateStatusLabel, useUpdateState } from './components/UpdateBanner.js';
import { BrandMark, UiIcon, type UiIconName } from './components/UiIcon.js';
import { useUiStore } from './state/ui-store.js';

/**
 * The application shell.
 *
 * One compile result feeds the canvas, the layer list, the preview and the
 * export panel, so every number the user sees comes from the same pass that
 * writes the file. The tabs on the right are a deliberate choice over floating
 * palettes: on a laptop screen the canvas is the scarce resource.
 */

const TOOLS: { id: ToolId; icon: UiIconName; title: string; key: string }[] = [
  { id: 'select', icon: 'select', title: 'Select and move (V)', key: 'v' },
  { id: 'rectangle', icon: 'rectangle', title: 'Rectangle (R)', key: 'r' },
  { id: 'ellipse', icon: 'ellipse', title: 'Ellipse (E)', key: 'e' },
  { id: 'polygon', icon: 'polygon', title: 'Polygon (P)', key: 'p' },
  { id: 'star', icon: 'star', title: 'Star (S)', key: 's' },
  { id: 'line', icon: 'line', title: 'Line (L)', key: 'l' },
  { id: 'freehand', icon: 'draw', title: 'Freehand (F)', key: 'f' },
  { id: 'text', icon: 'text', title: 'Text (T)', key: 't' },
];

/** What Shape ▸ Hollow uses, matching the Combine panel's opening value. */
const MENU_HOLLOW_WALL_MM = 2;

/** Arrow-key nudge directions, in document space (Y grows downwards). */
const NUDGE_KEYS: Record<string, { x: number; y: number } | undefined> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

type PanelTab = 'layers' | 'properties' | 'shapes' | 'image' | 'package' | 'hoop' | 'export';
type WorkspaceTask = 'add' | 'edit' | 'preview' | 'export';

const TASKS: { id: WorkspaceTask; label: string; icon: UiIconName }[] = [
  { id: 'add', label: 'Add', icon: 'add' },
  { id: 'edit', label: 'Edit', icon: 'edit' },
  { id: 'preview', label: 'Preview', icon: 'preview' },
  { id: 'export', label: 'Export', icon: 'export' },
];

const PANEL_LABELS: Record<PanelTab, string> = {
  layers: 'Layers',
  properties: 'Stitch settings',
  shapes: 'Shapes & icons',
  image: 'Import artwork',
  package: 'Install a collection',
  hoop: 'Hoop & fabric',
  export: 'Export your design',
};

export function App(): JSX.Element {
  const store = useDocumentStore;
  const documentName = useDocumentStore((state) => state.document.name);
  const dirty = useDocumentStore((state) => state.dirty);
  const showPreview = useDocumentStore((state) => state.showPreview);
  const tool = useDocumentStore((state) => state.tool);
  const setTool = useDocumentStore((state) => state.setTool);
  const view = useDocumentStore((state) => state.view);
  const canUndo = useDocumentStore((state) => state.canUndo);
  const canRedo = useDocumentStore((state) => state.canRedo);
  const theme = useUiStore((state) => state.theme);
  const toggleTheme = useUiStore((state) => state.toggleTheme);

  const scanFonts = useFontStore((state) => state.scan);
  const addFontFile = useFontStore((state) => state.addFontFile);
  const loadCustomShapes = useCustomShapeStore((state) => state.load);

  const compile = useCompiledPattern();
  const update = useUpdateState();
  const [task, setTask] = useState<WorkspaceTask>('add');
  const [tab, setTab] = useState<PanelTab>('shapes');
  const [status, setStatus] = useState<string | null>(null);
  // Owned here rather than inside the panel, so the two menu items can each
  // open the Image tab in the mode they name.
  const [imageMode, setImageMode] = useState<ImageImportMode>('design');

  // Menu commands arrive asynchronously, so the handler is kept in a ref and
  // the IPC subscription is made once. Re-subscribing on every render would
  // drop commands that land between the unsubscribe and the resubscribe.
  const commandRef = useRef<(command: MenuCommand) => void>(() => undefined);

  useEffect(() => {
    window.document.documentElement.dataset.theme = theme;
  }, [theme]);

  const chooseTask = (next: WorkspaceTask): void => {
    const state = store.getState();
    setTask(next);
    if (next === 'preview') {
      if (!state.showPreview) state.togglePreview();
      return;
    }
    if (state.showPreview) state.togglePreview();
    if (next === 'add' && !['shapes', 'image', 'package'].includes(tab)) setTab('shapes');
    if (next === 'edit' && !['layers', 'properties', 'hoop'].includes(tab)) setTab('layers');
    if (next === 'export') setTab('export');
  };

  const openPanel = (next: PanelTab): void => {
    setTab(next);
    if (['shapes', 'image', 'package'].includes(next)) setTask('add');
    else if (['layers', 'properties', 'hoop'].includes(next)) setTask('edit');
    else setTask('export');
    const state = store.getState();
    if (state.showPreview) state.togglePreview();
  };

  useEffect(() => {
    void scanFonts();
    // Loaded at startup rather than when the Shapes tab is first opened, so a
    // saved shape can be placed straight from a search without a pause.
    void loadCustomShapes();
  }, [scanFonts, loadCustomShapes]);

  useEffect(() => {
    window.embroider.setDocumentEdited(dirty, documentName || 'Untitled');
  }, [dirty, documentName]);

  const saveProject = useCallback(
    async (forcePrompt = false): Promise<boolean> => {
      const state = store.getState();
      const saved = await window.embroider.saveProject(
        {
          path: forcePrompt ? null : state.filePath,
          suggestedName: `${state.document.name || 'design'}.embd`,
        },
        serializeDocument(state.document),
      );
      if (!saved) return false;
      store.getState().markSaved(saved.path);
      setStatus(`Saved to ${saved.path}`);
      return true;
    },
    [store],
  );

  /** Returns false when the user cancels. */
  const confirmDiscard = useCallback(async (): Promise<boolean> => {
    const state = store.getState();
    if (!state.dirty) return true;
    const answer = await window.embroider.confirmDiscard(state.document.name || 'Untitled');
    if (answer === 'cancel') return false;
    if (answer === 'discard') return true;
    return saveProject();
  }, [store, saveProject]);

  const openProject = useCallback(async (): Promise<void> => {
    if (!(await confirmDiscard())) return;
    const file = await window.embroider.openProject();
    if (!file) return;
    try {
      store.getState().replaceDocument(deserializeDocument(file.text), file.path);
      setStatus(`Opened ${file.name}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'That project could not be opened');
    }
  }, [confirmDiscard, store]);

  const openEmbroideryFile = useCallback(async (): Promise<void> => {
    const file = await window.embroider.openEmbroidery();
    if (!file) return;
    try {
      const format = formatForExtension(file.name);
      const pattern = readPattern(file.data, format?.id as FormatId | undefined);
      if (pattern.stitches.length === 0) {
        setStatus(`${file.name} contains no stitches`);
        return;
      }
      // Machine files sit around the origin; move it into the hoop so it is
      // visible instead of a quarter off the top-left corner.
      const state = store.getState();
      const layer = createStitchLayer(pattern.stitches, pattern.threads, {
        sourceFormat: format?.id,
        sourceName: file.name,
        name: file.name,
        index: state.document.layers.length,
      });
      state.addLayer(layer);
      const bounds = pattern.getBounds();
      state.updateLayer(layer.id, (current) => ({
        ...current,
        transform: {
          ...current.transform,
          e: current.transform.e - bounds.minX + 100,
          f: current.transform.f - bounds.minY + 100,
        },
      }));
      setStatus(
        `Imported ${pattern.stitches.length.toLocaleString()} stitches from ${file.name}` +
          ` (${unitsToMm(bounds.maxX - bounds.minX).toFixed(0)} x ` +
          `${unitsToMm(bounds.maxY - bounds.minY).toFixed(0)} mm)`,
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'That file could not be read');
    }
  }, [store]);

  commandRef.current = (command: MenuCommand): void => {
    const state = store.getState();
    switch (command) {
      case 'new':
        void confirmDiscard().then((ok) => {
          if (ok) store.getState().newDocument();
        });
        return;
      case 'open':
        void openProject();
        return;
      case 'save':
        void saveProject();
        return;
      case 'save-as':
        void saveProject(true);
        return;
      case 'undo':
        state.undo();
        return;
      case 'redo':
        state.redo();
        return;
      case 'import-image':
        setImageMode('design');
        openPanel('image');
        return;
      case 'import-icon-sheet':
        setImageMode('sheet');
        openPanel('image');
        return;
      case 'import-embroidery':
        void openEmbroideryFile();
        return;
      case 'add-font':
        void addFontFile();
        return;
      case 'install-package':
        openPanel('package');
        return;
      case 'export':
        chooseTask('export');
        return;
      case 'zoom-in':
        state.zoomBy(1.25);
        return;
      case 'zoom-out':
        state.zoomBy(1 / 1.25);
        return;
      case 'zoom-fit': {
        const host = window.document.querySelector('.canvas-host');
        if (host) state.fitToHoop(host.clientWidth, host.clientHeight);
        return;
      }
      case 'toggle-preview':
        state.togglePreview();
        setTask(state.showPreview ? 'edit' : 'preview');
        if (state.showPreview) setTab('layers');
        return;
      case 'delete-layer':
        state.removeSelection();
        return;
      case 'duplicate-layer':
        state.duplicateSelection();
        return;
      case 'select-all':
        state.selectAll();
        return;
      case 'deselect':
        state.clearSelection();
        return;
      case 'group':
        state.groupSelection();
        return;
      case 'ungroup':
        state.ungroupSelection();
        return;
      case 'shapes':
        openPanel('shapes');
        return;
      case 'combine-union':
        setStatus(applyCombine('union'));
        return;
      case 'combine-subtract':
        setStatus(applyCombine('difference'));
        return;
      case 'combine-intersect':
        setStatus(applyCombine('intersection'));
        return;
      case 'combine-exclude':
        setStatus(applyCombine('xor'));
        return;
      case 'hollow': {
        // The menu has no slider, so it uses the same 2 mm the panel opens on
        // and points at the panel for anything else.
        const message = applyHollow(mmToUnits(MENU_HOLLOW_WALL_MM));
        setStatus(
          message ??
            `Hollowed with a ${MENU_HOLLOW_WALL_MM} mm wall — change it under Settings.`,
        );
        return;
      }
      case 'outline-text':
        setStatus(applyOutline());
        return;
      case 'save-custom-shape': {
        const name = window.prompt('Save the selection as a shape. Name it:', '');
        if (name === null) return;
        void saveSelectionAsShape(name).then(setStatus);
        return;
      }
      case 'check-for-updates':
        void window.embroider.checkForUpdates().then((result) => {
          setStatus(updateStatusLabel(result) ?? 'You are on the latest version.');
        });
        return;
      case 'about':
        void window.embroider.getVersion().then((version) => {
          setStatus(
            `Embroider Design ${version} — free embroidery CAD. Always test-stitch before you trust a design.`,
          );
        });
        return;
    }
  };

  useEffect(() => {
    const offMenu = window.embroider.onMenuCommand((command) => commandRef.current(command));
    const offClose = window.embroider.onCloseRequested(() => {
      void confirmDiscard().then((ok) => {
        if (ok) window.embroider.closeWindow();
      });
    });
    return () => {
      offMenu();
      offClose();
    };
  }, [confirmDiscard]);

  // Editing shortcuts, but never while typing into a field.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const state = store.getState();
      const control = event.ctrlKey || event.metaKey;

      // Ctrl combinations also arrive from the application menu's accelerators.
      // Handling them here as well keeps the shortcuts working when focus is
      // somewhere the menu does not reach, and both paths call the same action.
      if (control) {
        switch (event.key.toLowerCase()) {
          case 'z':
            if (event.shiftKey) state.redo();
            else state.undo();
            event.preventDefault();
            return;
          case 'y':
            state.redo();
            event.preventDefault();
            return;
          case 'a':
            if (event.shiftKey) state.clearSelection();
            else state.selectAll();
            event.preventDefault();
            return;
          case 'g':
            if (event.shiftKey) state.ungroupSelection();
            else state.groupSelection();
            event.preventDefault();
            return;
          default:
            return;
        }
      }
      if (event.altKey) return;

      if (event.key === 'Escape') {
        state.setTool('select');
        state.setPendingShape(null);
        state.clearSelection();
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (state.selectedLayerIds.length > 0) {
          state.removeSelection();
          event.preventDefault();
        }
        return;
      }

      const nudge = NUDGE_KEYS[event.key];
      if (nudge) {
        if (state.selectedLayerIds.length === 0) return;
        // Shift nudges by a whole 5 mm; the plain step is 0.5 mm, which is
        // about the finest adjustment that survives being stitched.
        const step = mmToUnits(event.shiftKey ? 5 : 0.5);
        state.moveSelectionBy(nudge.x * step, nudge.y * step);
        event.preventDefault();
        return;
      }

      const match = TOOLS.find((entry) => entry.key === event.key.toLowerCase());
      if (match) state.setTool(match.id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [store]);

  const result = compile.result;
  const contextualTabs: { id: PanelTab; label: string; icon: UiIconName }[] =
    task === 'add'
      ? [
          { id: 'shapes', label: 'Shapes', icon: 'shapes' },
          { id: 'image', label: 'Artwork', icon: 'image' },
          { id: 'package', label: 'Install', icon: 'package' },
        ]
      : task === 'edit'
        ? [
            { id: 'layers', label: 'Layers', icon: 'layers' },
            { id: 'properties', label: 'Settings', icon: 'settings' },
            { id: 'hoop', label: 'Hoop', icon: 'hoop' },
          ]
        : [];

  return (
    <div className="app">
      <header className="toolbar">
        <div className="brand" title="Embroider Design">
          <BrandMark />
          <span>Embroider <strong>Design</strong></span>
        </div>

        <div className="tool-divider" />
        <div className="tool-group" aria-label="Drawing tools">
          {TOOLS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={tool === entry.id ? 'tool-button tool-active' : 'tool-button'}
              title={entry.title}
              onClick={() => {
                setTool(entry.id);
                if (showPreview) store.getState().togglePreview();
                setTask(entry.id === 'select' ? 'edit' : 'add');
                if (entry.id === 'select') setTab('layers');
              }}
              disabled={showPreview}
            >
              <UiIcon name={entry.icon} />
            </button>
          ))}
        </div>

        <div className="tool-divider" />
        <div className="tool-group" aria-label="History">
          <button type="button" className="tool-button" title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={() => store.getState().undo()}>
            <UiIcon name="undo" />
          </button>
          <button type="button" className="tool-button" title="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={() => store.getState().redo()}>
            <UiIcon name="redo" />
          </button>
        </div>

        <div className="document-title grow">
          <input
            className="document-name"
            value={documentName}
            onChange={(event) => store.getState().setName(event.target.value)}
            aria-label="Design name"
          />
          {dirty && <span className="dirty-dot" title="Unsaved changes" />}
        </div>

        <div className="tool-group">
          <button type="button" className="tool-button" title={`Use ${theme === 'light' ? 'dark' : 'light'} theme`} onClick={toggleTheme}>
            <UiIcon name={theme === 'light' ? 'moon' : 'sun'} />
          </button>
          <button type="button" className="save-button" onClick={() => void saveProject()}>
            <UiIcon name="save" /> Save
          </button>
          <button type="button" className="primary" onClick={() => chooseTask('export')}>
            Export
          </button>
        </div>
      </header>

      <UpdateBanner state={update} />

      <main className="workspace">
        <nav className="task-rail" aria-label="Design workflow">
          {TASKS.map((entry, index) => (
            <button
              key={entry.id}
              type="button"
              className={task === entry.id ? 'task-button task-active' : 'task-button'}
              onClick={() => chooseTask(entry.id)}
            >
              <span className="task-step">{index + 1}</span>
              <UiIcon name={entry.icon} />
              <span>{entry.label}</span>
            </button>
          ))}
          <div className="task-zoom">
            <button type="button" onClick={() => store.getState().zoomBy(1.25)} title="Zoom in">+</button>
            <span>{Math.round((view.zoom / 0.37795) * 100)}%</span>
            <button type="button" onClick={() => store.getState().zoomBy(1 / 1.25)} title="Zoom out">−</button>
            <button
              type="button"
              onClick={() => {
                const host = window.document.querySelector('.canvas-host');
                if (host) store.getState().fitToHoop(host.clientWidth, host.clientHeight);
              }}
            >
              Fit
            </button>
          </div>
        </nav>
        <div className="stage">
          {showPreview ? <StitchPreview compiled={result} /> : <DesignCanvas />}
        </div>

        <aside className="side-panel">
          <div className="panel-heading">
            <span className="eyebrow">{task === 'preview' ? 'Step 3 of 4' : task === 'export' ? 'Step 4 of 4' : task === 'edit' ? 'Step 2 of 4' : 'Step 1 of 4'}</span>
            <h2>{task === 'preview' ? 'Preview your stitches' : PANEL_LABELS[tab]}</h2>
          </div>
          {contextualTabs.length > 0 && <nav className="tab-bar">
            {contextualTabs.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={tab === entry.id ? 'tab tab-active' : 'tab'}
                onClick={() => setTab(entry.id)}
              >
                <UiIcon name={entry.icon} />
                <span>{entry.label}</span>
              </button>
            ))}
          </nav>}
          <div className="panel-scroll">
            {task === 'preview' && (
              <div className="preview-guide">
                <div className="preview-score">
                  <UiIcon name="preview" />
                  <strong>{result ? `${result.totalStitches.toLocaleString()} stitches` : 'Add artwork to begin'}</strong>
                  <span>{result ? `${result.colorBlocks} thread colours · about ${Math.round(result.estimatedMinutes)} minutes` : 'Your stitch simulation will appear here.'}</span>
                </div>
                <p className="muted small">Use the playback controls below the hoop to inspect sewing order, jumps, and each colour block before exporting.</p>
                {result && !result.hoopFit.fits && <p className="warn small">{result.hoopFit.message}</p>}
                <button type="button" className="primary" disabled={!result} onClick={() => chooseTask('export')}>Looks good — export</button>
              </div>
            )}
            {task === 'edit' && tab === 'layers' && <LayerPanel compiled={result} />}
            {task === 'edit' && tab === 'properties' && <PropertiesPanel compiled={result} />}
            {task === 'add' && tab === 'shapes' && <ShapesPanel />}
            {task === 'add' && tab === 'image' && (
              <ImageImportPanel mode={imageMode} onModeChange={setImageMode} />
            )}
            {task === 'add' && tab === 'package' && <PackageImportPanel />}
            {task === 'edit' && tab === 'hoop' && <HoopPanel compiled={result} />}
            {task === 'export' && <ExportPanel compiled={result} />}
          </div>
        </aside>
      </main>

      <footer className="status-bar">
        <span>
          {compile.compiling
            ? 'Generating stitches…'
            : compile.error
              ? compile.error
              : result
                ? `${result.totalStitches.toLocaleString()} stitches · ${result.colorBlocks} colour${
                    result.colorBlocks === 1 ? '' : 's'
                  } · ${Math.round(result.estimatedMinutes)} min`
                : 'Ready'}
        </span>
        {result && !result.hoopFit.fits && <span className="warn">{result.hoopFit.message}</span>}
        {result && result.warnings.length > 0 && result.hoopFit.fits && (
          <span className="warn" title={result.warnings.join('\n')}>
            {result.warnings.length} warning{result.warnings.length === 1 ? '' : 's'}
          </span>
        )}
        <span className="grow" />
        {updateStatusLabel(update) && (
          <span className={update.status === 'error' ? 'warn' : 'muted'}>
            {updateStatusLabel(update)}
          </span>
        )}
        {status && (
          <span className="status-message" onClick={() => setStatus(null)} role="presentation">
            {status}
          </span>
        )}
        {!compile.compiling && result && (
          <span className="muted">{compile.durationMs.toFixed(0)} ms</span>
        )}
      </footer>
    </div>
  );
}
