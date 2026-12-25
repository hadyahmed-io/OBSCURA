import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { formatActionLabel, type AuditActionType, type AuditEventRecord } from '@obscura/shared';
import { Badge } from '@obscura/ui';
import { formatRelativeTime, formatUtcTimestamp } from '../lib/presenters.js';

function provenanceBadge(actionType: AuditActionType): {
  label: string;
  tone: 'success' | 'violet' | 'warning' | 'neutral';
} {
  if (actionType.startsWith('evidence.')) {
    return { label: 'Source / Evidence', tone: 'success' };
  }
  if (
    actionType.startsWith('hypothesis.') ||
    actionType.startsWith('note.') ||
    actionType.startsWith('inconsistency.') ||
    actionType.startsWith('analysis.') ||
    actionType.startsWith('rule.')
  ) {
    return { label: 'Analyst Interpretation', tone: 'violet' };
  }
  if (actionType.startsWith('auth.')) {
    return { label: 'Auth / Session', tone: 'warning' };
  }
  return { label: 'Case Record', tone: 'neutral' };
}

export function AuditEventRow({ event }: { event: AuditEventRecord }) {
  const [expanded, setExpanded] = useState(false);
  const hasSnapshot = Boolean(event.beforeState || event.afterState);
  const changedFields = Array.isArray(event.metadata?.changedFields)
    ? (event.metadata.changedFields as string[])
    : [];
  const prov = provenanceBadge(event.actionType);

  return (
    <div className="border-b border-[#1D2534] last:border-b-0">
      <div className="flex items-start gap-3 px-4 py-3 hover:bg-[#171E2B]/80 transition-colors">
        <button
          type="button"
          disabled={!hasSnapshot}
          onClick={() => setExpanded((prev) => !prev)}
          aria-label={expanded ? 'Collapse audit details' : 'Expand audit details'}
          className="mt-0.5 rounded p-0.5 text-[#7D8BA1] hover:bg-[#222B3B] hover:text-[#F1F3F6] disabled:opacity-25 cursor-pointer disabled:cursor-default transition-colors"
        >
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="info">{formatActionLabel(event.actionType)}</Badge>
            <Badge tone={prov.tone} dot>
              {prov.label}
            </Badge>
            {event.investigationTitle && (
              <span dir="auto" className="text-xs font-medium text-[#E4EAF3] truncate">
                {event.investigationTitle}
              </span>
            )}
            {changedFields.length > 0 && (
              <span className="font-mono text-[11px] text-[#8E9BB0]">
                changed: {changedFields.join(', ')}
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] text-[#8492A8]">
            <span>Actor: {event.actorName ?? 'System'}</span>
            <span className="font-mono text-[11px] text-[#7D8BA1]">
              {event.targetType}:{event.targetId.slice(0, 8)}
            </span>
          </div>
        </div>

        <div className="shrink-0 text-right">
          <p className="text-[11.5px] text-[#B4C0D2]">{formatRelativeTime(event.createdAt)}</p>
          <p className="font-mono text-[10.5px] text-[#76849B] tabular-nums">
            {formatUtcTimestamp(event.createdAt)}
          </p>
        </div>
      </div>

      {expanded && hasSnapshot && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-[#0D1118] border-t border-[#1E2635] px-10 py-3.5">
          <div>
            <p className="text-[11px] font-medium text-[#8E9BB0] mb-1.5">Before State</p>
            <pre className="rounded-[6px] border border-[#222B3B] bg-[#11161F] p-2.5 font-mono text-[11px] text-[#A9B5C8] overflow-x-auto max-h-48">
              {event.beforeState ? JSON.stringify(event.beforeState, null, 2) : 'null'}
            </pre>
          </div>
          <div>
            <p className="text-[11px] font-medium text-[#8E9BB0] mb-1.5">After State</p>
            <pre className="rounded-[6px] border border-[#222B3B] bg-[#11161F] p-2.5 font-mono text-[11px] text-[#D2DCF0] overflow-x-auto max-h-48">
              {event.afterState ? JSON.stringify(event.afterState, null, 2) : 'null'}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
