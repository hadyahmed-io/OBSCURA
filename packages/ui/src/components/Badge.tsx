import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export type BadgeTone = 'neutral' | 'info' | 'violet' | 'success' | 'warning' | 'danger' | 'crimson';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  mono?: boolean;
  dot?: boolean;
  children: ReactNode;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-[#151923] text-[#B4BBC9] border-[#252A36]',
  info: 'bg-[#658DDB]/12 text-[#94B5F0] border-[#658DDB]/30',
  violet: 'bg-[#9874D9]/14 text-[#C2A9F2] border-[#9874D9]/35',
  success: 'bg-[#35B99A]/12 text-[#64D6BA] border-[#35B99A]/30',
  warning: 'bg-[#D9A34B]/12 text-[#EBC279] border-[#D9A34B]/32',
  danger: 'bg-[#C6283D]/14 text-[#EE8895] border-[#C6283D]/40',
  crimson: 'bg-[#C6283D]/16 text-[#F296A2] border-[#C6283D]/45',
};

const DOT_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-[#9299A8]',
  info: 'bg-[#658DDB]',
  violet: 'bg-[#9874D9]',
  success: 'bg-[#35B99A]',
  warning: 'bg-[#D9A34B]',
  danger: 'bg-[#C6283D]',
  crimson: 'bg-[#C6283D]',
};

export function Badge({
  tone = 'neutral',
  mono = false,
  dot = false,
  className,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-[5px] border px-2 py-0.5 text-[11.5px] leading-4 font-medium whitespace-nowrap',
        mono && 'font-mono uppercase text-[10.5px] tracking-wide',
        TONE_CLASSES[tone],
        className,
      )}
      {...props}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={cn('h-1.5 w-1.5 rounded-full shrink-0', DOT_CLASSES[tone])}
        />
      )}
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

const EPISTEMIC_META: Record<
  EpistemicClass,
  { label: string; shortLabel: string; tone: BadgeTone; glyph: string }
> = {
  verified_fact: {
    label: 'Documented Fact',
    shortLabel: 'Fact',
    tone: 'success',
    glyph: '●',
  },
  source_reported: {
    label: 'Source Reported',
    shortLabel: 'Reported',
    tone: 'info',
    glyph: '◆',
  },
  observation: {
    label: 'Observation',
    shortLabel: 'Observation',
    tone: 'warning',
    glyph: '◎',
  },
  assumption: {
    label: 'Assumption',
    shortLabel: 'Assumption',
    tone: 'warning',
    glyph: '△',
  },
  inference: {
    label: 'Analyst Inference',
    shortLabel: 'Inference',
    tone: 'violet',
    glyph: '◇',
  },
  hypothesis: {
    label: 'Hypothesis',
    shortLabel: 'Hypothesis',
    tone: 'crimson',
    glyph: '◈',
  },
};

export function EpistemicBadge({
  category,
  compact = false,
  className,
}: {
  category: string;
  compact?: boolean;
  className?: string;
}) {
  const meta =
    EPISTEMIC_META[category as EpistemicClass] ?? {
      label: category.replace(/_/g, ' '),
      shortLabel: category.replace(/_/g, ' '),
      tone: 'neutral' as BadgeTone,
      glyph: '○',
    };

  return (
    <Badge tone={meta.tone} className={className} title={`Epistemic standing: ${meta.label}`}>
      <span aria-hidden="true" className="text-[9px] leading-none opacity-90">
        {meta.glyph}
      </span>
      <span>{compact ? meta.shortLabel : meta.label}</span>
    </Badge>
  );
}
