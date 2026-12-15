import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import {
  createStitchLayer,
  deserializeDocument,
  formatForExtension,
  readPattern,
  mmToUnits,
  serializeDocument,
  unitsToMm,
} from '@embroider-design/engine';
import type { LoadedFile, MenuCommand } from '../../shared/ipc-contract.js';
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
import { useUiStore, type DrawerId } from './state/ui-store.js';
import { DesignCanvas } from './canvas/DesignCanvas.js';
import { StitchPreview } from './canvas/StitchPreview.js';
import { LayerPanel } from './panels/LayerPanel.js';
import { DesignSummary, PropertiesPanel } from './panels/PropertiesPanel.js';
import { ShapesPanel } from './panels/ShapesPanel.js';
import { ImageImportPanel } from './panels/ImageImportPanel.js';
import { PackageImportPanel } from './panels/PackageImportPanel.js';
import { HoopPanel } from './panels/HoopPanel.js';
import { TextDrawer } from './panels/TextPanel.js';
import { UpdateBanner, updateStatusLabel, useUpdateState } from './components/UpdateBanner.js';
import { BrandMark, UiIcon, type UiIconName } from './components/UiIcon.js';
import { DialogHost, askText } from './components/Dialog.js';
import { ToastHost, toast } from './components/Toast.js';
import { MenuButton } from './components/MenuButton.js';
import { StartScreen } from './components/StartScreen.js';
import { ShortcutsDialog } from './components/ShortcutsDialog.js';
import { ExportDialog } from './components/ExportDialog.js';
import { stitchCheckSummary } from './components/StitchCheck.js';

/**
 * The application shell.
 *
 * Left: a rail of the things you can add or change, each opening one drawer.
 * Middle: the hoop. Right: the inspector, which always describes what is
 * selected — or, with nothing selected, the design as a whole and whether it
 * is ready to sew. One compile result feeds all of it, so every number on
 * screen comes from the same pass that writes the machine file.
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

const RAIL: { id: DrawerId; icon: UiIconName; label: string; title: string }[] = [
  { id: 'picture', icon: 'image', label: 'Picture', title: 'Picture to stitches' },
  { id: 'shapes', icon: 'shapes', label: 'Shapes', title: 'Shapes & icons' },
  { id: 'text', icon: 'text', label: 'Text', title: 'Lettering' },
  { id: 'layers', icon: 'layers', label: 'Layers', title: 'Layers & sewing order' },
  { id: 'hoop', icon: 'hoop', label: 'Hoop', title: 'Hoop & fit' },
];

/** Drawers that add to the design, and so need the design view rather than stitches. */
const ADDING: DrawerId[] = ['picture', 'shapes', 'text'];

/** What Shape ▸ Hollow uses, matching the Shape tools section's opening value. */
const MENU_HOLLOW_WALL_MM = 2;

const IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|bmp|gif|svg)$/i;

/** Arrow-key nudge directions, in document space (Y grows downwards). */
const NUDGE_KEYS: Record<string, { x: number; y: number } | undefined> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

/** Shows a shape-operation message, which is null when it simply worked. */
function say(message: string | null): void {
  if (message) toast(message);
}

function fitToWindow(): void {
  const host = window.document.querySelector('.canvas-host');
  if (host) useDocumentStore.getState().fitToHoop(host.clientWidth, host.clientHeight);
}

