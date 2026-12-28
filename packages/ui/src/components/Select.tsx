import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../lib/cn.js';
import { CheckIcon, ChevronDownIcon } from './icons.js';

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
  placeholder = 'Choose',
  disabled = false,
  invalid = false,
  searchable,
  searchPlaceholder = 'Find an option',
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
    const desiredHeight = Math.min(296, options.length * 36 + 10 + searchAllowance);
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
    if (searchQuery) setHighlightedIndex(0);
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
        aria-activedescendant={open ? `${listboxId}-${highlightedIndex}` : undefined}
        aria-describedby={id ? `${id}-message` : undefined}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleNavigationKey}
        className={cn(
          'flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-md border bg-surface px-3 text-left text-sm text-ink transition-colors duration-150 select-none',
          'focus-visible:outline-offset-0 disabled:cursor-not-allowed disabled:opacity-50',
          invalid ? 'border-bad' : open ? 'border-accent' : 'border-edge hover:border-accent',
          className,
        )}
      >
        <span dir="auto" className={cn('truncate', !selectedOption && 'text-faint')}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDownIcon
          className={cn(
            'h-4 w-4 shrink-0 text-faint transition-transform duration-150',
            open && 'rotate-180',
          )}
        />
      </button>

      {open &&
        menuStyle &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              top: menuStyle.top,
              left: menuStyle.left,
              width: menuStyle.width,
              maxHeight: menuStyle.maxHeight,
              zIndex: 95,
            }}
            className="animate-pop flex flex-col overflow-hidden rounded-lg border border-edge bg-surface shadow-pop"
          >
            {showSearch && (
              <div className="shrink-0 border-b border-line p-1.5">
                <input
                  ref={searchInputRef}
                  type="text"
                  dir="auto"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={handleNavigationKey}
                  placeholder={searchPlaceholder}
                  aria-label={searchPlaceholder}
                  aria-controls={listboxId}
                  aria-activedescendant={`${listboxId}-${highlightedIndex}`}
                  className="h-8 w-full rounded-md border border-edge bg-ground px-2.5 text-xs text-ink"
                />
              </div>
            )}

            <div
              ref={listRef}
              id={listboxId}
              role="listbox"
              aria-label={ariaLabel}
              className="flex-1 overflow-y-auto p-1"
            >
              {filteredOptions.length === 0 ? (
                <p className="px-3 py-4 text-xs text-soft">Nothing matches “{searchQuery}”.</p>
              ) : (
                filteredOptions.map((option, idx) => {
                  const isSelected = option.value === value;
                  return (
                    <button
                      key={option.value}
                      id={`${listboxId}-${idx}`}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      data-option-index={idx}
                      aria-selected={isSelected}
                      disabled={option.disabled}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        commitOption(option);
                      }}
                      className={cn(
                        'flex min-h-9 w-full items-center justify-between gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs text-ink',
                        isSelected && 'font-semibold',
                        idx === highlightedIndex && 'bg-accent-wash',
                        option.disabled && 'cursor-not-allowed opacity-50',
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span dir="auto" className="block truncate">
                          {option.label}
                        </span>
                        {option.hint && (
                          <span className="block truncate text-2xs font-normal text-soft">
                            {option.hint}
                          </span>
                        )}
                      </span>
                      {isSelected && <CheckIcon className="h-4 w-4 shrink-0 text-accent" />}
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
