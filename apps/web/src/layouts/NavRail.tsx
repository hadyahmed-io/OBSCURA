import { useMemo, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronsUpDown,
  CircleHelp,
  Clock,
  Diff,
  FileSearch,
  FileText,
  FolderOpen,
  Folders,
  History,
  House,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  Users,
  X,
} from 'lucide-react';
import type { InvestigationSummary } from '@obscura/shared';
import { cn, PopoverSurface } from '@obscura/ui';
import { ObscuraMark } from '../components/Brand.js';
import { plural } from '../lib/presenters.js';
import { useCaseStore } from '../stores/case-store.js';
import { useUiStore } from '../stores/ui-store.js';

type Icon = typeof House;

interface SectionLink {
  path: string;
  label: string;
  icon: Icon;
  count?: (c: InvestigationSummary) => number;
}

const CASE_SECTIONS: SectionLink[] = [
  { path: '/evidence', label: 'Evidence', icon: FileSearch, count: (c) => c.evidenceCount },
  { path: '/entities', label: 'People and things', icon: Users, count: (c) => c.entityCount },
  { path: '/graph', label: 'Connections', icon: Network },
  { path: '/timeline', label: 'Timeline', icon: Clock, count: (c) => c.eventCount },
  { path: '/analysis', label: 'Conflicts', icon: Diff, count: (c) => c.unresolvedInconsistencyCount },
  { path: '/hypotheses', label: 'Theories', icon: CircleHelp, count: (c) => c.hypothesisCount },
  { path: '/reports', label: 'Report', icon: FileText },
];

function RailLink({
  to,
  label,
  icon: Icon,
  count,
  collapsed,
  end,
}: {
  to: string;
  label: string;
  icon: Icon;
  count?: number;
  collapsed: boolean;
  end?: boolean;
}) {
  return (
    <li>
      <NavLink
        to={to}
        end={end}
        title={collapsed ? label : undefined}
        aria-label={collapsed ? label : undefined}
        className={({ isActive }) =>
          cn(
            'flex h-9 items-center gap-3 rounded-md text-xs transition-colors duration-150',
            collapsed ? 'justify-center' : 'px-3',
            isActive
              ? 'bg-ink font-semibold text-ground'
              : 'text-soft hover:bg-raised hover:text-ink',
          )
        }
      >
        <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {count !== undefined && count > 0 && (
              <span className="text-2xs tabular-nums">{count}</span>
            )}
          </>
        )}
      </NavLink>
    </li>
  );
}

function CasePicker({
  current,
  collapsed,
  onPick,
}: {
  current: InvestigationSummary | null;
  collapsed: boolean;
  onPick: (id: string) => void;
}) {
  const navigate = useNavigate();
  const { cases, status, error, refresh } = useCaseStore();
  const setCreateOpen = useUiStore((s) => s.setCreateInvestigationOpen);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');

  const listed = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return cases.filter(
      (c) =>
        (c.status !== 'archived' || c.id === current?.id) &&
        (!q || c.title.toLowerCase().includes(q)),
    );
  }, [cases, current?.id, filter]);

  const close = () => {
    setOpen(false);
    setFilter('');
  };
  const entry =
    'flex min-h-10 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-accent-wash';

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={current ? `Current case: ${current.title}. Change case` : 'Choose a case'}
        title={collapsed ? (current?.title ?? 'Choose a case') : undefined}
        className={cn(
          'flex w-full items-center gap-2.5 rounded-md border border-edge text-left transition-colors hover:bg-raised',
          collapsed ? 'h-10 justify-center' : 'px-3 py-2',
        )}
      >
        {collapsed ? (
          <FolderOpen aria-hidden="true" className="h-4 w-4" />
        ) : (
          <>
            <span dir="auto" className="line-clamp-2 min-w-0 flex-1 text-xs font-semibold">
              {current?.title ?? (status === 'ready' ? 'Choose a case' : 'Loading cases')}
            </span>
            <ChevronsUpDown aria-hidden="true" className="h-4 w-4 shrink-0 text-faint" />
          </>
        )}
      </button>

      <PopoverSurface
        open={open}
        anchorEl={buttonRef.current}
        onClose={close}
        align="left"
        widthClass="w-80 max-w-[calc(100vw-1.25rem)]"
        minWidth={320}
        role="dialog"
        ariaLabel="Change case"
      >
        {cases.length > 6 && (
          <input
            type="text"
            dir="auto"
            autoFocus
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Find a case"
            aria-label="Find a case"
            className="mb-1 h-9 w-full rounded-md border border-edge bg-ground px-2.5 text-xs"
          />
        )}
        <div className="max-h-72 overflow-y-auto">
          {listed.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-current={c.id === current?.id}
              onClick={() => {
                close();
                onPick(c.id);
              }}
              className={cn(entry, c.id === current?.id && 'bg-accent-wash')}
            >
              <span className="min-w-0 flex-1">
                <span dir="auto" className="block truncate font-semibold">
                  {c.title}
                </span>
                <span className="block text-2xs text-soft">
                  {c.isDemo ? 'Example, ' : ''}
                  {plural(c.evidenceCount, 'item')} of evidence
                  {c.unresolvedInconsistencyCount > 0 &&
                    `, ${plural(c.unresolvedInconsistencyCount, 'open conflict')}`}
                </span>
              </span>
            </button>
          ))}
          {listed.length === 0 && (
            <div className="px-2.5 py-3 text-xs text-soft">
              {status === 'error' ? (
                <>
                  {error}{' '}
                  <button
                    type="button"
                    onClick={() => void refresh()}
                    className="font-semibold text-accent underline"
                  >
                    Try again
                  </button>
                </>
              ) : filter.trim() ? (
                `No case is called “${filter.trim()}”.`
              ) : (
                'There are no open cases yet.'
              )}
            </div>
          )}
        </div>
        <div className="mt-1 border-t border-line pt-1">
          <button
            type="button"
            className={entry}
            onClick={() => {
              close();
              setCreateOpen(true);
            }}
          >
            <Plus aria-hidden="true" className="h-4 w-4 text-accent" />
            New case
          </button>
          <button
            type="button"
            className={entry}
            onClick={() => {
              close();
              navigate('/investigations');
            }}
          >
            <Folders aria-hidden="true" className="h-4 w-4 text-accent" />
            All cases
          </button>
        </div>
      </PopoverSurface>
    </>
  );
}

