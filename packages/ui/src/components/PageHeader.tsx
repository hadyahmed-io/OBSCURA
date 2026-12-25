import type { ReactNode } from 'react';
import { cn } from '../lib/cn.js';
import { Badge } from './Badge.js';

export interface PageHeaderProps {
  title: string;
  eyebrow?: string;
  description?: string;
  scope?: 'global' | 'case';
  scopeLabel?: string;
  badge?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  eyebrow,
  description,
  scope,
  scopeLabel,
  badge,
  actions,
  className,
}: PageHeaderProps) {
  const resolvedEyebrow =
    eyebrow ?? (scope === 'case' ? 'CASE DOSSIER WORKSPACE' : 'OBSCURA ARCHIVE');

  return (
    <header
      className={cn(
        'flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-[#202532]',
        className,
      )}
    >
      <div className="min-w-0 space-y-1.5">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="h-[2px] w-4 rounded-full bg-[#C6283D]" />
          <span className="font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-[#C6283D]/90">
            {resolvedEyebrow}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#E8EAF0] leading-tight">
            {title}
          </h1>
          {scope && (
            <Badge tone={scope === 'case' ? 'crimson' : 'neutral'} dot>
              {scopeLabel ?? (scope === 'case' ? 'Case Dossier' : 'All Investigations')}
            </Badge>
          )}
          {badge}
        </div>
        {description && (
          <p className="text-[13px] text-[#9299A8] leading-relaxed max-w-3xl">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </header>
  );
}
