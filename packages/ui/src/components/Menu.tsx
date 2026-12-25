import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../lib/cn.js';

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

/**
 * Portal-rendered Obsidian Noir floating menu surface.
 * Automatically avoids viewport clipping and ignores parent overflow/stacking contexts.
 */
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
        e.preventDefault();
        onClose();
        anchorEl?.focus();
      }
    };
    const handleViewport = () => recompute();

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    window.addEventListener('resize', handleViewport);
    window.addEventListener('scroll', handleViewport, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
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
        'obscura-menu-animate obscura-menu-scroll overflow-y-auto rounded-[9px] border border-[#2D3546] bg-[#141924] p-1.5 shadow-[0_20px_52px_rgba(0,0,0,0.78),inset_0_1px_0_rgba(255,255,255,0.05)]',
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
 * Obsidian Noir portal right-click context menu with viewport clamping and keyboard support.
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
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', onClose, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', onClose, true);
      window.removeEventListener('resize', onClose);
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
      className="obscura-menu-animate min-w-[212px] max-w-[268px] rounded-[9px] border border-[#2D3546] bg-[#141924] p-1.5 shadow-[0_22px_54px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.05)]"
    >
      {title && (
        <div className="px-2.5 py-1.5 mb-1 border-b border-[#222938]">
          <p dir="auto" className="truncate font-mono text-[10px] uppercase tracking-wider text-[#848C9C]">
            {title}
          </p>
        </div>
      )}
      <div className="space-y-0.5">
        {items.map((item) => (
          <div key={item.id}>
            {item.dividerBefore && <div className="my-1 border-t border-[#222938]" />}
            <button
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                if (item.disabled) return;
                onClose();
                item.onSelect();
              }}
              className={cn(
                'flex w-full items-center justify-between gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                item.tone === 'danger'
                  ? 'text-[#F2939F] hover:bg-[#2A131A]'
                  : 'text-[#C2C9D6] hover:bg-[#1F2C43] hover:text-[#F1F4FA]',
              )}
            >
              <span className="flex items-center gap-2 min-w-0">
                {item.icon && <span className="shrink-0 opacity-85">{item.icon}</span>}
                <span className="truncate">{item.label}</span>
              </span>
              {item.shortcut && (
                <span className="font-mono text-[10px] text-[#767F92] shrink-0">
                  {item.shortcut}
                </span>
              )}
            </button>
          </div>
        ))}
      </div>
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

/**
 * Custom Obsidian Noir checkbox control replacing generic browser checkboxes.
 */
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
        'inline-flex items-center gap-2.5 select-none cursor-pointer',
        disabled && 'opacity-50 cursor-not-allowed',
        className,
      )}
    >
      <span className="relative inline-flex h-4 w-4 shrink-0 items-center justify-center">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className={cn(
            'flex h-4 w-4 items-center justify-center rounded-[4px] border transition-all duration-150',
            'peer-focus-visible:ring-2 peer-focus-visible:ring-[#658DDB]/40 peer-focus-visible:ring-offset-1 peer-focus-visible:ring-offset-[#090B10]',
            checked
              ? 'border-[#658DDB] bg-[#243B64] text-[#9BC0FA]'
              : 'border-[#2E3546] bg-[#0B0E15] hover:border-[#465169]',
          )}
        >
          {checked && (
            <svg aria-hidden="true" viewBox="0 0 12 12" fill="none" className="h-3 w-3">
              <path
                d="M2.25 6.25L4.75 8.75L9.75 3.25"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </span>
      </span>
      {label !== undefined && <span className="min-w-0 flex-1">{label}</span>}
    </label>
  );
}
