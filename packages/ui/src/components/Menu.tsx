import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../lib/cn.js';
import { CheckIcon } from './icons.js';

export interface PopoverSurfaceProps {
  open: boolean;
  anchorEl: HTMLElement | null;
  onClose: () => void;
  align?: 'left' | 'right';
  widthClass?: string;
  minWidth?: number;
  ariaLabel: string;
  role?: 'menu' | 'dialog' | 'listbox';
  children: ReactNode;
  className?: string;
}

/** A floating panel attached to a button. It stays inside the window. */
export function PopoverSurface({
  open,
  anchorEl,
  onClose,
  align = 'right',
  widthClass = 'w-72',
  minWidth = 220,
  ariaLabel,
  role = 'menu',
  children,
  className,
}: PopoverSurfaceProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; maxHeight: number } | null>(
    null,
  );

  const recompute = () => {
    if (!anchorEl) return;
    const rect = anchorEl.getBoundingClientRect();
    const panelRect = panelRef.current?.getBoundingClientRect();
    const panelW = panelRect?.width || Math.max(minWidth, rect.width);
    const panelH = panelRect?.height || 260;

    const margin = 10;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const rawLeft = align === 'right' ? rect.right - panelW : rect.left;
    const left = Math.max(margin, Math.min(rawLeft, vw - panelW - margin));

    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUpward = spaceBelow < Math.min(panelH, 200) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(160, Math.min(440, openUpward ? spaceAbove : spaceBelow));
    const top = openUpward
      ? Math.max(margin, rect.top - Math.min(panelH, maxHeight) - 6)
      : rect.bottom + 6;

    setCoords({ top, left, maxHeight });
  };

  useLayoutEffect(() => {
    if (!open || !anchorEl) {
      setCoords(null);
      return;
    }
    recompute();
    // Re-measure once content settles
    const raf = window.requestAnimationFrame(recompute);
    return () => window.cancelAnimationFrame(raf);
  }, [open, anchorEl, align]);

  useEffect(() => {
    if (!open) return;

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || anchorEl?.contains(target)) return;
      onClose();
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Close only this panel, not the dialog it may be sitting in.
        e.preventDefault();
        e.stopPropagation();
        onClose();
        anchorEl?.focus();
      }
    };
    const handleViewport = () => recompute();

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc, true);
    window.addEventListener('resize', handleViewport);
    window.addEventListener('scroll', handleViewport, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc, true);
      window.removeEventListener('resize', handleViewport);
      window.removeEventListener('scroll', handleViewport, true);
    };
  }, [open, anchorEl, onClose]);

  if (!open || !anchorEl || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={panelRef}
      role={role}
      aria-label={ariaLabel}
      style={{
        position: 'fixed',
        top: coords?.top ?? -9999,
        left: coords?.left ?? -9999,
        maxHeight: coords?.maxHeight ?? 400,
        zIndex: 95,
      }}
      className={cn(
        'animate-pop overflow-y-auto rounded-lg border border-edge bg-surface p-1 text-ink shadow-pop',
        widthClass,
        className,
      )}
    >
      {children}
    </div>,
    document.body,
  );
}

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  tone?: 'default' | 'danger';
  disabled?: boolean;
  dividerBefore?: boolean;
  onSelect: () => void;
}

export interface ContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  title?: string;
  items: readonly ContextMenuItem[];
  onClose: () => void;
}

/**
 * Right-click menu. Opens at the pointer, stays inside the window, and works with arrow keys.
 */
export function ContextMenu({ open, x, y, title, items, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    if (!open) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = menuRef.current?.offsetWidth || 224;
    const h = menuRef.current?.offsetHeight || items.length * 36 + 36;
    const margin = 10;
    setPos({
      left: Math.max(margin, Math.min(x, vw - w - margin)),
      top: Math.max(margin, Math.min(y, vh - h - margin)),
    });
  }, [open, x, y, items.length]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const entries = Array.from(
        menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [],
      );
      const at = entries.indexOf(document.activeElement as HTMLElement);
      const step = e.key === 'ArrowDown' ? 1 : -1;
      entries[(at + step + entries.length) % entries.length]?.focus();
    };
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus();
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', onClose, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', onClose, true);
      window.removeEventListener('resize', onClose);
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={title ?? 'Context menu'}
      style={{
        position: 'fixed',
        left: pos.left,
        top: pos.top,
        zIndex: 98,
      }}
      className="animate-pop max-w-72 min-w-52 rounded-lg border border-edge bg-surface p-1 text-ink shadow-pop"
    >
      {title && (
        <p
          dir="auto"
          className="mb-1 truncate border-b border-line px-2.5 py-1.5 text-xs font-semibold"
        >
          {title}
        </p>
      )}
      {items.map((item) => (
        <div key={item.id}>
          {item.dividerBefore && <div className="my-1 border-t border-line" />}
          <button
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
            className={cn(
              'flex min-h-9 w-full items-center justify-between gap-3 rounded-md px-2.5 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50',
              item.tone === 'danger' ? 'text-bad hover:bg-bad-wash' : 'hover:bg-accent-wash',
            )}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              {item.icon && <span className="shrink-0">{item.icon}</span>}
              <span className="truncate">{item.label}</span>
            </span>
            {item.shortcut && (
              <span className="shrink-0 text-2xs text-faint">{item.shortcut}</span>
            )}
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}

export interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
  className?: string;
  id?: string;
}

export function Checkbox({
  checked,
  onChange,
  label,
  disabled = false,
  className,
  id,
}: CheckboxProps) {
  return (
    <label
      htmlFor={id}
      className={cn(
        'inline-flex min-h-8 items-center gap-2.5 select-none',
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
        className,
      )}
    >
      <span className="relative inline-flex h-4.5 w-4.5 shrink-0">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="peer absolute inset-0 m-0 cursor-[inherit] appearance-none rounded-sm border border-edge bg-surface transition-colors checked:border-accent checked:bg-accent"
        />
        <CheckIcon className="pointer-events-none absolute inset-0 m-auto hidden h-3.5 w-3.5 text-on-accent peer-checked:block" />
      </span>
      {label !== undefined && <span className="min-w-0 flex-1">{label}</span>}
    </label>
  );
}
