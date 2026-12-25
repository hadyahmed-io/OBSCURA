import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../lib/cn.js';

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
}

export interface SelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  className?: string;
  'aria-label'?: string;
}

export function Select({
  id,
  value,
  onChange,
  options,
  placeholder = 'Select an option',
  disabled = false,
  invalid = false,
  searchable,
  searchPlaceholder = 'Filter options…',
  className,
  'aria-label': ariaLabel,
}: SelectProps) {
  const generatedId = useId();
  const triggerId = id ?? generatedId;
  const listboxId = `${triggerId}-listbox`;

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [menuStyle, setMenuStyle] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    openUpward: boolean;
  } | null>(null);

  const showSearch = searchable ?? options.length >= 10;

  const filteredOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q) ||
        (opt.hint?.toLowerCase().includes(q) ?? false),
    );
  }, [options, searchQuery]);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value],
  );

  const updatePosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const margin = 10;

    const spaceBelow = viewportH - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const searchAllowance = showSearch ? 44 : 0;
    const desiredHeight = Math.min(296, options.length * 36 + 14 + searchAllowance);
    const openUpward = spaceBelow < Math.min(desiredHeight, 180) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(132, Math.min(312, openUpward ? spaceAbove : spaceBelow));
    const actualHeight = Math.min(desiredHeight, maxHeight);

    const width = Math.min(Math.max(rect.width, 168), viewportW - margin * 2);
    const clampedLeft = Math.max(margin, Math.min(rect.left, viewportW - width - margin));

    setMenuStyle({
      left: clampedLeft,
      width,
      maxHeight,
      openUpward,
      top: openUpward ? Math.max(margin, rect.top - actualHeight - 5) : rect.bottom + 5,
    });
  };

  useEffect(() => {
    if (!open) {
      setSearchQuery('');
      return;
    }
    const selIdx = Math.max(
      0,
      options.findIndex((opt) => opt.value === value),
    );
    setHighlightedIndex(selIdx);
    updatePosition();

    if (showSearch) {
      window.setTimeout(() => searchInputRef.current?.focus(), 0);
    }

    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, options.length, showSearch]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [searchQuery]);

  // Keep keyboard-highlighted option smoothly scrolled into view
  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-option-index="${highlightedIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [open, highlightedIndex]);

  const commitOption = (option: SelectOption) => {
    if (option.disabled) return;
    onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleNavigationKey = (event: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (
        event.key === 'ArrowDown' ||
        event.key === 'ArrowUp' ||
        event.key === 'Enter' ||
        event.key === ' '
      ) {
        event.preventDefault();
        setOpen(true);
      }
      return;
    }

    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        break;
      case 'ArrowDown':
        event.preventDefault();
        setHighlightedIndex((prev) => (prev + 1) % Math.max(1, filteredOptions.length));
        break;
      case 'ArrowUp':
        event.preventDefault();
        setHighlightedIndex(
          (prev) => (prev - 1 + Math.max(1, filteredOptions.length)) % Math.max(1, filteredOptions.length),
        );
        break;
      case 'Home':
        event.preventDefault();
        setHighlightedIndex(0);
        break;
      case 'End':
        event.preventDefault();
        setHighlightedIndex(Math.max(0, filteredOptions.length - 1));
        break;
      case 'Enter':
        event.preventDefault();
        if (filteredOptions[highlightedIndex]) {
          commitOption(filteredOptions[highlightedIndex]);
        }
        break;
      case ' ':
        if (document.activeElement !== searchInputRef.current) {
          event.preventDefault();
          if (filteredOptions[highlightedIndex]) {
            commitOption(filteredOptions[highlightedIndex]);
          }
        }
        break;
      case 'Tab':
        setOpen(false);
        break;
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleNavigationKey}
        className={cn(
          'flex h-9 w-full items-center justify-between gap-2 rounded-[7px] border bg-[#0C0F16] px-3 text-left text-[13px] leading-none transition-all duration-150 cursor-pointer select-none',
          'focus:outline-none focus-visible:ring-2',
          invalid
            ? 'border-[#C6283D]/80 bg-[#C6283D]/[0.06] text-[#F5D6D9] focus-visible:border-[#C6283D] focus-visible:ring-[#C6283D]/25'
            : open
              ? 'border-[#658DDB] bg-[#101520] text-[#E8EAF0] ring-2 ring-[#658DDB]/25 shadow-[0_0_0_1px_rgba(101,141,219,0.2)]'
              : 'border-[#252A36] text-[#E8EAF0] hover:border-[#3A4356] hover:bg-[#10141D] focus-visible:border-[#658DDB] focus-visible:ring-[#658DDB]/25',
          'disabled:opacity-45 disabled:cursor-not-allowed',
          className,
        )}
      >
        <span
          dir="auto"
          className={cn('truncate', !selectedOption && 'text-[#6D7587]')}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          fill="none"
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-[#7E8799] transition-transform duration-150',
            open && 'rotate-180 text-[#7BA2EC]',
          )}
        >
          <path
            d="M4 6l4 4 4-4"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {open &&
        menuStyle &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            style={{
              position: 'fixed',
              top: menuStyle.top,
              left: menuStyle.left,
              width: menuStyle.width,
              maxHeight: menuStyle.maxHeight,
              zIndex: 95,
            }}
            className="obscura-menu-animate flex flex-col overflow-hidden rounded-[9px] border border-[#2D3546] bg-[#141924] shadow-[0_20px_48px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.05)]"
          >
            {showSearch && (
              <div className="shrink-0 border-b border-[#222938] bg-[#10141E] p-1.5">
                <input
                  ref={searchInputRef}
                  type="text"
                  dir="auto"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={handleNavigationKey}
                  placeholder={searchPlaceholder}
                  aria-label="Filter dropdown options"
                  className="h-7 w-full rounded-[5px] border border-[#262E3F] bg-[#0B0E15] px-2.5 text-xs text-[#E8EAF0] placeholder:text-[#6B7486] focus:border-[#658DDB] focus:outline-none focus:ring-1 focus:ring-[#658DDB]/30"
                />
              </div>
            )}

            <div
              ref={listRef}
              className="obscura-menu-scroll flex-1 overflow-y-auto p-1.5 space-y-0.5"
            >
              {filteredOptions.length === 0 ? (
                <p className="px-3 py-4 text-center text-xs text-[#7E8799]">No matching options</p>
              ) : (
                filteredOptions.map((option, idx) => {
                  const isSelected = option.value === value;
                  const isHighlighted = idx === highlightedIndex;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="option"
                      data-option-index={idx}
                      aria-selected={isSelected}
                      disabled={option.disabled}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        commitOption(option);
                      }}
                      className={cn(
                        'flex min-h-[34px] w-full items-center justify-between gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left text-[13px] leading-snug transition-colors duration-100 cursor-pointer',
                        isSelected
                          ? 'bg-[#1F2C43] text-[#F1F4FA] font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]'
                          : isHighlighted
                            ? 'bg-[#1B2231] text-[#E8EAF0]'
                            : 'text-[#B4BBC9] hover:bg-[#1B2231] hover:text-[#E8EAF0]',
                        option.disabled && 'opacity-40 cursor-not-allowed',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <span dir="auto" className="block truncate">
                          {option.label}
                        </span>
                        {option.hint && (
                          <span className="block truncate text-[11px] text-[#7E8799]">
                            {option.hint}
                          </span>
                        )}
                      </div>
                      {isSelected && (
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 16 16"
                          fill="none"
                          className="h-3.5 w-3.5 shrink-0 text-[#6C96E8]"
                        >
                          <path
                            d="M3.25 8.5L6.5 11.75L12.75 4.5"
                            stroke="currentColor"
                            strokeWidth="1.75"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
