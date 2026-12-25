import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export type PanelVariant = 'default' | 'elevated' | 'inset';
export type PanelAccent = 'none' | 'crimson' | 'teal' | 'violet' | 'blue';

export interface PanelProps extends HTMLAttributes<HTMLDivElement> {
  title?: string;
  subtitle?: string;
  icon?: ReactNode;
  actions?: ReactNode;
  variant?: PanelVariant;
  accent?: PanelAccent;
  noPadding?: boolean;
  children: ReactNode;
}

const PANEL_VARIANTS: Record<PanelVariant, string> = {
  default:
    'border-[#252A36] bg-[#10131B] shadow-[0_2px_10px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,255,255,0.03)]',
  elevated:
    'border-[#2B3140] bg-[#151923] shadow-[0_12px_32px_rgba(0,0,0,0.52),inset_0_1px_0_rgba(255,255,255,0.045)]',
  inset: 'border-[#1C202B] bg-[#090B10]',
};

const ACCENT_BAR: Record<PanelAccent, string> = {
  none: '',
  crimson: 'bg-[#C6283D]',
  teal: 'bg-[#35B99A]',
  violet: 'bg-[#9874D9]',
  blue: 'bg-[#658DDB]',
};

export function Panel({
  title,
  subtitle,
  icon,
  actions,
  variant = 'default',
  accent = 'none',
  noPadding = false,
  className,
  children,
  ...props
}: PanelProps) {
  return (
    <section
      className={cn(
        'relative rounded-[9px] border overflow-hidden',
        PANEL_VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {accent !== 'none' && (
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute left-0 top-3 bottom-3 w-[2.5px] rounded-r-full',
            ACCENT_BAR[accent],
          )}
        />
      )}
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1D222E] px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {icon && <span className="shrink-0">{icon}</span>}
            <div className="min-w-0">
              {title && (
                <h2 className="text-[13.5px] font-semibold text-[#E8EAF0] tracking-[-0.01em] truncate">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="text-xs text-[#9299A8] mt-0.5 leading-snug">{subtitle}</p>
              )}
            </div>
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </header>
      )}
      <div className={cn(!noPadding && 'p-4')}>{children}</div>
    </section>
  );
}

export interface EmptyStateProps {
  title: string;
  description: string;
  icon?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function EmptyState({
  title,
  description,
  icon,
  action,
  compact = false,
  className,
}: EmptyStateProps) {
  if (compact) {
    return (
      <div
        className={cn(
          'flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-[8px] border border-dashed border-[#2A303E] bg-[#0B0E14]/90 px-5 py-4',
          className,
        )}
      >
        <div className="flex items-start gap-3 min-w-0">
          {icon && (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[7px] border border-[#252A36] bg-[#141822] text-[#9299A8]">
              {icon}
            </div>
          )}
          <div className="min-w-0">
            <h3 className="text-[13.5px] font-semibold text-[#E8EAF0]">{title}</h3>
            <p className="mt-0.5 text-xs leading-relaxed text-[#9299A8] max-w-xl">
              {description}
            </p>
          </div>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    );
  }

  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center py-9 px-6 border border-dashed border-[#2A303E] rounded-[8px] bg-[#0B0E14]/85',
        className,
      )}
    >
      {icon && (
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-[8px] border border-[#252A36] bg-[#141822] text-[#9299A8]">
          {icon}
        </div>
      )}
      <h3 className="text-sm font-semibold text-[#E8EAF0]">{title}</h3>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#9299A8]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'inline-flex items-center justify-center rounded-[4px] border border-[#2B3140] bg-[#151923] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#9299A8]',
        className,
      )}
    >
      {children}
    </kbd>
  );
}

export function ProgressBar({
  value,
  showLabel = true,
  className,
}: {
  value: number;
  showLabel?: boolean;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#1C212E]">
        <div
          className={cn(
            'h-full rounded-full transition-all duration-200',
            clamped >= 100 ? 'bg-[#35B99A]' : 'bg-[#658DDB]',
          )}
          style={{ width: `${clamped}%` }}
        />
      </div>
      {showLabel && (
        <span className="font-mono text-[11px] tabular-nums text-[#9299A8] w-8 text-right">
          {clamped}%
        </span>
      )}
    </div>
  );
}
