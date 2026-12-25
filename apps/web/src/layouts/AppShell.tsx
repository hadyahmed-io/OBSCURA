import {
  Bell,
  Check,
  ChevronDown,
  Clock,
  FileSearch,
  FileText,
  FolderKanban,
  GitFork,
  Globe,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Redo2,
  Scale,
  Search,
  Settings,
  ShieldAlert,
  Undo2,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import type { InvestigationSummary } from '@obscura/shared';
import { Badge, Button, cn, Kbd, PopoverSurface } from '@obscura/ui';
import { api, ApiClientError, type HealthResponse } from '../api/client.js';
import { useAuthStore } from '../stores/auth-store.js';
import { useToastStore, useUiStore } from '../stores/ui-store.js';
import { useUndoStore } from '../stores/undo-store.js';
import { CommandPalette } from '../components/CommandPalette.js';
import { GuidedTourOverlay } from '../components/GuidedTourOverlay.js';
import { InvestigationFormModal } from '../components/InvestigationFormModal.js';
import { NoirSidebarHorizon, ObscuraReticleLogo } from '../components/NoirBrandMarks.js';
import { ToastViewport } from '../components/ToastViewport.js';

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
  preservesCase?: boolean;
}

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'WORKSPACE',
    items: [
      { to: '/', label: 'Command Center', icon: LayoutDashboard, end: true },
      { to: '/investigations', label: 'Investigations', icon: FolderKanban },
      { to: '/evidence', label: 'Evidence Repository', icon: FileSearch, preservesCase: true },
    ],
  },
  {
    title: 'INTELLIGENCE',
    items: [
      { to: '/entities', label: 'Entity Explorer', icon: Users, preservesCase: true },
      { to: '/graph', label: 'Relationship Graph', icon: GitFork, preservesCase: true },
    ],
  },
  {
    title: 'ANALYSIS',
    items: [
      { to: '/timeline', label: 'Timeline', icon: Clock, preservesCase: true },
      { to: '/analysis', label: 'Analysis', icon: ShieldAlert, preservesCase: true },
      { to: '/hypotheses', label: 'Hypotheses', icon: Scale, preservesCase: true },
      { to: '/search', label: 'Global Search', icon: Search },
      { to: '/reports', label: 'Reports', icon: FileText, preservesCase: true },
    ],
  },
  {
    title: 'SYSTEM',
    items: [
      { to: '/activity', label: 'Activity Log', icon: History },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

const CASE_SCOPED_PREFIXES = [
  '/investigations/',
  '/graph',
  '/timeline',
  '/analysis',
  '/hypotheses',
  '/reports',
  '/evidence',
  '/entities',
];

export function AppShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const session = useAuthStore((s) => s.session);
  const logout = useAuthStore((s) => s.logout);
  const pushToast = useToastStore((s) => s.push);

  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const density = useUiStore((s) => s.density);
  const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const createOpen = useUiStore((s) => s.createInvestigationOpen);
  const setCreateOpen = useUiStore((s) => s.setCreateInvestigationOpen);
  const activeContext = useUiStore((s) => s.activeInvestigationContext);

  const pastCommands = useUndoStore((s) => s.past);
  const futureCommands = useUndoStore((s) => s.future);
  const undoBusy = useUndoStore((s) => s.busy);
  const runUndo = useUndoStore((s) => s.undo);
  const runRedo = useUndoStore((s) => s.redo);

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switcherFilter, setSwitcherFilter] = useState('');
  const [profileOpen, setProfileOpen] = useState(false);
  const [switcherCases, setSwitcherCases] = useState<InvestigationSummary[]>([]);
  const [loadingSwitcher, setLoadingSwitcher] = useState(false);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [openSignalCount, setOpenSignalCount] = useState<number>(0);

  const switcherBtnRef = useRef<HTMLButtonElement | null>(null);
  const profileBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setMobileNavOpen(false);
    setSwitcherOpen(false);
    setProfileOpen(false);
  }, [location.pathname, location.search]);

  // Verified live system status & real open discrepancy count (no fabricated status)
  useEffect(() => {
    let mounted = true;
    const refreshStatus = () => {
      api
        .health()
        .then((res) => {
          if (mounted) setHealth(res);
        })
        .catch(() => {
          if (mounted) setHealth(null);
        });
      api.dashboard
        .get()
        .then((res) => {
          if (mounted) setOpenSignalCount(res.metrics.unresolvedInconsistencies);
        })
        .catch(() => {});
    };
    refreshStatus();
    window.addEventListener('obscura:data-mutated', refreshStatus);
    return () => {
      mounted = false;
      window.removeEventListener('obscura:data-mutated', refreshStatus);
    };
  }, []);

  useEffect(() => {
    if (!switcherOpen) {
      setSwitcherFilter('');
      return;
    }
    setLoadingSwitcher(true);
    api.investigations
      .list({ status: 'non_archived', pageSize: 50 })
      .then((res) => setSwitcherCases(res.items))
      .catch(() => setSwitcherCases([]))
      .finally(() => setLoadingSwitcher(false));
  }, [switcherOpen]);

  const handleSwitchCase = (inv: InvestigationSummary) => {
    setSwitcherOpen(false);
    const path = location.pathname;
    if (path.startsWith('/investigations/')) {
      navigate(`/investigations/${inv.id}`);
    } else if (
      path === '/graph' ||
      path === '/timeline' ||
      path === '/analysis' ||
      path === '/hypotheses' ||
      path === '/reports' ||
      path === '/evidence' ||
      path === '/entities'
    ) {
      navigate(`${path}?investigationId=${inv.id}`);
    } else {
      navigate(`/investigations/${inv.id}`);
    }
  };

  const handleUndo = async () => {
    try {
      const label = await runUndo();
      if (label) pushToast({ tone: 'info', title: 'Undid edit', description: label });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Undo failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to revert change.',
      });
    }
  };

  const handleRedo = async () => {
    try {
      const label = await runRedo();
      if (label) pushToast({ tone: 'info', title: 'Redid edit', description: label });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Redo failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to reapply change.',
      });
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (useUndoStore.getState().past.length > 0) {
          e.preventDefault();
          void handleUndo();
        }
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        if (useUndoStore.getState().future.length > 0) {
          e.preventDefault();
          void handleRedo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleLogout = async () => {
    await logout();
    pushToast({ tone: 'info', title: 'Signed out', description: 'Session revoked cleanly.' });
    navigate('/auth');
  };

  const isCaseRoute = CASE_SCOPED_PREFIXES.some((p) => location.pathname.startsWith(p));

  const resolveNavTarget = (item: NavItem) => {
    if (item.preservesCase && activeContext?.id) {
      return `${item.to}?investigationId=${activeContext.id}`;
    }
    return item.to;
  };

  const renderSidebarContent = (collapsed: boolean, isMobileDrawer = false) => (
    <>
      {/* Brand Lockup matching Black Archive Reticle */}
      <div className="flex h-14 items-center justify-between border-b border-[#1A1E28] px-3.5 shrink-0">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="flex items-center gap-2.5 min-w-0 cursor-pointer group"
        >
          <ObscuraReticleLogo className="h-8 w-8 transition-transform duration-200 group-hover:scale-105" />
          {!collapsed && (
            <div className="min-w-0 text-left">
              <span className="block text-[14px] font-semibold tracking-[0.24em] text-[#E8EAF0] leading-tight">
                OBSCURA
              </span>
              <span className="block font-mono text-[8.5px] uppercase tracking-[0.13em] text-[#7D8596] leading-tight mt-0.5">
                Digital Investigation Platform
              </span>
            </div>
          )}
        </button>

        {isMobileDrawer ? (
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="rounded-[5px] p-1.5 text-[#9299A8] hover:bg-[#171B26] hover:text-[#E8EAF0] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="rounded-[5px] p-1.5 text-[#757E90] hover:bg-[#151923] hover:text-[#E8EAF0] transition-colors cursor-pointer"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      {/* Grouped Vertical Navigation */}
      <nav aria-label="Workspace sections" className="flex-1 overflow-y-auto py-2.5 px-2.5 space-y-3">
        {NAV_GROUPS.map((group) => (
          <div key={group.title}>
            {!collapsed ? (
              <p className="px-2.5 mb-1 font-mono text-[9.5px] font-medium uppercase tracking-[0.14em] text-[#666E80]">
                {group.title}
              </p>
            ) : (
              <div className="mx-2 mb-1.5 border-t border-[#1C202B] first:hidden" aria-hidden="true" />
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <NavLink
                      to={resolveNavTarget(item)}
                      end={item.end}
                      title={collapsed ? item.label : undefined}
                      className={({ isActive }) =>
                        cn(
                          'relative group flex items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-[12.5px] transition-colors',
                          collapsed && 'justify-center px-0',
                          isActive
                            ? 'bg-[linear-gradient(90deg,rgba(198,40,61,0.22)_0%,rgba(198,40,61,0.04)_85%,transparent_100%)] text-[#E8EAF0] font-medium'
                            : 'text-[#9299A8] hover:bg-[#131722] hover:text-[#E8EAF0]',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive && (
                            <span
                              aria-hidden="true"
                              className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r-full bg-[#C6283D] shadow-[0_0_8px_rgba(198,40,61,0.6)]"
                            />
                          )}
                          <Icon
                            className={cn(
                              'h-4 w-4 shrink-0 transition-colors',
                              isActive
                                ? 'text-[#E3465B]'
                                : 'text-[#737C8E] group-hover:text-[#C5CBD7]',
                            )}
                          />
                          {!collapsed && <span className="truncate">{item.label}</span>}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Atmospheric Crimson Horizon Signature Footer */}
      {!collapsed ? (
        <div className="relative overflow-hidden border-t border-[#1A1E28] bg-[#07090D] px-4 py-3 shrink-0">
          <div className="absolute inset-0 opacity-90 pointer-events-none">
            <NoirSidebarHorizon />
          </div>
          <div className="relative text-center space-y-0.5">
            <p className="font-mono text-[10.5px] font-semibold tracking-[0.22em] text-[#E8EAF0]">
              OBSCURA
            </p>
            <p className="text-[10px] text-[#9299A8]">Investigate. Verify. Understand.</p>
          </div>
        </div>
      ) : (
        <div className="border-t border-[#1A1E28] p-2.5 shrink-0 bg-[#07090D] flex justify-center">
          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            aria-label="Sign out"
            className="rounded-[5px] p-1.5 text-[#7E8799] hover:bg-[#181C27] hover:text-[#F2939F] transition-colors cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      )}
    </>
  );

  const initials = session?.user.displayName
    ? session.user.displayName.trim().slice(0, 1).toUpperCase()
    : 'I';

  return (
    <div
      data-density={density}
      className="flex h-screen flex-col overflow-hidden bg-[#050609] text-[#E8EAF0]"
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:rounded-[6px] focus:border focus:border-[#C6283D] focus:bg-[#151923] focus:px-3 py-1.5 focus:text-xs focus:font-medium focus:text-[#E8EAF0] focus:outline-none"
      >
        Skip to main content
      </a>

      {/* Upper Application Area (Sidebar + Main Column) */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Desktop Persistent Navigation Rail */}
        <aside
          aria-label="Primary navigation"
          className={cn(
            'hidden lg:flex flex-col border-r border-[#1A1E28] bg-[#090B10] transition-all duration-150 shrink-0',
            sidebarCollapsed ? 'w-16' : 'w-60',
          )}
        >
          {renderSidebarContent(sidebarCollapsed, false)}
        </aside>

        {/* Mobile / Tablet Slide-Over Navigation Drawer */}
        {mobileNavOpen && (
          <div
            className="fixed inset-0 z-50 lg:hidden flex bg-[#030407]/75 backdrop-blur-[4px]"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setMobileNavOpen(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Mobile navigation"
              className="flex w-64 max-w-[82vw] flex-col border-r border-[#252A36] bg-[#090B10] shadow-2xl"
            >
              {renderSidebarContent(false, true)}
            </div>
          </div>
        )}

        {/* Main Content Column */}
        <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
          {/* Minimal Obsidian Top Bar (z-30 ensures dropdowns always float above main canvas) */}
          <header className="relative z-30 flex h-14 shrink-0 items-center justify-between gap-2 sm:gap-3 border-b border-[#1A1E28] bg-[#07090E]/95 px-3 sm:px-5 backdrop-blur-sm">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden flex h-8 w-8 items-center justify-center rounded-[6px] border border-[#252A36] bg-[#10131B] text-[#9299A8] hover:text-[#E8EAF0] cursor-pointer shrink-0"
              >
                <Menu className="h-4 w-4" />
              </button>

              {/* Wide Sleek Command / Global Search Bar */}
              <button
                type="button"
                onClick={() => setCommandPaletteOpen(true)}
                aria-label="Search across investigations, evidence, and entities"
                className="flex items-center justify-between gap-2 h-8 sm:h-9 w-8 sm:w-full max-w-[440px] justify-center sm:justify-between rounded-[7px] border border-[#232834] bg-[#0E1118] px-0 sm:px-3 text-xs text-[#878F9E] hover:border-[#363E4F] hover:text-[#D5DAE5] transition-colors cursor-pointer shrink-0 sm:shrink"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Search className="h-3.5 w-3.5 shrink-0 text-[#7A8294]" />
                  <span className="hidden sm:inline truncate">
                    Search across investigations, evidence, and entities…
                  </span>
                </span>
                <span className="hidden md:inline-flex shrink-0">
                  <Kbd>Ctrl + K</Kbd>
                </span>
              </button>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {/* Live Case Context Selector (Portal-rendered PopoverSurface) */}
              <div className="relative hidden md:block">
                <button
                  ref={switcherBtnRef}
                  type="button"
                  onClick={() => setSwitcherOpen((prev) => !prev)}
                  aria-expanded={switcherOpen}
                  aria-haspopup="menu"
                  className={cn(
                    'flex items-center gap-2 h-8 rounded-[7px] border px-2.5 text-xs transition-all duration-150 cursor-pointer max-w-[260px]',
                    switcherOpen
                      ? 'border-[#658DDB] bg-[#121826] text-[#E8EAF0] ring-2 ring-[#658DDB]/25'
                      : activeContext
                        ? 'border-[#3B2129] bg-[#161117] text-[#E8EAF0] hover:border-[#632937]'
                        : 'border-[#252A36] bg-[#10131B] text-[#B4BBC9] hover:border-[#373E4F] hover:text-[#E8EAF0]',
                  )}
                >
                  {activeContext ? (
                    <>
                      <FolderKanban className="h-3.5 w-3.5 text-[#C6283D] shrink-0" />
                      <span dir="auto" className="truncate font-medium">
                        {activeContext.title}
                      </span>
                    </>
                  ) : (
                    <>
                      <Globe className="h-3.5 w-3.5 text-[#7D8596] shrink-0" />
                      <span className="truncate">
                        {isCaseRoute ? 'Select Investigation' : 'Global Workspace'}
                      </span>
                    </>
                  )}
                  <ChevronDown
                    className={cn(
                      'h-3.5 w-3.5 shrink-0 text-[#7D8596] transition-transform duration-150',
                      switcherOpen && 'rotate-180 text-[#7BA2EC]',
                    )}
                  />
                </button>

                <PopoverSurface
                  open={switcherOpen}
                  anchorEl={switcherBtnRef.current}
                  onClose={() => setSwitcherOpen(false)}
                  align="right"
                  widthClass="w-80"
                  minWidth={320}
                  ariaLabel="Switch active investigation"
                >
                  <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-[#222938] mb-1">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-[#848C9C]">
                      Switch Case Dossier
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSwitcherOpen(false);
                        navigate('/investigations');
                      }}
                      className="text-[11px] text-[#7FA5EC] hover:underline cursor-pointer"
                    >
                      All Cases
                    </button>
                  </div>

                  {switcherCases.length > 5 && (
                    <div className="px-1 pb-1.5">
                      <input
                        type="text"
                        dir="auto"
                        value={switcherFilter}
                        onChange={(e) => setSwitcherFilter(e.target.value)}
                        placeholder="Filter investigations…"
                        aria-label="Filter investigations"
                        className="h-7 w-full rounded-[5px] border border-[#262E3F] bg-[#0B0E15] px-2.5 text-xs text-[#E8EAF0] placeholder:text-[#6B7486] focus:border-[#658DDB] focus:outline-none focus:ring-1 focus:ring-[#658DDB]/30"
                      />
                    </div>
                  )}

                  {loadingSwitcher ? (
                    <p className="px-2.5 py-3 text-xs text-[#848C9C]">Loading cases…</p>
                  ) : switcherCases.length === 0 ? (
                    <p className="px-2.5 py-3 text-xs text-[#848C9C]">
                      No active investigations yet.
                    </p>
                  ) : (
                    <div className="obscura-menu-scroll max-h-64 overflow-y-auto space-y-0.5">
                      {switcherCases
                        .filter((inv) =>
                          switcherFilter.trim()
                            ? inv.title.toLowerCase().includes(switcherFilter.trim().toLowerCase())
                            : true,
                        )
                        .map((inv) => {
                          const isCurrent = activeContext?.id === inv.id;
                          return (
                            <button
                              key={inv.id}
                              type="button"
                              role="menuitem"
                              onClick={() => handleSwitchCase(inv)}
                              className={cn(
                                'w-full flex items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-left text-xs transition-colors cursor-pointer',
                                isCurrent
                                  ? 'bg-[#1F2C43] text-[#F1F4FA] font-medium'
                                  : 'text-[#B4BBC9] hover:bg-[#1B2231] hover:text-[#E8EAF0]',
                              )}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span dir="auto" className="truncate font-medium">
                                    {inv.title}
                                  </span>
                                  {inv.isDemo && (
                                    <Badge tone="violet" mono>
                                      DEMO
                                    </Badge>
                                  )}
                                </div>
                                <p className="mt-0.5 font-mono text-[10.5px] text-[#7D8596]">
                                  {inv.evidenceCount} evidence · {inv.entityCount} entities ·{' '}
                                  {inv.unresolvedInconsistencyCount} signals
                                </p>
                              </div>
                              {isCurrent && (
                                <Check className="h-3.5 w-3.5 text-[#6C96E8] shrink-0" />
                              )}
                            </button>
                          );
                        })}
                    </div>
                  )}
                </PopoverSurface>
              </div>

              {/* Undo / Redo */}
              <div className="hidden sm:flex items-center rounded-[6px] border border-[#222733] bg-[#0F1219] p-0.5">
                <button
                  type="button"
                  onClick={() => void handleUndo()}
                  disabled={undoBusy || pastCommands.length === 0}
                  aria-label="Undo last edit"
                  title={
                    pastCommands.length > 0
                      ? `Undo: ${pastCommands[pastCommands.length - 1]!.label} (Ctrl+Z)`
                      : 'Nothing to undo (Ctrl+Z)'
                  }
                  className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] text-[#9299A8] hover:bg-[#1A1F2C] hover:text-[#E8EAF0] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
                <span aria-hidden="true" className="h-4 w-px bg-[#222733]" />
                <button
                  type="button"
                  onClick={() => void handleRedo()}
                  disabled={undoBusy || futureCommands.length === 0}
                  aria-label="Redo edit"
                  title={
                    futureCommands.length > 0
                      ? `Redo: ${futureCommands[0]!.label} (Ctrl+Shift+Z)`
                      : 'Nothing to redo (Ctrl+Shift+Z)'
                  }
                  className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] text-[#9299A8] hover:bg-[#1A1F2C] hover:text-[#E8EAF0] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <span aria-hidden="true" className="hidden sm:inline-block h-5 w-px bg-[#202532]" />

              {/* Real Unresolved Discrepancy Notification Bell */}
              <button
                type="button"
                onClick={() =>
                  navigate(
                    activeContext?.id
                      ? `/analysis?investigationId=${activeContext.id}`
                      : '/analysis',
                  )
                }
                aria-label={
                  openSignalCount > 0
                    ? `${openSignalCount} unresolved discrepancy signals awaiting review`
                    : 'No unresolved discrepancy alerts'
                }
                title={
                  openSignalCount > 0
                    ? `${openSignalCount} unresolved discrepancy signal${openSignalCount === 1 ? '' : 's'} awaiting review`
                    : 'Analysis & discrepancy queue'
                }
                className="relative inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[#222733] bg-[#0F1219] text-[#9299A8] hover:border-[#353C4D] hover:text-[#E8EAF0] transition-colors cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {openSignalCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#C6283D] px-1 font-mono text-[9.5px] font-semibold text-white shadow-[0_0_8px_rgba(198,40,61,0.7)]">
                    {openSignalCount > 99 ? '99+' : openSignalCount}
                  </span>
                )}
              </button>

              {/* Contextual Primary Action */}
              <Button
                variant="crimson"
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => setCreateOpen(true)}
                className="whitespace-nowrap"
              >
                New Investigation
              </Button>

              {/* Investigator Avatar Menu (Portal-rendered PopoverSurface) */}
              <div className="relative">
                <button
                  ref={profileBtnRef}
                  type="button"
                  onClick={() => setProfileOpen((p) => !p)}
                  aria-label="Investigator account menu"
                  aria-expanded={profileOpen}
                  aria-haspopup="menu"
                  title={session ? `${session.user.displayName} (${session.user.email})` : 'Account'}
                  className={cn(
                    'flex h-8 w-8 items-center justify-center rounded-full border text-xs font-semibold text-[#E8EAF0] transition-all duration-150 cursor-pointer',
                    profileOpen
                      ? 'border-[#658DDB] bg-[#182235] ring-2 ring-[#658DDB]/25'
                      : 'border-[#2B3140] bg-[#151923] hover:border-[#C6283D]/70',
                  )}
                >
                  {initials}
                </button>

                <PopoverSurface
                  open={profileOpen}
                  anchorEl={profileBtnRef.current}
                  onClose={() => setProfileOpen(false)}
                  align="right"
                  widthClass="w-60"
                  minWidth={240}
                  ariaLabel="Investigator account"
                >
                  {session && (
                    <div className="px-2.5 py-2 border-b border-[#222938] mb-1">
                      <p dir="auto" className="text-xs font-semibold text-[#E8EAF0] truncate">
                        {session.user.displayName}
                      </p>
                      <p className="font-mono text-[10.5px] text-[#7D8596] truncate">
                        {session.user.email}
                      </p>
                    </div>
                  )}
                  <div className="space-y-0.5">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(false);
                        navigate('/settings');
                      }}
                      className="w-full flex items-center gap-2 rounded-[6px] px-2.5 py-2 text-xs text-[#B4BBC9] hover:bg-[#1F2C43] hover:text-[#F1F4FA] transition-colors cursor-pointer"
                    >
                      <Settings className="h-3.5 w-3.5" />
                      <span>Settings &amp; Sessions</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleLogout()}
                      className="w-full flex items-center gap-2 rounded-[6px] px-2.5 py-2 text-xs text-[#F2939F] hover:bg-[#2A131A] transition-colors cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </PopoverSurface>
              </div>
            </div>
          </header>

          {/* Main Workspace Canvas */}
          <main
            id="main-content"
            tabIndex={-1}
            className="obscura-canvas flex-1 overflow-y-auto px-4 sm:px-5 lg:px-6 py-4 focus:outline-none"
          >
            {children}
          </main>
        </div>
      </div>

      {/* Black Archive Verified System Status Footer */}
      <footer className="flex h-8 shrink-0 items-center justify-between gap-4 border-t border-[#1A1E28] bg-[#06070B] px-4 text-[11px] text-[#7D8596]">
        <div className="flex items-center gap-3 min-w-0">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span
              aria-hidden="true"
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                health?.status === 'ok' ? 'bg-[#35B99A]' : 'bg-[#D9A34B]',
              )}
            />
            <span className={health?.status === 'ok' ? 'text-[#5ED4B7]' : 'text-[#D9A34B]'}>
              {health?.status === 'ok' ? 'System Online' : 'Connecting…'}
            </span>
          </span>
          <span aria-hidden="true" className="text-[#2B3140]">
            |
          </span>
          <span className="font-mono text-[10.5px] text-[#6E7687]">
            v1.0.0{health?.databaseDriver ? ` · ${health.databaseDriver}` : ''}
          </span>
        </div>

        <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-[#848C9C]">
          <span>Digital investigation. Built for truth.</span>
          <span aria-hidden="true" className="font-mono font-bold tracking-tighter text-[#C6283D]">
            //
          </span>
        </div>
      </footer>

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
