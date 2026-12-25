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

interface UiState {
  sidebarCollapsed: boolean;
  density: UiDensity;
  commandPaletteOpen: boolean;
  createInvestigationOpen: boolean;
  activeInvestigationContext: { id: string; title: string } | null;
  toggleSidebar: () => void;
  setDensity: (density: UiDensity) => void;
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

function initialSidebarCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth < 900;
}

export const useUiStore = create<UiState>((set) => ({
  sidebarCollapsed: initialSidebarCollapsed(),
  density: readStoredDensity(),
  commandPaletteOpen: false,
  createInvestigationOpen: false,
  activeInvestigationContext: null,
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  setDensity: (density) => {
    try {
      window.localStorage.setItem('obscura:density', density);
    } catch {
      // Ignore storage quota / private mode failures
    }
    set({ density });
  },
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setCreateInvestigationOpen: (open) => set({ createInvestigationOpen: open }),
  setActiveInvestigationContext: (ctx) => set({ activeInvestigationContext: ctx }),
}));