export function NavRail({
  current,
  collapsed,
  onToggle,
  onClose,
}: {
  current: InvestigationSummary | null;
  collapsed: boolean;
  onToggle?: () => void;
  onClose?: () => void;
}) {
  const navigate = useNavigate();
  const location = useLocation();

  const openCase = (id: string) => {
    const section = CASE_SECTIONS.find((s) => s.path === location.pathname);
    navigate(section ? `${section.path}?investigationId=${id}` : `/investigations/${id}`);
  };
  const iconButton =
    'flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-soft transition-colors hover:bg-raised hover:text-ink';

  return (
    <div className="print-blue flex h-full flex-col bg-ground text-ink">
      <div
        className={cn(
          'flex shrink-0 items-center gap-2 px-3 py-3',
          collapsed ? 'flex-col' : 'justify-between',
        )}
      >
        <NavLink
          to="/"
          aria-label="Obscura, home"
          className="flex min-w-0 items-center gap-2.5 rounded-md px-1 py-1"
        >
          <ObscuraMark className="h-7 w-7" />
          {!collapsed && <span className="text-lg font-bold tracking-[-0.01em]">Obscura</span>}
        </NavLink>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close menu" className={iconButton}>
            <X className="h-4 w-4" />
          </button>
        )}
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            aria-label={collapsed ? 'Widen menu' : 'Narrow menu'}
            title={collapsed ? 'Widen menu' : 'Narrow menu'}
            className={iconButton}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-3">
        <ul className="space-y-0.5">
          <RailLink to="/" end label="Home" icon={House} collapsed={collapsed} />
          <RailLink to="/investigations" end label="Cases" icon={Folders} collapsed={collapsed} />
          <RailLink to="/search" label="Search" icon={Search} collapsed={collapsed} />
        </ul>

        <div className="mt-5 mb-2">
          <CasePicker current={current} collapsed={collapsed} onPick={openCase} />
        </div>
        <ul className="space-y-0.5">
          {current && (
            <RailLink
              to={`/investigations/${current.id}`}
              label="Overview and notes"
              icon={FolderOpen}
              collapsed={collapsed}
            />
          )}
          {CASE_SECTIONS.map((s) => (
            <RailLink
              key={s.path}
              to={current ? `${s.path}?investigationId=${current.id}` : s.path}
              label={s.label}
              icon={s.icon}
              count={current && s.count ? s.count(current) : undefined}
              collapsed={collapsed}
            />
          ))}
        </ul>

        <ul className="mt-auto space-y-0.5 pt-5">
          <RailLink to="/activity" label="Activity" icon={History} collapsed={collapsed} />
          <RailLink to="/settings" label="Settings" icon={Settings} collapsed={collapsed} />
        </ul>
      </nav>
    </div>
  );
}
