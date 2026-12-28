import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export type BadgeTone = 'neutral' | 'info' | 'violet' | 'success' | 'warning' | 'danger';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  dot?: boolean;
  children: ReactNode;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-raised text-soft',
  info: 'bg-accent-wash text-accent',
  violet: 'bg-note-wash text-note',
  success: 'bg-ok-wash text-ok',
  warning: 'bg-warn-wash text-warn',
  danger: 'bg-bad-wash text-bad',
};

export function Badge({
  tone = 'neutral',
  dot = false,
  className,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-sm px-1.5 py-0.5 text-2xs font-medium whitespace-nowrap',
        TONE_CLASSES[tone],
        className,
      )}
      {...props}
    >
      {dot && <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />}
      {children}
    </span>
  );
}

export type EpistemicClass =
  | 'verified_fact'
  | 'source_reported'
  | 'observation'
  | 'assumption'
  | 'inference'
  | 'hypothesis';

/** How sure we are: said by a source, seen, or worked out by a person. */
const EPISTEMIC_META: Record<string, { label: string; tone: BadgeTone }> = {
  verified: { label: 'Documented fact', tone: 'success' },
  verified_fact: { label: 'Documented fact', tone: 'success' },
  source_reported: { label: 'Reported by a source', tone: 'info' },
  observation: { label: 'Observation', tone: 'neutral' },
  assumption: { label: 'Assumption', tone: 'warning' },
  inference: { label: 'Inference', tone: 'violet' },
  hypothesis: { label: 'Theory', tone: 'violet' },
};

/** The plain words for how sure something is, for menus and lists. */
export function epistemicLabel(category: string): string {
  return EPISTEMIC_META[category]?.label ?? category.replace(/_/g, ' ');
}

export function EpistemicBadge({
  category,
  className,
}: {
  category: string;
  className?: string;
}) {
  return (
    <Badge tone={EPISTEMIC_META[category]?.tone ?? 'neutral'} className={className}>
      {epistemicLabel(category)}
    </Badge>
  );
}
