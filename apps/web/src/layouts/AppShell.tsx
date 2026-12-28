import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { LogOut, Menu, Redo2, Search, Settings, Undo2 } from 'lucide-react';
import { Button, cn, Kbd, PopoverSurface } from '@obscura/ui';
import { api, ApiClientError } from '../api/client.js';
import { CommandPalette } from '../components/CommandPalette.js';
import { GuidedTourOverlay } from '../components/GuidedTourOverlay.js';
import { InvestigationFormModal } from '../components/InvestigationFormModal.js';
import { ToastViewport } from '../components/ToastViewport.js';
import { useAuthStore } from '../stores/auth-store.js';
import { useCaseStore } from '../stores/case-store.js';
import { useToastStore, useUiStore } from '../stores/ui-store.js';
import { useUndoStore } from '../stores/undo-store.js';
import { NavRail } from './NavRail.js';

const HEALTH_CHECK_MS = 30_000;

/** True while the server does not answer. Checked now and then, and when the window comes back. */
function useServerDown(): [boolean, () => void] {
  const [down, setDown] = useState(false);
  const check = useCallback(() => {
    api.health().then(
      () => setDown(false),
      () => setDown(true),
    );
  }, []);
  useEffect(() => {
    check();
    const timer = window.setInterval(check, HEALTH_CHECK_MS);
    window.addEventListener('focus', check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
    };
  }, [check]);
  return [down, check];
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const session = useAuthStore((s) => s.session);
  const logout = useAuthStore((s) => s.logout);
  const pushToast = useToastStore((s) => s.push);

  const { sidebarCollapsed, toggleSidebar, density, setCommandPaletteOpen } = useUiStore();
  const createOpen = useUiStore((s) => s.createInvestigationOpen);
  const setCreateOpen = useUiStore((s) => s.setCreateInvestigationOpen);
  const lastOpen = useUiStore((s) => s.activeInvestigationContext);

  const cases = useCaseStore((s) => s.cases);
  const refreshCases = useCaseStore((s) => s.refresh);
  const { past, future, busy: undoBusy, undo, redo } = useUndoStore();

  const [menuOpen, setMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef<HTMLButtonElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const [serverDown, checkServer] = useServerDown();

  const inPath = /^\/investigations\/([^/]+)/.exec(location.pathname)?.[1];
  const wantedId = inPath ?? params.get('investigationId') ?? lastOpen?.id;
  const current =
    cases.find((c) => c.id === wantedId) ?? cases.find((c) => c.status !== 'archived') ?? null;

  useEffect(() => {
    void refreshCases();
    let timer: number | undefined;
    const onSaved = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void refreshCases(), 300);
    };
    window.addEventListener('obscura:saved', onSaved);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('obscura:saved', onSaved);
    };
  }, [refreshCases]);

  useEffect(() => {
    setMenuOpen(false);
    setAccountOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    mainRef.current?.scrollTo?.({ top: 0 });
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const step = useCallback(
    async (direction: 'undo' | 'redo') => {
      try {
        const label = await (direction === 'undo' ? undo() : redo());
        if (label) {
          pushToast({
            tone: 'info',
            title: direction === 'undo' ? 'Undone' : 'Done again',
            description: label,
          });
        }
      } catch (err) {
        pushToast({
          tone: 'danger',
          title: direction === 'undo' ? 'That could not be undone' : 'That could not be redone',
          description: err instanceof ApiClientError ? err.message : 'Try again in a moment.',
        });
      }
    },
    [pushToast, redo, undo],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || isTyping(e.target)) return;
      const key = e.key.toLowerCase();
      const wantsRedo = key === 'y' || (key === 'z' && e.shiftKey);
      if (key !== 'z' && !wantsRedo) return;
      const stack = useUndoStore.getState();
      if ((wantsRedo ? stack.future : stack.past).length === 0) return;
      e.preventDefault();
      void step(wantsRedo ? 'redo' : 'undo');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [step]);

  const handleLogout = async () => {
    try {
      await logout();
      navigate('/auth');
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'You are still signed in',
        description: err instanceof ApiClientError ? err.message : 'Try again in a moment.',
      });
    }
  };

  const barButton =
    'flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-soft transition-colors hover:bg-raised hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent';

  return (
    <div data-density={density} className="print-flow flex h-dvh overflow-hidden bg-ground text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:rounded-md focus:bg-accent focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-on-accent"
      >
        Skip to content
      </a>

      <aside
        aria-label="Navigation"
        className={cn(
          'no-print hidden shrink-0 transition-[width] duration-200 lg:block',
          sidebarCollapsed ? 'w-16' : 'w-60',
        )}
      >
        <NavRail current={current} collapsed={sidebarCollapsed} onToggle={toggleSidebar} />
      </aside>

      {menuOpen && (
        <div
          className="fixed inset-0 z-50 bg-[rgb(4_20_36/0.62)] lg:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMenuOpen(false);
          }}
        >
          <div role="dialog" aria-modal="true" aria-label="Menu" className="h-full w-72 max-w-[85vw]">
            <NavRail current={current} collapsed={false} onClose={() => setMenuOpen(false)} />
          </div>
        </div>
      )}

      <div className="print-flow flex min-w-0 flex-1 flex-col">
        <header className="no-print flex h-14 shrink-0 items-center gap-2 border-b border-line px-3 sm:px-5">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open menu"
            className={cn(barButton, 'lg:hidden')}
          >
            <Menu className="h-5 w-5" />
          </button>
          {current && (
            <Link
              to={`/investigations/${current.id}`}
              dir="auto"
              className="min-w-0 flex-1 truncate py-2 text-xs font-semibold sm:max-w-56 lg:hidden"
            >
              {current.title}
            </Link>
          )}
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            aria-label="Search or jump to"
            className="ml-auto flex h-9 w-9 shrink-0 items-center justify-center gap-2.5 rounded-md text-xs text-soft transition-colors hover:text-ink sm:ml-0 sm:w-full sm:max-w-md sm:justify-start sm:border sm:border-edge sm:bg-surface sm:px-3"
          >
            <Search aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span className="hidden flex-1 truncate text-left sm:inline">Search or jump to</span>
            <span className="hidden md:inline">
              <Kbd>Ctrl K</Kbd>
            </span>
          </button>
          <div className="flex shrink-0 items-center sm:ml-auto">
            <button
              type="button"
              onClick={() => void step('undo')}
              disabled={undoBusy || past.length === 0}
              aria-label="Undo"
              title={past.length > 0 ? `Undo: ${past[past.length - 1]!.label}` : 'Nothing to undo'}
              className={barButton}
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void step('redo')}
              disabled={undoBusy || future.length === 0}
              aria-label="Redo"
              title={future.length > 0 ? `Redo: ${future[0]!.label}` : 'Nothing to redo'}
              className={barButton}
            >
              <Redo2 className="h-4 w-4" />
            </button>
            <button
              ref={accountRef}
              type="button"
              onClick={() => setAccountOpen((o) => !o)}
              aria-label="Your account"
              aria-expanded={accountOpen}
              aria-haspopup="menu"
              className="ml-1.5 flex h-9 w-9 items-center justify-center rounded-full bg-accent text-xs font-bold text-on-accent transition-colors hover:bg-accent-strong"
            >
              {(session?.user.displayName.trim()[0] ?? '?').toUpperCase()}
            </button>
            <PopoverSurface
              open={accountOpen}
              anchorEl={accountRef.current}
              onClose={() => setAccountOpen(false)}
              widthClass="w-64"
              minWidth={256}
              ariaLabel="Your account"
            >
              {session && (
                <div className="mb-1 border-b border-line px-2.5 py-2">
                  <p dir="auto" className="truncate text-xs font-semibold">
                    {session.user.displayName}
                  </p>
                  <p className="truncate text-2xs text-soft">{session.user.email}</p>
                </div>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => navigate('/settings')}
                className="flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-xs hover:bg-accent-wash"
              >
                <Settings className="h-4 w-4" />
                Settings
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => void handleLogout()}
                className="flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-xs hover:bg-accent-wash"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            </PopoverSurface>
          </div>
        </header>

        {serverDown && (
          <div
            role="alert"
            className="no-print flex shrink-0 flex-wrap items-center justify-between gap-3 bg-warn-wash px-5 py-2.5 text-xs text-warn"
          >
            <span className="font-semibold">
              The Obscura server is not answering. What you see may be out of date, and changes
              cannot be saved.
            </span>
            <Button size="xs" onClick={checkServer}>
              Check again
            </Button>
          </div>
        )}

        <main
          ref={mainRef}
          id="main-content"
          tabIndex={-1}
          className="print-flow flex-1 overflow-y-auto px-4 pt-6 pb-24 focus:outline-none sm:px-6 lg:px-8"
        >
          {children}
        </main>
      </div>

      <CommandPalette />
      <InvestigationFormModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSaved={(id) => navigate(`/investigations/${id}`)}
      />
      <GuidedTourOverlay />
      <ToastViewport />
    </div>
  );
}
