import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '../lib/cn.js';
import { Button } from './Button.js';
import { Field, Input } from './FormControls.js';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

export type ModalAccent = 'crimson' | 'teal' | 'violet' | 'amber' | 'blue';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  eyebrow?: string;
  icon?: ReactNode;
  accent?: ModalAccent;
  maxWidthClass?: string;
  children: ReactNode;
  footer?: ReactNode;
  footerHint?: ReactNode;
}

const ACCENT_STYLES: Record<
  ModalAccent,
  { bar: string; iconWrap: string; eyebrow: string }
> = {
  crimson: {
    bar: 'bg-gradient-to-r from-[#C6283D] via-[#C6283D]/70 to-transparent',
    iconWrap: 'border-[#4D1E28] bg-[#1C0E13] text-[#E64D62]',
    eyebrow: 'text-[#DF5367]',
  },
  teal: {
    bar: 'bg-gradient-to-r from-[#35B99A] via-[#35B99A]/65 to-transparent',
    iconWrap: 'border-[#1E473D] bg-[#0D1E1A] text-[#45C9AA]',
    eyebrow: 'text-[#45C9AA]',
  },
  violet: {
    bar: 'bg-gradient-to-r from-[#9874D9] via-[#9874D9]/65 to-transparent',
    iconWrap: 'border-[#3C2D5B] bg-[#161124] text-[#B595EC]',
    eyebrow: 'text-[#B595EC]',
  },
  amber: {
    bar: 'bg-gradient-to-r from-[#D9A34B] via-[#D9A34B]/65 to-transparent',
    iconWrap: 'border-[#4D3B1D] bg-[#1C160C] text-[#E6B865]',
    eyebrow: 'text-[#E6B865]',
  },
  blue: {
    bar: 'bg-gradient-to-r from-[#658DDB] via-[#658DDB]/65 to-transparent',
    iconWrap: 'border-[#273859] bg-[#101829] text-[#84A7EA]',
    eyebrow: 'text-[#84A7EA]',
  },
};

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  eyebrow,
  icon,
  accent = 'crimson',
  maxWidthClass = 'max-w-xl',
  children,
  footer,
  footerHint,
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const timer = window.setTimeout(() => {
      const root = dialogRef.current;
      if (!root) return;
      if (!root.contains(document.activeElement)) {
        const firstFocusable = root.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        (firstFocusable ?? root).focus();
      }
    }, 0);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
      if (previousFocusRef.current && document.contains(previousFocusRef.current)) {
        previousFocusRef.current.focus();
      }
    };
  }, [open, onClose]);

  if (!open) return null;

  const accentStyle = ACCENT_STYLES[accent];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#020306]/78 p-0 sm:p-4 backdrop-blur-[6px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'obscura-modal-animate relative flex max-h-[94dvh] sm:max-h-[90vh] w-full flex-col rounded-t-[12px] sm:rounded-[11px] border border-[#282E3D] bg-[#0D1017] shadow-[0_32px_88px_rgba(0,0,0,0.85),0_0_0_1px_rgba(255,255,255,0.03)] overflow-hidden focus:outline-none',
          maxWidthClass,
        )}
      >
        {/* Top architectural classification accent hairline */}
        <span
          aria-hidden="true"
          className={cn('pointer-events-none absolute inset-x-0 top-0 h-[2px]', accentStyle.bar)}
        />

        {/* Dossier Modal Header */}
        <header className="relative flex shrink-0 items-start justify-between gap-4 border-b border-[#1E2330] bg-[#090B10] px-5 sm:px-6 py-4">
          <div className="flex items-start gap-3.5 min-w-0">
            {icon && (
              <div
                aria-hidden="true"
                className={cn(
                  'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]',
                  accentStyle.iconWrap,
                )}
              >
                {icon}
              </div>
            )}
            <div className="min-w-0">
              {eyebrow && (
                <div className="flex items-center gap-1.5 mb-1">
                  <span aria-hidden="true" className="h-[1.5px] w-3 rounded-full bg-current opacity-80" />
                  <span
                    className={cn(
                      'font-mono text-[9.5px] font-medium uppercase tracking-[0.16em]',
                      accentStyle.eyebrow,
                    )}
                  >
                    {eyebrow}
                  </span>
                </div>
              )}
              <h2 className="text-[16px] font-semibold text-[#ECEFF5] leading-snug tracking-[-0.015em]">
                {title}
              </h2>
              {subtitle && (
                <p className="mt-0.5 text-xs text-[#8D95A5] leading-relaxed">{subtitle}</p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            title="Close (Esc)"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[7px] border border-[#222836] bg-[#121620] text-[#8E96A6] hover:border-[#4D2430] hover:bg-[#1B1217] hover:text-[#F1F3F6] transition-colors cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5">
              <path
                d="M4 4l8 8M12 4l-8 8"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </header>

        {/* Scrollable Workspace Body */}
        <div className="obscura-menu-scroll flex-1 overflow-y-auto px-5 sm:px-6 py-5 bg-[#0C0F16]">
          {children}
        </div>

        {/* Proportioned Footer */}
        {footer && (
          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[#1E2330] bg-[#080A0F] px-5 sm:px-6 py-3.5">
            <div className="hidden sm:flex items-center gap-2 text-[11px] font-mono text-[#6F788B]">
              {footerHint ?? <span>ESC to cancel</span>}
            </div>
            <div className="flex items-center justify-end gap-2.5 ml-auto">{footer}</div>
          </footer>
        )}
      </div>
    </div>
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (typedValue?: string) => Promise<void> | void;
  title: string;
  description: string;
  confirmLabel?: string;
  variant?: 'danger' | 'primary';
  requireTypedMatch?: string;
  loading?: boolean;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  variant = 'danger',
  requireTypedMatch,
  loading = false,
}: ConfirmDialogProps) {
  const [typed, setTyped] = useState('');
  const [matchError, setMatchError] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!open) {
      setTyped('');
      setMatchError(undefined);
    }
  }, [open]);

  const canConfirm = !requireTypedMatch || typed.trim() === requireTypedMatch.trim();

  const handleConfirm = () => {
    if (requireTypedMatch && typed.trim() !== requireTypedMatch.trim()) {
      setMatchError('Entered text does not match the exact investigation title.');
      return;
    }
    void onConfirm(typed.trim());
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      eyebrow={variant === 'danger' ? 'DESTRUCTIVE SAFEGUARD' : 'CONFIRMATION REQUIRED'}
      accent={variant === 'danger' ? 'crimson' : 'amber'}
      icon={
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4.5 w-4.5">
          <path
            d="M10 3.2L17.6 16.4H2.4L10 3.2Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path d="M10 8V11.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="10" cy="14.2" r="0.9" fill="currentColor" />
        </svg>
      }
      maxWidthClass="max-w-md"
      footerHint={<span>Action recorded in audit trail</span>}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button
            variant={variant}
            size="sm"
            loading={loading}
            disabled={!canConfirm}
            onClick={handleConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-[13px] leading-relaxed text-[#B2BAC8]">{description}</p>
        {requireTypedMatch && (
          <div className="rounded-[8px] border border-[#3E1D26] bg-[#160B0F] p-3.5 space-y-2.5">
            <p className="text-xs text-[#C6B4B9] leading-relaxed">
              Type{' '}
              <span
                dir="auto"
                className="font-mono text-[#F5D3D8] bg-[#241016] px-1.5 py-0.5 rounded-[4px] border border-[#562432] select-all"
              >
                {requireTypedMatch}
              </span>{' '}
              to unlock deletion:
            </p>
            <Field label="Confirmation Title" htmlFor="confirm-typed-match" error={matchError}>
              <Input
                id="confirm-typed-match"
                value={typed}
                invalid={Boolean(matchError)}
                onChange={(e) => {
                  setTyped(e.target.value);
                  if (matchError) setMatchError(undefined);
                }}
                placeholder={requireTypedMatch}
                autoFocus
              />
            </Field>
          </div>
        )}
      </div>
    </Modal>
  );
}
