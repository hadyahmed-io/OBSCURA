import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { formatCategoryLabel, type AuditEventRecord } from '@obscura/shared';
import { ACTION_LABELS, formatLocalTimestamp, formatRelativeTime } from '../lib/presenters.js';

function readable(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'empty';
  if (Array.isArray(value)) return value.length === 0 ? 'none' : value.map(readable).join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** One line of history. Opening it shows each saved field, before and after. */
export function AuditEventRow({
  event,
  showCase = true,
}: {
  event: AuditEventRecord;
  showCase?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const before = event.beforeState ?? {};
  const after = event.afterState ?? {};
  const fields = Array.from(new Set([...Object.keys(before), ...Object.keys(after)]));
  const hasDetails = fields.length > 0;

  const line = (
    <>
      <span className="mt-0.5 h-4 w-4 shrink-0 text-faint">
        {hasDetails &&
          (expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="font-semibold text-ink">
          {ACTION_LABELS[event.actionType] ?? formatCategoryLabel(event.actionType)}
        </span>
        <span className="block truncate text-soft">
          {event.actorName ?? 'Obscura'}
          {showCase && event.investigationTitle && (
            <>
              {' in '}
              <bdi>{event.investigationTitle}</bdi>
            </>
          )}
        </span>
      </span>
      <time
        dateTime={event.createdAt}
        title={formatLocalTimestamp(event.createdAt)}
        className="shrink-0 tabular-nums text-soft"
      >
        {formatRelativeTime(event.createdAt)}
      </time>
    </>
  );
  const rowClass = 'row-pad flex w-full items-start gap-2.5 px-4 text-left text-xs sm:px-5';

  return (
    <div className="border-t border-line first:border-t-0">
      {hasDetails ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className={`${rowClass} transition-colors hover:bg-ground`}
        >
          {line}
        </button>
      ) : (
        <div className={rowClass}>{line}</div>
      )}

      {expanded && (
        <div className="overflow-x-auto bg-ground px-4 py-3 sm:pl-12">
          <p className="mb-2 text-2xs text-soft">{formatLocalTimestamp(event.createdAt)}</p>
          <table className="w-full min-w-96 text-left text-xs">
            <thead className="text-soft">
              <tr>
                <th className="w-1/4 py-1 pr-4 font-medium">Field</th>
                <th className="py-1 pr-4 font-medium">Before</th>
                <th className="py-1 font-medium">After</th>
              </tr>
            </thead>
            <tbody>
              {fields.map((field) => (
                <tr key={field} className="border-t border-line align-top">
                  <th className="py-1.5 pr-4 font-medium">
                    {formatCategoryLabel(field.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase())}
                  </th>
                  <td dir="auto" className="py-1.5 pr-4 break-words text-soft">
                    {field in before ? readable(before[field]) : ''}
                  </td>
                  <td dir="auto" className="py-1.5 break-words">
                    {field in after ? readable(after[field]) : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
