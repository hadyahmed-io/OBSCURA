import type {
  InconsistencySeverity,
  InvestigationPriority,
  InvestigationStatus,
} from '@obscura/shared';
import type { BadgeTone } from '@obscura/ui';

export {
  ACTION_LABELS,
  PRIORITY_LABELS,
  SEVERITY_LABELS,
  STATUS_LABELS,
} from '@obscura/shared';

export function statusTone(status: InvestigationStatus): BadgeTone {
  switch (status) {
    case 'active':
      return 'success';
    case 'draft':
      return 'neutral';
    case 'on_hold':
      return 'warning';
    case 'completed':
      return 'info';
    case 'archived':
      return 'neutral';
  }
}

export function priorityTone(priority: InvestigationPriority): BadgeTone {
  switch (priority) {
    case 'critical':
      return 'danger';
    case 'high':
      return 'warning';
    case 'medium':
      return 'info';
    case 'low':
      return 'neutral';
  }
}

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  const diffSec = Math.round((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} min ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} h ago`;
  if (diffSec < 86400 * 7) {
    const days = Math.floor(diffSec / 86400);
    return days === 1 ? 'yesterday' : `${days} days ago`;
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatUtcTimestamp(iso: string): string {
  const date = new Date(iso);
  return date.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

/** A moment in the reader's own time zone, for things that happened inside Obscura. */
export function formatLocalTimestamp(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? one : many}`;
}

export function severityTone(severity: InconsistencySeverity): BadgeTone {
  if (severity === 'critical' || severity === 'high') return 'danger';
  return severity === 'medium' ? 'warning' : 'neutral';
}
