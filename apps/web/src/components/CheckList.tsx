import type { ReactNode } from 'react';
import { Checkbox } from '@obscura/ui';

/** A short scrolling list for choosing any number of records in a form. */
export function CheckList({
  items,
  selected,
  onChange,
  empty,
}: {
  items: ReadonlyArray<{ id: string; label: string; hint?: ReactNode }>;
  selected: readonly string[];
  onChange: (next: string[]) => void;
  empty: string;
}) {
  if (items.length === 0) return <p className="text-sm text-soft">{empty}</p>;
  return (
    <div className="max-h-48 overflow-y-auto rounded-md border border-edge px-3 py-1.5">
      {items.map((item) => (
        <Checkbox
          key={item.id}
          className="w-full py-1.5"
          checked={selected.includes(item.id)}
          onChange={(on) =>
            onChange(on ? [...selected, item.id] : selected.filter((id) => id !== item.id))
          }
          label={
            <span>
              <span dir="auto">{item.label}</span>
              {item.hint && <span className="ml-2 text-xs text-soft">{item.hint}</span>}
            </span>
          }
        />
      ))}
    </div>
  );
}
