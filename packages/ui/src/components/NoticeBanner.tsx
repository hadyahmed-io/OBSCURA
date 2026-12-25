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

const TONE_STYLES: Record<NoticeTone, { wrap: string; accent: string; title: string }> = {
  info: {
    wrap: 'border-[#253149] bg-[#0F1420]',
    accent: 'bg-[#658DDB]',
    title: 'text-[#A6C1F2]',
  },
  integrity: {
    wrap: 'border-[#1E3F37] bg-[#0C1815]',
    accent: 'bg-[#35B99A]',
    title: 'text-[#6EE0C5]',
  },
  warning: {
    wrap: 'border-[#49371B] bg-[#18130B]',
    accent: 'bg-[#D9A34B]',
    title: 'text-[#EBC279]',
  },
  danger: {
    wrap: 'border-[#54202A] bg-[#1A0D11]',
    accent: 'bg-[#C6283D]',
    title: 'text-[#F2939F]',
  },
  epistemic: {
    wrap: 'border-[#382B54] bg-[#130F1F]',
    accent: 'bg-[#9874D9]',
    title: 'text-[#C2A9F2]',
  },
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
      className={cn(
        'relative overflow-hidden rounded-[8px] border px-4 py-3 text-xs leading-relaxed text-[#BCC2CE]',
        s.wrap,
        className,
      )}
    >
      <span aria-hidden="true" className={cn('absolute inset-y-0 left-0 w-[3px]', s.accent)} />
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pl-1">
        <div className="flex items-start gap-2.5 min-w-0">
          {icon && <span className={cn('mt-0.5 shrink-0', s.title)}>{icon}</span>}
          <div className="min-w-0 space-y-0.5">
            {title && <p className={cn('text-xs font-semibold', s.title)}>{title}</p>}
            <div className="text-[#A8B0BF]">{children}</div>
          </div>
        </div>
        {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
      </div>
    </div>
  );
}
