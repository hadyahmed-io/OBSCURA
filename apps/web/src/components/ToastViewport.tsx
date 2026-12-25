import { X } from 'lucide-react';
import { cn } from '@obscura/ui';
import { useToastStore, type ToastTone } from '../stores/ui-store.js';

const TONE_STYLES: Record<ToastTone, { card: string; bar: string }> = {
  info: { card: 'border-[#253149] bg-[#101420]', bar: 'bg-[#658DDB]' },
  success: { card: 'border-[#1E3F37] bg-[#0C1815]', bar: 'bg-[#35B99A]' },
  warning: { card: 'border-[#49371B] bg-[#18130B]', bar: 'bg-[#D9A34B]' },
  danger: { card: 'border-[#54202A] bg-[#1A0D11]', bar: 'bg-[#C6283D]' },
};

export function ToastViewport() {
  const items = useToastStore((s) => s.items);
  const dismiss = useToastStore((s) => s.dismiss);

  if (items.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-10 right-4 z-50 flex flex-col gap-2 w-84 max-w-[calc(100vw-2rem)]"
    >
      {items.map((toast) => {
        const s = TONE_STYLES[toast.tone];
        return (
          <div
            key={toast.id}
            role="status"
            className={cn(
              'relative overflow-hidden rounded-[8px] border px-4 py-3 shadow-[0_14px_34px_rgba(0,0,0,0.55)] flex items-start gap-2.5',
              s.card,
            )}
          >
            <span aria-hidden="true" className={cn('absolute inset-y-0 left-0 w-[3px]', s.bar)} />
            <div className="min-w-0 flex-1 pl-0.5">
              <p className="text-xs font-semibold text-[#F1F3F6]">{toast.title}</p>
              {toast.description && (
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#A7B3C5]">
                  {toast.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              aria-label="Dismiss notification"
              className="text-[#808DA3] hover:text-[#F1F3F6] p-0.5 rounded hover:bg-white/5 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
