import { create } from 'zustand';

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
}

interface ToastState {
  items: ToastItem[];
  push: (toast: Omit<ToastItem, 'id'>) => void;
  dismiss: (id: string) => void;
}

export const useToastStore = create<ToastState>((set) => ({
  items: [],
  push: (toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((state) => ({ items: [...state.items, { ...toast, id }] }));
    window.setTimeout(() => {
      set((state) => ({ items: state.items.filter((t) => t.id !== id) }));
    }, 4500);
  },
  dismiss: (id) => set((state) => ({ items: state.items.filter((t) => t.id !== id) })),
}));

export type UiDensity = 'comfortable' | 'compact';

/** `system` follows the computer's own light or dark setting. */
export type UiTheme = 'system' | 'light' | 'dark';

const THEME_KEY = 'obscura:theme';

function readStoredTheme(): UiTheme {
  try {
    const val = window.localStorage.getItem(THEME_KEY);
    return val === 'light' || val === 'dark' ? val : 'system';
  } catch {
    return 'system';
  }
}

/** Puts the theme on the page. index.html does the same before the first paint. */
function applyTheme(theme: UiTheme): void {
  const dark =
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches === true);
  document.documentElement.classList.toggle('dark', dark);
}

interface UiState {
  sidebarCollapsed: boolean;
  density: UiDensity;
  theme: UiTheme;
  commandPaletteOpen: boolean;
  createInvestigationOpen: boolean;
  activeInvestigationContext: { id: string; title: string } | null;
  toggleSidebar: () => void;
  setDensity: (density: UiDensity) => void;
  setTheme: (theme: UiTheme) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setCreateInvestigationOpen: (open: boolean) => void;
  setActiveInvestigationContext: (ctx: { id: string; title: string } | null) => void;
}

function readStoredDensity(): UiDensity {
  try {
    const val = window.localStorage.getItem('obscura:density');
    return val === 'compact' ? 'compact' : 'comfortable';
  } catch {
    return 'comfortable';
  }
}

export const useUiStore = create<UiState>((set) => ({
  sidebarCollapsed: false,
  density: readStoredDensity(),
  theme: readStoredTheme(),
  commandPaletteOpen: false,
  createInvestigationOpen: false,
  activeInvestigationContext: null,
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  setDensity: (density) => {
    try {
      window.localStorage.setItem('obscura:density', density);
    } catch {
      // The choice then lasts until the page is closed.
    }
    set({ density });
  },
  setTheme: (theme) => {
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // The choice then lasts until the page is closed.
    }
    applyTheme(theme);
    set({ theme });
  },
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setCreateInvestigationOpen: (open) => set({ createInvestigationOpen: open }),
  setActiveInvestigationContext: (ctx) => set({ activeInvestigationContext: ctx }),
}));

if (typeof window !== 'undefined') {
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    applyTheme(useUiStore.getState().theme);
  });
}