export function App(): JSX.Element {
  const store = useDocumentStore;
  const documentName = useDocumentStore((state) => state.document.name);
  const layerCount = useDocumentStore((state) => state.document.layers.length);
  const dirty = useDocumentStore((state) => state.dirty);
  const showPreview = useDocumentStore((state) => state.showPreview);
  const showGrid = useDocumentStore((state) => state.showGrid);
  const tool = useDocumentStore((state) => state.tool);
  const view = useDocumentStore((state) => state.view);
  const canUndo = useDocumentStore((state) => state.canUndo);
  const canRedo = useDocumentStore((state) => state.canRedo);
  const hasSelection = useDocumentStore((state) => state.selectedLayerIds.length > 0);

  const theme = useUiStore((state) => state.theme);
  const drawer = useUiStore((state) => state.drawer);
  const pictureMode = useUiStore((state) => state.pictureMode);
  const shapesView = useUiStore((state) => state.shapesView);
  const startOpen = useUiStore((state) => state.startOpen);
  const ui = useUiStore;

  const scanFonts = useFontStore((state) => state.scan);
  const addFontFile = useFontStore((state) => state.addFontFile);
  const loadCustomShapes = useCustomShapeStore((state) => state.load);

  const compile = useCompiledPattern();
  const update = useUpdateState();
  const [dragging, setDragging] = useState(false);

  // Menu commands arrive asynchronously, so the handler is kept in a ref and
  // the IPC subscription is made once. Re-subscribing on every render would
  // drop commands that land between the unsubscribe and the resubscribe.
  const commandRef = useRef<(command: MenuCommand) => void>(() => undefined);

  useEffect(() => {
    void scanFonts();
    // Loaded at startup rather than when the Shapes drawer is first opened, so
    // a saved shape can be placed straight from a search without a pause.
    void loadCustomShapes();
  }, [scanFonts, loadCustomShapes]);

  useEffect(() => {
    window.embroider.setDocumentEdited(dirty, documentName || 'Untitled');
  }, [dirty, documentName]);

  // Open on the whole hoop, whatever size the window came up at.
  useEffect(() => {
    requestAnimationFrame(fitToWindow);
  }, []);

  // The start screen gets out of the way as soon as there is something to see.
  useEffect(() => {
    if (layerCount > 0) ui.getState().setStartOpen(false);
  }, [layerCount, ui]);

  const setPreview = useCallback(
    (on: boolean): void => {
      if (store.getState().showPreview !== on) store.getState().togglePreview();
    },
    [store],
  );

  const toggleDrawer = (id: DrawerId): void => {
    if (ADDING.includes(id)) setPreview(false);
    ui.getState().toggleDrawer(id);
  };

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
      toast(`Saved to ${saved.path}`, 'success');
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

  const loadProjectText = useCallback(
    (text: string, path: string | null, name: string): void => {
      try {
        store.getState().replaceDocument(deserializeDocument(text), path);
        ui.getState().setStartOpen(false);
        toast(`Opened ${name}`, 'success');
        // Let the canvas lay out first; a design opened in a different hoop
        // would otherwise sit off-screen.
        requestAnimationFrame(fitToWindow);
      } catch (error) {
        toast(error instanceof Error ? error.message : 'That design could not be opened', 'warn');
      }
    },
    [store, ui],
  );

  const openProject = useCallback(async (): Promise<void> => {
    if (!(await confirmDiscard())) return;
    const file = await window.embroider.openProject();
    if (file) loadProjectText(file.text, file.path, file.name);
  }, [confirmDiscard, loadProjectText]);

  const importEmbroidery = useCallback(
    (file: Pick<LoadedFile, 'name' | 'data'>): void => {
      try {
        const format = formatForExtension(file.name);
        const pattern = readPattern(file.data, format?.id);
        if (pattern.stitches.length === 0) {
          toast(`${file.name} contains no stitches`, 'warn');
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
        toast(
          `Added ${pattern.stitches.length.toLocaleString()} stitches from ${file.name}` +
            ` (${unitsToMm(bounds.maxX - bounds.minX).toFixed(0)} × ` +
            `${unitsToMm(bounds.maxY - bounds.minY).toFixed(0)} mm)`,
          'success',
        );
      } catch (error) {
        toast(error instanceof Error ? error.message : 'That file could not be read', 'warn');
      }
    },
    [store],
  );

  const openEmbroideryFile = useCallback(async (): Promise<void> => {
    const file = await window.embroider.openEmbroidery();
    if (file) importEmbroidery(file);
  }, [importEmbroidery]);

  const newDesign = useCallback(async (): Promise<void> => {
    if (!(await confirmDiscard())) return;
    store.getState().newDocument();
    ui.getState().openDrawer(null);
    ui.getState().setStartOpen(true);
    setPreview(false);
    requestAnimationFrame(fitToWindow);
  }, [confirmDiscard, store, ui, setPreview]);

  /** Files dropped anywhere on the window go where they belong. */
  const onDrop = async (event: DragEvent<HTMLDivElement>): Promise<void> => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (!file) return;
    const name = file.name;
    if (/\.embd$/i.test(name)) {
      if (!(await confirmDiscard())) return;
      loadProjectText(await file.text(), window.embroider.pathForFile(file) || null, name);
    } else if (IMAGE_EXTENSIONS.test(name)) {
      setPreview(false);
      ui.getState().openPicture('design', {
        name,
        data: new Uint8Array(await file.arrayBuffer()),
      });
    } else if (formatForExtension(name)) {
      importEmbroidery({ name, data: new Uint8Array(await file.arrayBuffer()) });
    } else {
      toast(
        `${name} is not a file this app opens. Try a picture, an .embd design or a machine file.`,
        'warn',
      );
    }
  };

  commandRef.current = (command: MenuCommand): void => {
    const state = store.getState();
    switch (command) {
      case 'new':
        void newDesign();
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
        setPreview(false);
        ui.getState().openPicture('design');
        return;
      case 'import-icon-sheet':
        setPreview(false);
        ui.getState().openPicture('sheet');
        return;
      case 'import-embroidery':
        void openEmbroideryFile();
        return;
      case 'add-font':
        void addFontFile();
        return;
      case 'install-package':
        ui.getState().openShapes('install');
        return;
      case 'export':
        ui.getState().setExportOpen(true);
        return;
      case 'zoom-in':
        state.zoomBy(1.25);
        return;
      case 'zoom-out':
        state.zoomBy(1 / 1.25);
        return;
      case 'zoom-fit':
        fitToWindow();
        return;
      case 'toggle-preview':
        state.togglePreview();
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
        setPreview(false);
        ui.getState().openShapes('library');
        return;
      case 'combine-union':
        say(applyCombine('union'));
        return;
      case 'combine-subtract':
        say(applyCombine('difference'));
        return;
      case 'combine-intersect':
        say(applyCombine('intersection'));
        return;
      case 'combine-exclude':
        say(applyCombine('xor'));
        return;
      case 'hollow': {
        // The menu has no slider, so it uses the same 2 mm the inspector opens
        // on and points there for anything else.
        const message = applyHollow(mmToUnits(MENU_HOLLOW_WALL_MM));
        toast(
          message ??
            `Hollowed with a ${MENU_HOLLOW_WALL_MM} mm wall — change it under Shape tools.`,
        );
        return;
      }
      case 'outline-text':
        say(applyOutline());
        return;
      case 'save-custom-shape':
        void askText({
          title: 'Save as a shape',
          message: 'The selection is kept in your shape library, ready to use in any design.',
          confirm: 'Save shape',
        }).then((name) => {
          if (name !== null) void saveSelectionAsShape(name).then((message) => toast(message));
        });
        return;
      case 'shortcuts':
        ui.getState().setShortcutsOpen(true);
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

  // Editing shortcuts, but never while typing into a field or with a dialog open.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (window.document.querySelector('dialog[open]')) return;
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

      if (event.key === '?') {
        ui.getState().setShortcutsOpen(true);
        return;
      }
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

      if (state.showPreview) return;
      const match = TOOLS.find((entry) => entry.key === event.key.toLowerCase());
      if (match) state.setTool(match.id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [store, ui]);

  const result = compile.result;
  const check = stitchCheckSummary(result);
  const railEntry = RAIL.find((entry) => entry.id === drawer) ?? null;
  const updateLabel = updateStatusLabel(update);

  return (
    <div
      className="app"
      onDragOver={(event) => {
        event.preventDefault();
        if (!dragging) setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.relatedTarget) setDragging(false);
      }}
      onDrop={(event) => void onDrop(event)}
    >
      <header className="topbar">
        <div className="brand">
          <BrandMark size={28} />
          <span>Embroider Design</span>
        </div>

        <MenuButton
          label="File"
          className="topbar-button"
          items={[
            { label: 'New design', hint: 'Ctrl+N', onSelect: () => void newDesign() },
            { label: 'Open design…', hint: 'Ctrl+O', onSelect: () => void openProject() },
            { label: 'Save', hint: 'Ctrl+S', onSelect: () => void saveProject() },
            { label: 'Save as…', hint: 'Ctrl+Shift+S', onSelect: () => void saveProject(true) },
            'separator',
            {
              label: 'Picture to stitches…',
              hint: 'Ctrl+I',
              onSelect: () => commandRef.current('import-image'),
            },
            { label: 'Open a machine file…', onSelect: () => void openEmbroideryFile() },
            { label: 'Add a font file…', onSelect: () => void addFontFile() },
            'separator',
            {
              label: 'Export for your machine…',
              hint: 'Ctrl+E',
              onSelect: () => ui.getState().setExportOpen(true),
            },
          ]}
        >
          <UiIcon name="menu" size={18} /> File
        </MenuButton>

        <div className="topbar-group">
          <button
            type="button"
            className="icon-button"
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            disabled={!canUndo}
            onClick={() => store.getState().undo()}
          >
            <UiIcon name="undo" />
          </button>
          <button
            type="button"
            className="icon-button"
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
            disabled={!canRedo}
            onClick={() => store.getState().redo()}
          >
            <UiIcon name="redo" />
          </button>
        </div>

        <div className="document-title">
          <input
            className="document-name"
            value={documentName}
            onChange={(event) => store.getState().setName(event.target.value)}
            aria-label="Design name"
            spellCheck={false}
          />
          {dirty && <span className="dirty-dot" title="Unsaved changes" />}
        </div>

        <div className="view-switch" role="tablist" aria-label="View">
          <button
            type="button"
            role="tab"
            aria-selected={!showPreview}
            className={showPreview ? 'segment' : 'segment segment-active'}
            onClick={() => setPreview(false)}
          >
            <UiIcon name="edit" size={18} /> Design
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={showPreview}
            className={showPreview ? 'segment segment-active' : 'segment'}
            onClick={() => setPreview(true)}
            title="See every stitch the machine will sew (Ctrl+P)"
          >
            <UiIcon name="stitches" size={18} /> Stitches
          </button>
        </div>

        <div className="topbar-group topbar-end">
          <button
            type="button"
            className="icon-button"
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
            onClick={() => ui.getState().setShortcutsOpen(true)}
          >
            <UiIcon name="help" />
          </button>
          <button
            type="button"
            className="icon-button"
            title={`Use the ${theme === 'light' ? 'dark' : 'light'} theme`}
            aria-label="Switch theme"
            onClick={() => ui.getState().toggleTheme()}
          >
            <UiIcon name={theme === 'light' ? 'moon' : 'sun'} />
          </button>
          <button type="button" className="topbar-button" onClick={() => void saveProject()}>
            <UiIcon name="save" size={18} /> Save
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => ui.getState().setExportOpen(true)}
            disabled={!result || result.totalStitches === 0}
          >
            <UiIcon name="export" size={18} /> Export
          </button>
        </div>
      </header>

      <UpdateBanner state={update} />

      <main className={drawer ? 'workspace workspace-drawer' : 'workspace'}>
        <nav className="rail" aria-label="Add and arrange">
          <button
            type="button"
            className={startOpen ? 'rail-button rail-active' : 'rail-button'}
            onClick={() => {
              ui.getState().openDrawer(null);
              setPreview(false);
              ui.getState().setStartOpen(!startOpen);
            }}
          >
            <UiIcon name="home" size={22} />
            <span>Start</span>
          </button>
          {RAIL.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={drawer === entry.id ? 'rail-button rail-active' : 'rail-button'}
              aria-pressed={drawer === entry.id}
              title={entry.title}
              onClick={() => toggleDrawer(entry.id)}
            >
              <UiIcon name={entry.icon} size={22} />
              <span>{entry.label}</span>
            </button>
          ))}
        </nav>

        {railEntry && (
          <aside className="drawer" aria-label={railEntry.title}>
            <header className="drawer-header">
              <h2>{railEntry.title}</h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Close"
                onClick={() => ui.getState().openDrawer(null)}
              >
                <UiIcon name="close" />
              </button>
            </header>
            <div className="drawer-scroll">
              {drawer === 'picture' && <ImageImportPanel mode={pictureMode} />}
              {drawer === 'shapes' &&
                (shapesView === 'install' ? (
                  <>
                    <button
                      type="button"
                      className="link-button back-link"
                      onClick={() => ui.getState().openShapes('library')}
                    >
                      <UiIcon name="chevron" size={16} style={{ transform: 'scaleX(-1)' }} /> Back
                      to shapes
                    </button>
                    <PackageImportPanel />
                  </>
                ) : (
                  <ShapesPanel />
                ))}
              {drawer === 'text' && <TextDrawer />}
              {drawer === 'layers' && <LayerPanel compiled={result} />}
              {drawer === 'hoop' && <HoopPanel compiled={result} />}
            </div>
          </aside>
        )}

        <section className="stage">
          {showPreview ? <StitchPreview compiled={result} /> : <DesignCanvas />}

          {!showPreview && (
            <div className="floating-toolbar" role="toolbar" aria-label="Drawing tools">
              {TOOLS.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={tool === entry.id ? 'icon-button tool-active' : 'icon-button'}
                  title={entry.title}
                  aria-label={entry.title}
                  aria-pressed={tool === entry.id}
                  onClick={() => store.getState().setTool(entry.id)}
                >
                  <UiIcon name={entry.icon} />
                </button>
              ))}
              <span className="toolbar-divider" />
              <button
                type="button"
                className="icon-button"
                title="Zoom out (Ctrl+−)"
                aria-label="Zoom out"
                onClick={() => store.getState().zoomBy(1 / 1.25)}
              >
                <UiIcon name="zoom-out" />
              </button>
              <span className="zoom-readout">{Math.round((view.zoom / 0.37795) * 100)}%</span>
              <button
                type="button"
                className="icon-button"
                title="Zoom in (Ctrl++)"
                aria-label="Zoom in"
                onClick={() => store.getState().zoomBy(1.25)}
              >
                <UiIcon name="zoom-in" />
              </button>
              <button
                type="button"
                className="icon-button"
                title="Fit the hoop in the window (Ctrl+0)"
                aria-label="Fit to window"
                onClick={fitToWindow}
              >
                <UiIcon name="fit" />
              </button>
              <button
                type="button"
                className={showGrid ? 'icon-button tool-active' : 'icon-button'}
                title="Grid: 10 mm squares"
                aria-label="Show grid"
                aria-pressed={showGrid}
                onClick={() => store.getState().toggleGrid()}
              >
                <UiIcon name="grid" />
              </button>
            </div>
          )}

          {startOpen && !drawer && !showPreview && (
            <StartScreen
              onOpenDesign={() => void openProject()}
              onOpenMachineFile={() => void openEmbroideryFile()}
            />
          )}

          {dragging && (
            <div className="drop-overlay">
              <UiIcon name="upload" size={40} />
              <strong>Drop to open</strong>
              <span>A picture, an .embd design or a machine file</span>
            </div>
          )}
        </section>

        <aside className="inspector" aria-label="Inspector">
          <header className="drawer-header">
            <h2>{hasSelection ? 'Selection' : 'Your design'}</h2>
          </header>
          <div className="drawer-scroll">
            {hasSelection ? (
              <PropertiesPanel compiled={result} />
            ) : (
              <DesignSummary compiled={result} />
            )}
          </div>
        </aside>
      </main>

      <footer className="status-bar">
        <span>
          {compile.compiling
            ? 'Working out the stitches…'
            : compile.error
              ? compile.error
              : result && result.totalStitches > 0
                ? `${result.totalStitches.toLocaleString()} stitches · ${result.colorBlocks} colour${
                    result.colorBlocks === 1 ? '' : 's'
                  } · about ${Math.max(1, Math.round(result.estimatedMinutes))} min to sew`
                : 'Empty hoop'}
        </span>
        <span className="grow" />
        {updateLabel && (
          <span className={update.status === 'error' ? 'warn' : 'muted'}>{updateLabel}</span>
        )}
        {result && result.totalStitches > 0 && (
          <button
            type="button"
            className={check.ready ? 'status-chip status-ok' : 'status-chip status-warn'}
            title="Show the stitch check"
            onClick={() => {
              store.getState().clearSelection();
            }}
          >
            <UiIcon name={check.ready ? 'check-circle' : 'warning'} size={16} />
            {check.label}
          </button>
        )}
      </footer>

      <ExportDialog compiled={compile.compiling ? null : result} />
      <ShortcutsDialog />
      <DialogHost />
      <ToastHost />
    </div>
  );
}
