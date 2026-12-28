import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { cn } from '@obscura/ui';
import { useTourStore } from '../stores/tour-store.js';
import { useToastStore, type ToastTone } from '../stores/ui-store.js';

const TONES: Record<ToastTone, { icon: typeof Info; color: string }> = {
  info: { icon: Info, color: 'text-accent' },
  success: { icon: CircleCheck, color: 'text-ok' },
  warning: { icon: TriangleAlert, color: 'text-warn' },
  danger: { icon: CircleAlert, color: 'text-bad' },
};

export function ToastViewport() {
  const items = useToastStore((s) => s.items);
  const dismiss = useToastStore((s) => s.dismiss);
  const touring = useTourStore((s) => s.active);

  return (
    <div
      aria-live="polite"
      className={cn(
        'no-print pointer-events-none fixed right-3 left-3 z-[60] flex flex-col gap-2 sm:left-auto sm:w-96',
        // The tour card sits at the bottom, so messages move to the top while it is open.
        touring ? 'top-16' : 'bottom-3',
      )}
    >
      {items.map((toast) => {
        const { icon: Icon, color } = TONES[toast.tone];
        return (
          <div
            key={toast.id}
            role={toast.tone === 'danger' ? 'alert' : 'status'}
            className="animate-pop pointer-events-auto flex items-start gap-3 rounded-lg border border-edge bg-surface px-4 py-3 shadow-pop"
          >
            <Icon aria-hidden="true" className={cn('mt-0.5 h-4 w-4 shrink-0', color)} />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold">{toast.title}</p>
              {toast.description && (
                <p dir="auto" className="text-xs text-soft">
                  {toast.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              aria-label="Dismiss"
              className="-mt-1 -mr-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-faint hover:bg-raised hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
