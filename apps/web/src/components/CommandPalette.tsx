import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CornerDownLeft, Folder, Plus, Search } from 'lucide-react';
import { cn } from '@obscura/ui';
import { plural } from '../lib/presenters.js';
import { useCaseStore } from '../stores/case-store.js';
import { useUiStore } from '../stores/ui-store.js';

interface Entry {
  id: string;
  label: string;
  hint?: string;
  icon: typeof Search;
  run: () => void;
}

const PAGES: Array<[label: string, path: string, inCase?: boolean]> = [
  ['Home', '/'],
  ['Cases', '/investigations'],
  ['Evidence', '/evidence', true],
  ['People and things', '/entities', true],
  ['Connections', '/graph', true],
  ['Timeline', '/timeline', true],
  ['Conflicts', '/analysis', true],
  ['Theories', '/hypotheses', true],
  ['Report', '/reports', true],
  ['Activity', '/activity'],
  ['Settings', '/settings'],
];

/** Ctrl+K: jump to a case or page, or search inside every case. */
export function CommandPalette() {
  const navigate = useNavigate();
  const open = useUiStore((s) => s.commandPaletteOpen);
  const setOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const setCreateOpen = useUiStore((s) => s.setCreateInvestigationOpen);
  const lastOpen = useUiStore((s) => s.activeInvestigationContext);
  const cases = useCaseStore((s) => s.cases);

  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(!open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [open]);

  const entries = useMemo<Entry[]>(() => {
    const go = (path: string) => () => {
      setOpen(false);
      navigate(path);
    };
    const text = query.trim();
    const q = text.toLowerCase();
    const found: Entry[] = [];
    if (text) {
      found.push({
        id: 'search',
        label: `Search every case for “${text}”`,
        icon: Search,
        run: go(`/search?q=${encodeURIComponent(text)}`),
      });
    }
    for (const c of cases) {
      if (q ? !c.title.toLowerCase().includes(q) : c.status === 'archived') continue;
      found.push({
        id: c.id,
        label: c.title,
        hint: `Case, ${plural(c.evidenceCount, 'item')} of evidence${c.status === 'archived' ? ', archived' : ''}`,
        icon: Folder,
        run: go(`/investigations/${c.id}`),
      });
    }
    for (const [label, path, inCase] of PAGES) {
      if (q && !label.toLowerCase().includes(q)) continue;
      found.push({
        id: path,
        label,
        icon: CornerDownLeft,
        run: go(inCase && lastOpen ? `${path}?investigationId=${lastOpen.id}` : path),
      });
    }
    if (!q || 'new case create'.includes(q)) {
      found.push({
        id: 'new',
        label: 'New case',
        icon: Plus,
        run: () => {
          setOpen(false);
          setCreateOpen(true);
        },
      });
    }
    return found;
  }, [cases, lastOpen, navigate, query, setCreateOpen, setOpen]);

  useEffect(() => setIndex(0), [query, open]);

  useEffect(() => {
    listRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [index]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[rgb(4_20_36/0.62)] px-3 pt-[10vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search or jump to"
        className="animate-dialog w-full max-w-xl overflow-hidden rounded-xl bg-surface shadow-pop"
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-accent" />
          <input
            type="text"
            dir="auto"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={entries[index] ? `palette-${index}` : undefined}
            aria-label="Type a case, a page or anything to search for"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setOpen(false);
              } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const delta = e.key === 'ArrowDown' ? 1 : -1;
                const count = Math.max(1, entries.length);
                setIndex((prev) => (prev + delta + count) % count);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                entries[index]?.run();
              } else if (e.key === 'Tab') {
                e.preventDefault();
              }
            }}
            placeholder="Type a case, a page or anything to search for"
            autoFocus
            className="h-13 w-full bg-transparent text-sm focus-visible:outline-none"
          />
        </div>
        <div ref={listRef} id="palette-list" role="listbox" className="max-h-[55vh] overflow-y-auto p-1.5">
          {entries.map((entry, i) => {
            const Icon = entry.icon;
            return (
              <button
                key={entry.id}
                id={`palette-${i}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={i === index}
                onMouseMove={() => setIndex(i)}
                onClick={entry.run}
                className={cn(
                  'flex min-h-10 w-full items-center gap-3 rounded-md px-3 py-1.5 text-left text-xs',
                  i === index && 'bg-accent-wash',
                )}
              >
                <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-accent" />
                <span dir="auto" className="min-w-0 flex-1 truncate font-medium">
                  {entry.label}
                </span>
                {entry.hint && <span className="shrink-0 text-2xs text-soft">{entry.hint}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
