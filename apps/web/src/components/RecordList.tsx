import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, Search, X } from 'lucide-react';
import { Badge, Button, cn, Input, Select, type SelectOption } from '@obscura/ui';
import { Reveal } from './Reveal.js';

export function SearchBox({
  value,
  onChange,
  label,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  className?: string;
}) {
  return (
    <div className={cn('relative', className)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-faint"
      />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        placeholder={label}
        className="pl-9"
      />
    </div>
  );
}

export type SortOrder = 'asc' | 'desc';

export function SortControl({
  value,
  order,
  options,
  onChange,
  onOrder,
}: {
  value: string;
  order: SortOrder;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  onOrder: (order: SortOrder) => void;
}) {
  return (
    <div className="flex min-w-0 gap-1.5">
      <Select
        aria-label="Sort by"
        className="min-w-0 flex-1"
        value={value}
        options={options}
        onChange={onChange}
      />
      <Button
        className="w-10 shrink-0 px-0"
        onClick={() => onOrder(order === 'desc' ? 'asc' : 'desc')}
        aria-label={`Sort the other way (now ${order === 'desc' ? 'descending' : 'ascending'})`}
      >
        {order === 'desc' ? <ArrowDown className="h-4 w-4" /> : <ArrowUp className="h-4 w-4" />}
      </Button>
    </div>
  );
}

export function FilterSummary({
  text,
  tag,
  onClear,
}: {
  text: string;
  tag?: string;
  onClear: () => void;
}) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 text-xs text-soft">
      {text}
      {tag && <Badge tone="info">Tag: {tag}</Badge>}
      <Button size="xs" variant="ghost" leftIcon={<X className="h-3.5 w-3.5" />} onClick={onClear}>
        Clear filters
      </Button>
    </div>
  );
}

/** A list beside the open record. On narrow screens the open record takes the list's place. */
export function SplitView({
  list,
  detail,
  detailId,
}: {
  list: ReactNode;
  detail: ReactNode | null;
  detailId: string | null;
}) {
  if (!detail || !detailId) return <div>{list}</div>;
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="hidden xl:block">{list}</div>
      <Reveal id={detailId} className="min-w-0 scroll-mt-4">
        {detail}
      </Reveal>
    </div>
  );
}

export function RecordRow({
  icon,
  title,
  meta,
  badges,
  trailing,
  selected,
  onSelect,
}: {
  icon?: ReactNode;
  title: string;
  meta: ReactNode;
  badges?: ReactNode;
  trailing?: ReactNode;
  selected?: boolean;
  onSelect: () => void;
}) {
  return (
    <li className="border-t border-line first:border-t-0">
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected ? 'true' : undefined}
        className={cn(
          'row-pad flex w-full items-start gap-3 px-4 text-left transition-colors sm:px-5',
          selected ? 'bg-accent-wash' : 'hover:bg-ground',
        )}
      >
        {icon && <span className="mt-0.5 shrink-0 text-accent">{icon}</span>}
        <span className="min-w-0 flex-1">
          <span dir="auto" className="block text-sm font-medium break-words">
            {title}
          </span>
          <span className="mt-0.5 block text-xs break-words text-soft">{meta}</span>
          {badges && <span className="mt-1.5 flex flex-wrap gap-1.5">{badges}</span>}
        </span>
        {trailing && (
          <span className="shrink-0 pt-0.5 text-right text-xs tabular-nums text-soft">
            {trailing}
          </span>
        )}
      </button>
    </li>
  );
}

export function Facts({ rows }: { rows: Array<[label: string, value: ReactNode]> }) {
  const shown = rows.filter(([, value]) => value !== null && value !== undefined && value !== '');
  return (
    <dl className="grid grid-cols-[minmax(7rem,auto)_minmax(0,1fr)] gap-x-5 gap-y-1.5 text-sm">
      {shown.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-soft">{label}</dt>
          <dd dir="auto" className="break-words">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Tabs<T extends string>({
  label,
  value,
  tabs,
  onChange,
  panelId,
}: {
  label: string;
  value: T;
  tabs: ReadonlyArray<readonly [T, string]>;
  onChange: (value: T) => void;
  panelId: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="flex gap-6 overflow-x-auto border-b border-line"
    >
      {tabs.map(([key, text], i) => (
        <button
          key={key}
          id={`${panelId}-${key}`}
          type="button"
          role="tab"
          aria-selected={value === key}
          aria-controls={panelId}
          tabIndex={value === key ? 0 : -1}
          onClick={() => onChange(key)}
          onKeyDown={(e) => {
            const delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
            if (!delta) return;
            e.preventDefault();
            const next = tabs[(i + delta + tabs.length) % tabs.length]![0];
            onChange(next);
            document.getElementById(`${panelId}-${next}`)?.focus();
          }}
          className={cn(
            'h-10 shrink-0 border-b-2 text-sm whitespace-nowrap transition-colors focus-visible:-outline-offset-2',
            value === key
              ? 'border-accent font-semibold text-ink'
              : 'border-transparent text-soft hover:text-ink',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
