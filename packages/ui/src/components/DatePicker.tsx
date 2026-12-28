import { useMemo, useRef, useState } from 'react';
import { cn } from '../lib/cn.js';
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon } from './icons.js';
import { PopoverSurface } from './Menu.js';

export interface DatePickerProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  'aria-label'?: string;
  className?: string;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

function parseYmd(str: string): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  if (mo < 0 || mo > 11 || d < 1 || d > 31) return null;
  return { y, m: mo, d };
}

function formatYmd(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** A date that can be typed (YYYY-MM-DD) or picked from a calendar. */
export function DatePicker({
  id,
  value,
  onChange,
  placeholder = 'YYYY-MM-DD',
  'aria-label': ariaLabel,
  className,
}: DatePickerProps) {
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);

  const initialDate = useMemo(() => {
    const parsed = parseYmd(value);
    if (parsed) return { year: parsed.y, month: parsed.m };
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, [value]);

  const [viewYear, setViewYear] = useState(initialDate.year);
  const [viewMonth, setViewMonth] = useState(initialDate.month);

  const handleOpenToggle = () => {
    if (!open) {
      const parsed = parseYmd(value);
      if (parsed) {
        setViewYear(parsed.y);
        setViewMonth(parsed.m);
      }
    }
    setOpen((prev) => !prev);
  };

  const days = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ day: number | null; ymd: string | null }> = [];
    for (let i = 0; i < firstDay; i++) cells.push({ day: null, ymd: null });
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ day: d, ymd: formatYmd(viewYear, viewMonth, d) });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const todayYmd = useMemo(() => {
    const now = new Date();
    return formatYmd(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const arrow =
    'flex h-8 w-8 items-center justify-center rounded-md text-soft transition-colors hover:bg-raised hover:text-ink';

  return (
    <div ref={anchorRef} className={cn('relative flex items-center', className)}>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        value={value}
        aria-label={ariaLabel}
        aria-describedby={id ? `${id}-message` : undefined}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-10 w-full rounded-md border border-edge bg-surface pr-10 pl-3 text-sm tabular-nums text-ink transition-colors hover:border-accent focus-visible:outline-offset-0"
      />
      <button
        type="button"
        onClick={handleOpenToggle}
        aria-label={`Open calendar for ${ariaLabel ?? placeholder}`}
        aria-expanded={open}
        className="absolute right-1 flex h-8 w-8 items-center justify-center rounded-md text-faint transition-colors hover:bg-raised hover:text-ink"
      >
        <CalendarIcon className="h-4 w-4" />
      </button>

      <PopoverSurface
        open={open}
        anchorEl={anchorRef.current}
        onClose={() => setOpen(false)}
        align="left"
        widthClass="w-[280px]"
        minWidth={280}
        role="dialog"
        ariaLabel={ariaLabel ?? 'Choose a date'}
        className="p-3"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <button type="button" onClick={() => shiftMonth(-1)} aria-label="Previous month" className={arrow}>
            <ChevronLeftIcon className="h-4 w-4" />
          </button>
          <span aria-live="polite" className="text-sm font-semibold">
            {MONTHS[viewMonth]} {viewYear}
          </span>
          <button type="button" onClick={() => shiftMonth(1)} aria-label="Next month" className={arrow}>
            <ChevronRightIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-7 text-center">
          {WEEKDAYS.map((wd) => (
            <span key={wd} className="py-1 text-2xs text-faint">
              {wd}
            </span>
          ))}
          {days.map((cell, idx) =>
            cell.day === null ? (
              <span key={`empty-${idx}`} className="h-9" />
            ) : (
              <button
                key={cell.ymd}
                type="button"
                aria-label={`${cell.day} ${MONTHS[viewMonth]} ${viewYear}`}
                aria-pressed={cell.ymd === value.trim()}
                onClick={() => {
                  onChange(cell.ymd!);
                  setOpen(false);
                }}
                className={cn(
                  'h-9 rounded-md text-xs tabular-nums transition-colors',
                  cell.ymd === value.trim()
                    ? 'bg-accent font-semibold text-on-accent'
                    : 'hover:bg-accent-wash',
                  cell.ymd === todayYmd && cell.ymd !== value.trim() && 'border border-edge font-semibold',
                )}
              >
                {cell.day}
              </button>
            ),
          )}
        </div>

        <div className="mt-2 flex items-center justify-between border-t border-line pt-2 text-xs">
          <button
            type="button"
            onClick={() => {
              onChange(todayYmd);
              setOpen(false);
            }}
            className="h-8 rounded-md px-2 font-medium text-accent hover:bg-raised"
          >
            Today
          </button>
          {value && (
            <button
              type="button"
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
              className="h-8 rounded-md px-2 text-soft hover:bg-raised hover:text-ink"
            >
              Clear
            </button>
          )}
        </div>
      </PopoverSurface>
    </div>
  );
}
