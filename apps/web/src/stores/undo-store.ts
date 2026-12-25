import { create } from 'zustand';

export interface UndoableCommand {
  readonly id: string;
  readonly label: string;
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
}

const MAX_UNDO_STACK = 30;

export function notifyDataMutated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('obscura:data-mutated'));
  }
}

interface UndoState {
  past: UndoableCommand[];
  future: UndoableCommand[];
  busy: boolean;
  push: (cmd: Omit<UndoableCommand, 'id'>) => void;
  undo: () => Promise<string | null>;
  redo: () => Promise<string | null>;
  clear: () => void;
}

export const useUndoStore = create<UndoState>((set, get) => ({
  past: [],
  future: [],
  busy: false,

  push: (cmd) => {
    const entry: UndoableCommand = {
      ...cmd,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    };
    set((state) => ({
      past: [...state.past.slice(-(MAX_UNDO_STACK - 1)), entry],
      future: [],
    }));
  },

  undo: async () => {
    const { past, busy } = get();
    if (busy || past.length === 0) return null;
    const command = past[past.length - 1]!;
    set({ busy: true });
    try {
      await command.undo();
      set((state) => ({
        past: state.past.slice(0, -1),
        future: [command, ...state.future].slice(0, MAX_UNDO_STACK),
        busy: false,
      }));
      notifyDataMutated();
      return command.label;
    } catch (error) {
      set({ busy: false });
      throw error;
    }
  },

  redo: async () => {
    const { future, busy } = get();
    if (busy || future.length === 0) return null;
    const command = future[0]!;
    set({ busy: true });
    try {
      await command.redo();
      set((state) => ({
        past: [...state.past, command].slice(-MAX_UNDO_STACK),
        future: state.future.slice(1),
        busy: false,
      }));
      notifyDataMutated();
      return command.label;
    } catch (error) {
      set({ busy: false });
      throw error;
    }
  },

  clear: () => set({ past: [], future: [], busy: false }),
}));
