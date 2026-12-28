import { useState } from 'react';
import { formatCategoryLabel, type SupportingEvidenceRef } from '@obscura/shared';
import { Checkbox, Input } from '@obscura/ui';

/** Tick the evidence that backs a record. */
export function EvidencePicker({
  evidence,
  selected,
  onChange,
}: {
  evidence: SupportingEvidenceRef[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const [filter, setFilter] = useState('');
  if (evidence.length === 0) {
    return <p className="text-sm text-soft">This case has no evidence yet.</p>;
  }
  const q = filter.trim().toLowerCase();
  const shown = evidence.filter((ev) => !q || ev.title.toLowerCase().includes(q));
  return (
    <div className="rounded-md border border-edge">
      {evidence.length > 6 && (
        <Input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label="Find evidence"
          placeholder="Find evidence"
          className="rounded-b-none border-0 border-b border-line"
        />
      )}
      <div className="max-h-48 overflow-y-auto px-3 py-1.5">
        {shown.map((ev) => (
          <Checkbox
            key={ev.id}
            className="w-full py-1.5"
            checked={selected.includes(ev.id)}
            onChange={(on) =>
              onChange(on ? [...selected, ev.id] : selected.filter((id) => id !== ev.id))
            }
            label={
              <span>
                <span dir="auto">{ev.title}</span>
                <span className="ml-2 text-xs text-soft">
                  {formatCategoryLabel(ev.evidenceType)}
                </span>
              </span>
            }
          />
        ))}
        {shown.length === 0 && <p className="py-2 text-xs text-soft">No evidence fits.</p>}
      </div>
    </div>
  );
}
