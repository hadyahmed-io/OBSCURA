import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export type PanelVariant = 'default' | 'inset';

export interface PanelProps extends HTMLAttributes<HTMLDivElement> {
  title?: string;
  subtitle?: string;
  icon?: ReactNode;
  actions?: ReactNode;
  variant?: PanelVariant;
  noPadding?: boolean;
  children: ReactNode;
}

const PANEL_VARIANTS: Record<PanelVariant, string> = {
  default: 'border-line bg-surface shadow-sheet',
  inset: 'border-line bg-sunk',
};

export function Panel({
  title,
  subtitle,
  icon,
  actions,
  variant = 'default',
  noPadding = false,
  className,
  children,
  ...props
}: PanelProps) {
  return (
    <section
      className={cn('relative min-w-0 rounded-lg border', PANEL_VARIANTS[variant], className)}
      {...props}
    >
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pt-4 sm:px-5">
          <div className="flex min-w-0 items-start gap-2.5">
            {icon && <span className="mt-0.5 shrink-0 text-accent">{icon}</span>}
            <div className="min-w-0">
              {title && (
                <h2 dir="auto" className="text-base font-semibold text-ink">
                  {title}
                </h2>
              )}
              {subtitle && <p className="mt-0.5 max-w-[70ch] text-xs text-soft">{subtitle}</p>}
            </div>
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn(noPadding ? Boolean(title || actions) && 'mt-3' : 'px-4 py-4 sm:px-5')}>
        {children}
      </div>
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
  return (
    <div
      className={cn(
        'flex flex-col items-start gap-3',
        compact
          ? 'px-4 py-5 sm:flex-row sm:items-center sm:justify-between'
          : 'mx-auto max-w-lg px-6 py-12',
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        {icon && <span className="mt-0.5 shrink-0 text-accent">{icon}</span>}
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-ink">{title}</h3>
          <p className="mt-1 max-w-[60ch] text-xs leading-relaxed text-soft">{description}</p>
          {action && !compact && <div className="mt-4">{action}</div>}
        </div>
      </div>
      {action && compact && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'inline-flex items-center justify-center rounded-sm border border-line bg-ground px-1.5 py-0.5 font-sans text-2xs font-medium text-faint',
        className,
      )}
    >
      {children}
    </kbd>
  );
}

export function ProgressBar({
  value,
  label = 'Progress',
  showLabel = true,
  className,
}: {
  value: number;
  label?: string;
  showLabel?: boolean;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-1.5 flex-1 overflow-hidden rounded-sm bg-raised"
      >
        <div
          className="h-full origin-left bg-accent transition-transform duration-200 rtl:origin-right"
          style={{ transform: `scaleX(${clamped / 100})` }}
        />
      </div>
      {showLabel && (
        <span className="w-9 text-right text-2xs tabular-nums text-soft">{clamped}%</span>
      )}
    </div>
  );
}
