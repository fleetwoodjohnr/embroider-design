import { create } from 'zustand';

export type AppTheme = 'light' | 'dark';

interface UiState {
  theme: AppTheme;
  setTheme(theme: AppTheme): void;
  toggleTheme(): void;
}

function storedTheme(): AppTheme {
  try {
    return window.localStorage.getItem('embroider-design-theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export const useUiStore = create<UiState>((set, get) => ({
  theme: storedTheme(),
  setTheme: (theme) => {
    try {
      window.localStorage.setItem('embroider-design-theme', theme);
    } catch {
      // A locked-down web storage policy should not stop theme changes.
    }
    set({ theme });
  },
  toggleTheme: () => get().setTheme(get().theme === 'light' ? 'dark' : 'light'),
}));
