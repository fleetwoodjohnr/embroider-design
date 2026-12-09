import { create } from 'zustand';

export type AppTheme = 'light' | 'dark';

/** The left-hand drawers. One is open at a time, or none. */
export type DrawerId = 'shapes' | 'text' | 'picture' | 'layers' | 'hoop';

/** What the Picture drawer opens on. */
export type PictureMode = 'design' | 'sheet';

/** What the Shapes drawer opens on. */
export type ShapesView = 'library' | 'install';

/** A file dropped onto the window, waiting for the Picture drawer to read it. */
export interface DroppedFile {
  name: string;
  data: Uint8Array;
}

interface UiState {
  theme: AppTheme;
  drawer: DrawerId | null;
  pictureMode: PictureMode;
  shapesView: ShapesView;
  droppedImage: DroppedFile | null;
  exportOpen: boolean;
  shortcutsOpen: boolean;
  /** The start screen; it opens with the app and again on New or Start. */
  startOpen: boolean;
  setTheme(theme: AppTheme): void;
  toggleTheme(): void;
  /** Opens a drawer, or closes it if it is already the open one. */
  toggleDrawer(drawer: DrawerId): void;
  openDrawer(drawer: DrawerId | null): void;
  openPicture(mode: PictureMode, dropped?: DroppedFile): void;
  openShapes(view: ShapesView): void;
  takeDroppedImage(): DroppedFile | null;
  setExportOpen(open: boolean): void;
  setShortcutsOpen(open: boolean): void;
  setStartOpen(open: boolean): void;
}

const THEME_KEY = 'embroider-design-theme';

/** A saved choice wins; otherwise follow the desktop. */
function initialTheme(): AppTheme {
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // A locked-down storage policy just means no saved choice.
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/**
 * Applied here, synchronously, rather than in an effect: the canvas reads its
 * colours from CSS variables while it draws, and React runs a child's effects
 * before its parent's, so an effect in App would set the theme after the
 * canvas had already painted in the old one.
 */
function applyTheme(theme: AppTheme): void {
  window.document.documentElement.dataset.theme = theme;
}

const startTheme = initialTheme();
applyTheme(startTheme);

export const useUiStore = create<UiState>((set, get) => ({
  theme: startTheme,
  drawer: null,
  pictureMode: 'design',
  shapesView: 'library',
  droppedImage: null,
  exportOpen: false,
  shortcutsOpen: false,
  startOpen: true,
  setTheme: (theme) => {
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // A locked-down web storage policy should not stop theme changes.
    }
    applyTheme(theme);
    set({ theme });
  },
  toggleTheme: () => get().setTheme(get().theme === 'light' ? 'dark' : 'light'),
  toggleDrawer: (drawer) =>
    set(get().drawer === drawer ? { drawer: null } : { drawer, startOpen: false }),
  openDrawer: (drawer) => set(drawer ? { drawer, startOpen: false } : { drawer }),
  openPicture: (pictureMode, dropped) =>
    set({ drawer: 'picture', pictureMode, startOpen: false, droppedImage: dropped ?? null }),
  openShapes: (shapesView) => set({ drawer: 'shapes', shapesView, startOpen: false }),
  takeDroppedImage: () => {
    const dropped = get().droppedImage;
    if (dropped) set({ droppedImage: null });
    return dropped;
  },
  setExportOpen: (exportOpen) => set({ exportOpen }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  setStartOpen: (startOpen) => set({ startOpen }),
}));
