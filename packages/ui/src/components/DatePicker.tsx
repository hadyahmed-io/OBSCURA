import { useMemo, useRef, useState } from 'react';
import { cn } from '../lib/cn.js';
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

/**
 * Obsidian Noir YYYY-MM-DD date input paired with a portal-rendered calendar popover.
 */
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

  return (
    <div ref={anchorRef} className={cn('relative flex items-center', className)}>
      <input
        id={id}
        type="text"
        value={value}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={cn(
          'h-9 w-full rounded-[7px] border bg-[#0C0F16] pl-2.5 pr-8 font-mono text-xs text-[#E8EAF0] placeholder:text-[#666E80] transition-all duration-150 focus:outline-none focus:ring-2',
          open
            ? 'border-[#658DDB] ring-2 ring-[#658DDB]/25'
            : 'border-[#252A36] hover:border-[#3A4356] focus:border-[#658DDB] focus:ring-[#658DDB]/25',
        )}
      />
      <button
        type="button"
        onClick={handleOpenToggle}
        aria-label={`Open calendar for ${ariaLabel ?? placeholder}`}
        aria-expanded={open}
        className={cn(
          'absolute right-1.5 flex h-6 w-6 items-center justify-center rounded-[5px] transition-colors cursor-pointer',
          open
            ? 'bg-[#1F2C43] text-[#8FB3F4]'
            : 'text-[#7E8799] hover:bg-[#1B2231] hover:text-[#E8EAF0]',
        )}
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5">
          <rect x="2.25" y="3.25" width="11.5" height="10.5" rx="1.8" stroke="currentColor" strokeWidth="1.35" />
          <path d="M5.25 1.75V4M10.75 1.75V4M2.5 6.5H13.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
        </svg>
      </button>

      <PopoverSurface
        open={open}
        anchorEl={anchorRef.current}
        onClose={() => setOpen(false)}
        align="left"
        widthClass="w-[264px]"
        minWidth={264}
        role="dialog"
        ariaLabel={ariaLabel ?? 'Select date'}
        className="p-2.5"
      >
        <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-[#222938]">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            aria-label="Previous month"
            className="flex h-7 w-7 items-center justify-center rounded-[5px] text-[#9299A8] hover:bg-[#1E2638] hover:text-[#E8EAF0] cursor-pointer"
          >
            ‹
          </button>
          <span className="text-xs font-semibold text-[#E8EAF0]">
            {MONTHS[viewMonth]} {viewYear}
          </span>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            aria-label="Next month"
            className="flex h-7 w-7 items-center justify-center rounded-[5px] text-[#9299A8] hover:bg-[#1E2638] hover:text-[#E8EAF0] cursor-pointer"
          >
            ›
          </button>
        </div>

        <div className="grid grid-cols-7 gap-0.5 text-center mb-1">
          {WEEKDAYS.map((wd) => (
            <span key={wd} className="font-mono text-[10px] text-[#6E778B] py-1">
              {wd}
            </span>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-0.5">
          {days.map((cell, idx) =>
            cell.day === null ? (
              <span key={`empty-${idx}`} className="h-7" />
            ) : (
              <button
                key={cell.ymd}
                type="button"
                onClick={() => {
                  onChange(cell.ymd!);
                  setOpen(false);
                }}
                className={cn(
                  'h-7 rounded-[5px] font-mono text-[11.5px] transition-colors cursor-pointer',
                  cell.ymd === value.trim()
                    ? 'bg-[#243B64] text-[#F1F4FA] font-semibold ring-1 ring-[#658DDB]'
                    : cell.ymd === todayYmd
                      ? 'border border-[#38445E] text-[#9EC0F8] hover:bg-[#1C2538]'
                      : 'text-[#C2C9D6] hover:bg-[#1C2434] hover:text-[#F1F4FA]',
                )}
              >
                {cell.day}
              </button>
            ),
          )}
        </div>

        <div className="mt-2 pt-2 border-t border-[#222938] flex items-center justify-between text-[11px]">
          <button
            type="button"
            onClick={() => {
              onChange(todayYmd);
              setOpen(false);
            }}
            className="text-[#88AEF0] hover:underline cursor-pointer"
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
              className="text-[#9299A8] hover:text-[#F2939F] cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>
      </PopoverSurface>
    </div>
  );
}
