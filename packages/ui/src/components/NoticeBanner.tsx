import type { ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export type NoticeTone = 'info' | 'integrity' | 'warning' | 'danger' | 'epistemic';

export interface NoticeBannerProps {
  tone?: NoticeTone;
  title?: string;
  icon?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  role?: 'status' | 'alert' | 'note';
}

const TONE_STYLES: Record<NoticeTone, { wrap: string; title: string }> = {
  info: { wrap: 'bg-accent-wash', title: 'text-accent' },
  integrity: { wrap: 'bg-ok-wash', title: 'text-ok' },
  warning: { wrap: 'bg-warn-wash', title: 'text-warn' },
  danger: { wrap: 'bg-bad-wash', title: 'text-bad' },
  epistemic: { wrap: 'bg-note-wash', title: 'text-note' },
};

export function NoticeBanner({
  tone = 'info',
  title,
  icon,
  actions,
  children,
  className,
  role = 'note',
}: NoticeBannerProps) {
  const s = TONE_STYLES[tone];
  return (
    <div
      role={role}
      className={cn('rounded-lg px-4 py-3 text-xs leading-relaxed text-ink', s.wrap, className)}
    >
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div className="flex min-w-0 items-start gap-2.5">
          {icon && <span className={cn('mt-0.5 shrink-0', s.title)}>{icon}</span>}
          <div className="min-w-0">
            {title && <p className={cn('text-sm font-semibold', s.title)}>{title}</p>}
            <div className="max-w-[80ch]">{children}</div>
          </div>
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
