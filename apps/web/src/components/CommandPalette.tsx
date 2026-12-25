import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  FileSearch,
  FolderKanban,
  GitFork,
  History,
  LayoutDashboard,
  Plus,
  Scale,
  Search,
  Settings,
  ShieldAlert,
  Clock,
  Users,
  FileText,
} from 'lucide-react';
import type { InvestigationSummary } from '@obscura/shared';
import { Badge, Kbd } from '@obscura/ui';
import { api } from '../api/client.js';
import { statusTone } from '../lib/presenters.js';
import { useUiStore } from '../stores/ui-store.js';

interface CommandAction {
  id: string;
  label: string;
  group: 'Actions' | 'Navigation' | 'Investigations';
  hint?: string;
  badge?: string;
  onSelect: () => void;
}

export function CommandPalette() {
  const navigate = useNavigate();
  const open = useUiStore((s) => s.commandPaletteOpen);
  const setOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const setCreateOpen = useUiStore((s) => s.setCreateInvestigationOpen);

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [investigations, setInvestigations] = useState<InvestigationSummary[]>([]);

  useEffect(() => {
    const onGlobalKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(!open);
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [open, setOpen]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setSelectedIndex(0);
      return;
    }
    let active = true;
    api.investigations
      .list({ status: 'all', pageSize: 15, search: query.trim() || undefined })
      .then((res) => {
        if (active) setInvestigations(res.items);
      })
      .catch(() => {
        if (active) setInvestigations([]);
      });
    return () => {
      active = false;
    };
  }, [open, query]);

  const actions = useMemo<CommandAction[]>(() => {
    const go = (path: string) => () => {
      setOpen(false);
      navigate(path);
    };

    const base: CommandAction[] = [
      {
        id: 'act-new-inv',
        label: 'Create New Investigation',
        group: 'Actions',
        hint: 'Initialize an isolated case workspace',
        onSelect: () => {
          setOpen(false);
          setCreateOpen(true);
        },
      },
      {
        id: 'act-search',
        label: query.trim() ? `Search all records for "${query.trim()}"` : 'Open Global Search',
        group: 'Actions',
        onSelect: go(query.trim() ? `/search?q=${encodeURIComponent(query.trim())}` : '/search'),
      },
      { id: 'nav-cc', label: 'Command Center', group: 'Navigation', onSelect: go('/') },
      { id: 'nav-inv', label: 'Investigations', group: 'Navigation', onSelect: go('/investigations') },
      { id: 'nav-ev', label: 'Evidence Repository', group: 'Navigation', onSelect: go('/evidence') },
      { id: 'nav-ent', label: 'Entity Explorer', group: 'Navigation', onSelect: go('/entities') },
      { id: 'nav-graph', label: 'Relationship Graph', group: 'Navigation', onSelect: go('/graph') },
      { id: 'nav-time', label: 'Timeline', group: 'Navigation', onSelect: go('/timeline') },
      { id: 'nav-analysis', label: 'Analysis & Contradictions', group: 'Navigation', onSelect: go('/analysis') },
      { id: 'nav-hyp', label: 'Hypotheses', group: 'Navigation', onSelect: go('/hypotheses') },
      { id: 'nav-rep', label: 'Reports', group: 'Navigation', onSelect: go('/reports') },
      { id: 'nav-log', label: 'Activity Log', group: 'Navigation', onSelect: go('/activity') },
      { id: 'nav-set', label: 'Settings', group: 'Navigation', onSelect: go('/settings') },
    ];

    const q = query.trim().toLowerCase();
    const filteredBase = q
      ? base.filter(
          (item) =>
            item.group === 'Actions' ||
            item.label.toLowerCase().includes(q) ||
            (item.hint?.toLowerCase().includes(q) ?? false),
        )
      : base;

    const invItems: CommandAction[] = investigations.map((inv) => ({
      id: `inv-${inv.id}`,
      label: inv.title,
      group: 'Investigations',
      hint: `${inv.noteCount} notes · ${inv.evidenceCount} evidence`,
      badge: inv.status,
      onSelect: go(`/investigations/${inv.id}`),
    }));

    return [...invItems, ...filteredBase];
  }, [investigations, navigate, query, setCreateOpen, setOpen]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, actions.length]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#030407]/72 pt-[12vh] px-4 backdrop-blur-[5px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="w-full max-w-xl overflow-hidden rounded-[10px] border border-[#2B3140] bg-[#10131B] shadow-[0_28px_72px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.05)]"
      >
        <div className="flex items-center gap-2.5 border-b border-[#1E2330] px-4 py-3.5">
          <Search className="h-4 w-4 text-[#C6283D] shrink-0" />
          <input
            type="text"
            dir="auto"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setOpen(false);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((prev) => (prev + 1) % Math.max(1, actions.length));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((prev) => (prev - 1 + actions.length) % Math.max(1, actions.length));
              } else if (e.key === 'Enter' && actions[selectedIndex]) {
                e.preventDefault();
                actions[selectedIndex].onSelect();
              }
            }}
            placeholder="Jump to a case, switch workspace view, or search records…"
            autoFocus
            className="w-full bg-transparent text-sm text-[#F1F3F6] placeholder:text-[#6E7C92] focus:outline-none"
          />
          <Kbd>ESC</Kbd>
        </div>

        <div className="max-h-80 overflow-y-auto py-2 px-1.5">
          {actions.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-[#8391A7]">No matching commands.</p>
          ) : (
            actions.map((item, idx) => {
              const selected = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={item.onSelect}
                  className={`w-full flex items-center justify-between gap-3 rounded-[6px] px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                    selected ? 'bg-[#221319] text-[#E8EAF0]' : 'text-[#A8B0BF] hover:bg-[#161B26]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-[#6F7C91] shrink-0">
                      {item.id === 'act-new-inv' ? (
                        <Plus className="h-3.5 w-3.5" />
                      ) : item.group === 'Investigations' ? (
                        <FolderKanban className="h-3.5 w-3.5 text-[#5B8DEF]" />
                      ) : item.id === 'nav-cc' ? (
                        <LayoutDashboard className="h-3.5 w-3.5" />
                      ) : item.id === 'nav-ev' ? (
                        <FileSearch className="h-3.5 w-3.5" />
                      ) : item.id === 'nav-ent' ? (
                        <Users className="h-3.5 w-3.5" />
                      ) : item.id === 'nav-graph' ? (
                        <GitFork className="h-3.5 w-3.5" />
                      ) : item.id === 'nav-time' ? (
                        <Clock className="h-3.5 w-3.5" />
                      ) : item.id === 'nav-analysis' ? (
                        <ShieldAlert className="h-3.5 w-3.5" />
                      ) : item.id === 'nav-hyp' ? (
                        <Scale className="h-3.5 w-3.5" />
                      ) : item.id === 'nav-rep' ? (
                        <FileText className="h-3.5 w-3.5" />
                      ) : item.id === 'nav-log' ? (
                        <History className="h-3.5 w-3.5" />
                      ) : item.id === 'nav-set' ? (
                        <Settings className="h-3.5 w-3.5" />
                      ) : (
                        <Activity className="h-3.5 w-3.5" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-medium">{item.label}</p>
                      {item.hint && <p className="truncate text-[11px] text-[#6B788D]">{item.hint}</p>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.badge && (
                      <Badge tone={statusTone(item.badge as any)} mono>
                        {item.badge}
                      </Badge>
                    )}
                    <span className="font-mono text-[10px] uppercase text-[#5C687C]">{item.group}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#1E2330] bg-[#090B10] px-4 py-2 text-[11px] text-[#7D8596]">
          <span>Use ↑ ↓ to navigate · Enter to open</span>
          <span>OBSCURA Archive Command</span>
        </div>
      </div>
    </div>
  );
}
