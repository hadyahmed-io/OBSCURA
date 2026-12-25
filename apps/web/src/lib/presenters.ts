import type {
  EpistemicLabel,
  InvestigationPriority,
  InvestigationStatus,
} from '@obscura/shared';
import type { BadgeTone } from '@obscura/ui';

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

export function epistemicTone(label: EpistemicLabel): BadgeTone {
  switch (label) {
    case 'verified':
      return 'success';
    case 'source_reported':
      return 'info';
    case 'observation':
      return 'neutral';
    case 'assumption':
      return 'warning';
    case 'inference':
      return 'violet';
    case 'hypothesis':
      return 'violet';
  }
}

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  const diffSec = Math.round((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatUtcTimestamp(iso: string): string {
  const date = new Date(iso);
  return date.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}
