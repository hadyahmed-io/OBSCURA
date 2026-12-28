import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../lib/cn.js';
import { Button } from './Button.js';
import { Field, Input } from './FormControls.js';
import { CloseIcon } from './icons.js';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  maxWidthClass?: string;
  /** Ask before Escape, the close button or a click outside throws typed text away. */
  protectInput?: boolean;
  children: ReactNode;
  footer?: ReactNode;
  footerHint?: ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  maxWidthClass = 'max-w-xl',
  protectInput = true,
  children,
  footer,
  footerHint,
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const typedRef = useRef(false);
  const [askDiscard, setAskDiscard] = useState(false);
  const titleId = useId();

  const requestClose = () => {
    if (protectInput && typedRef.current) setAskDiscard(true);
    else onClose();
  };
  // Read through a ref so a new callback from the parent does not restart focus handling.
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;

  useEffect(() => {
    if (!open) return;
    typedRef.current = false;
    setAskDiscard(false);
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const timer = window.setTimeout(() => {
      const root = dialogRef.current;
      if (!root || root.contains(document.activeElement)) return;
      const field = bodyRef.current?.querySelector<HTMLElement>(
        'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), [role="combobox"]',
      );
      (field ?? root).focus();
    }, 0);

    const onKeyDown = (event: KeyboardEvent) => {
      // An open list or menu inside the dialog has already dealt with this key.
      if (event.defaultPrevented) return;
      if (event.key === 'Escape') {
        requestCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusables = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => el.offsetParent !== null);
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
      if (previousFocus && document.contains(previousFocus)) previousFocus.focus();
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[rgb(4_20_36/0.62)] sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onInput={() => {
          typedRef.current = true;
        }}
        className={cn(
          'animate-dialog flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-xl bg-surface text-ink shadow-pop focus:outline-none sm:max-h-[90vh] sm:rounded-xl',
          maxWidthClass,
        )}
      >
        <header className="flex shrink-0 items-start justify-between gap-4 px-5 pt-5 pb-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            {icon && (
              <span aria-hidden="true" className="mt-1 shrink-0 text-accent">
                {icon}
              </span>
            )}
            <div className="min-w-0">
              <h2 id={titleId} dir="auto" className="text-lg font-bold">
                {title}
              </h2>
              {subtitle && <p className="mt-1 max-w-[65ch] text-xs text-soft">{subtitle}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Close"
            className="-mt-1 -mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-soft transition-colors hover:bg-raised hover:text-ink"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </header>

        <div ref={bodyRef} className="flex-1 overflow-y-auto border-t border-line px-5 py-5 sm:px-6">
          {children}
        </div>

        {askDiscard ? (
          <footer
            role="alert"
            className="flex shrink-0 flex-wrap items-center justify-between gap-3 bg-warn-wash px-5 py-3.5 sm:px-6"
          >
            <p className="text-xs font-semibold text-warn">Close without saving what you typed?</p>
            <div className="flex items-center gap-2">
              <Button size="sm" autoFocus onClick={() => setAskDiscard(false)}>
                Keep editing
              </Button>
              <Button size="sm" variant="danger" onClick={onClose}>
                Discard
              </Button>
            </div>
          </footer>
        ) : (
          footer && (
            <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-line bg-ground px-5 py-3.5 sm:px-6">
              <div className="min-w-0 text-xs text-soft">{footerHint}</div>
              <div className="ml-auto flex items-center justify-end gap-2.5">{footer}</div>
            </footer>
          )
        )}
      </div>
    </div>,
    document.body,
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

  useEffect(() => {
    if (!open) setTyped('');
  }, [open]);

  const canConfirm = !requireTypedMatch || typed.trim() === requireTypedMatch.trim();

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      protectInput={false}
      maxWidthClass="max-w-md"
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
            onClick={() => void onConfirm(typed.trim())}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-soft">{description}</p>
        {requireTypedMatch && (
          <>
            <p className="text-xs text-soft">
              To confirm, type{' '}
              <strong dir="auto" className="text-ink select-all">
                {requireTypedMatch}
              </strong>
            </p>
            <Field label="Title" htmlFor="confirm-typed-match">
              <Input
                id="confirm-typed-match"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
              />
            </Field>
          </>
        )}
      </div>
    </Modal>
  );
}
