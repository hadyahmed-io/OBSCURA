import {
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { cn } from '../lib/cn.js';

const BASE_CONTROL =
  'w-full rounded-[7px] border bg-[#080A0F] text-[#E8EAF0] placeholder:text-[#5F6778] ' +
  'transition-all duration-150 focus:outline-none focus:ring-2 ' +
  'disabled:opacity-45 disabled:cursor-not-allowed';

const VALID_BORDER =
  'border-[#232936] hover:border-[#363E51] focus:border-[#658DDB] focus:bg-[#0B0E16] focus:ring-[#658DDB]/22';

const INVALID_BORDER =
  'border-[#C6283D]/85 bg-[#1B0C10] hover:border-[#D9384D] focus:border-[#D9384D] focus:ring-[#C6283D]/28';

export interface FormSectionProps {
  index?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * Structured Obsidian Noir form section container for complex dialogs.
 */
export function FormSection({
  index,
  title,
  description,
  action,
  children,
  className,
}: FormSectionProps) {
  return (
    <fieldset
      className={cn(
        'rounded-[9px] border border-[#1E2432] bg-[#10131B]/95 p-4 space-y-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.025)]',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3 border-b border-[#1A202D] pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          {index && (
            <span className="inline-flex h-5 min-w-[22px] items-center justify-center rounded-[4px] border border-[#2C3344] bg-[#151A25] px-1 font-mono text-[10px] font-semibold text-[#C6283D]">
              {index}
            </span>
          )}
          <div className="min-w-0">
            <legend className="text-[12.5px] font-semibold tracking-[-0.01em] text-[#E6E9F0] leading-tight">
              {title}
            </legend>
            {description && (
              <p className="mt-0.5 text-[11px] text-[#7E8799] leading-snug">{description}</p>
            )}
          </div>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </fieldset>
  );
}

export interface FieldProps {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  trailing?: ReactNode;
  children: ReactNode;
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  trailing,
  children,
}: FieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={htmlFor}
          className="text-[12px] font-medium text-[#C8CFDC] flex items-center gap-1 leading-none"
        >
          <span>{label}</span>
          {required && (
            <span aria-hidden="true" className="text-[#D9384D] font-semibold">
              *
            </span>
          )}
        </label>
        {trailing && <div className="shrink-0">{trailing}</div>}
      </div>
      {children}
      {error ? (
        <div
          role="alert"
          className="flex items-start gap-1.5 rounded-[6px] border border-[#C6283D]/40 bg-[#230E14] px-2.5 py-1.5 text-xs leading-snug text-[#F49AA5]"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            fill="none"
            className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#E45568]"
          >
            <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.4" />
            <path d="M8 4.75V8.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            <circle cx="8" cy="11.2" r="0.8" fill="currentColor" />
          </svg>
          <span>{error}</span>
        </div>
      ) : hint ? (
        <p className="text-[11px] leading-snug text-[#7B8395]">{hint}</p>
      ) : null}
    </div>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
}

export function Input({ invalid = false, className, dir = 'auto', ...props }: InputProps) {
  return (
    <input
      dir={dir}
      aria-invalid={invalid || undefined}
      className={cn(
        BASE_CONTROL,
        invalid ? INVALID_BORDER : VALID_BORDER,
        'h-9 px-3 py-0 text-[13px] leading-normal',
        className,
      )}
      {...props}
    />
  );
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export function Textarea({ invalid = false, className, dir = 'auto', ...props }: TextareaProps) {
  return (
    <textarea
      dir={dir}
      aria-invalid={invalid || undefined}
      className={cn(
        BASE_CONTROL,
        invalid ? INVALID_BORDER : VALID_BORDER,
        'obscura-menu-scroll px-3 py-2.5 text-[13px] leading-relaxed min-h-[82px] resize-y',
        className,
      )}
      {...props}
    />
  );
}

export interface TagInputProps {
  id?: string;
  value: string;
  onChange: (commaSeparated: string) => void;
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * Interactive chip-based tag input synchronized with comma-separated string state.
 * Typing a comma or Enter commits a normalized chip; pasting comma lists splits automatically.
 */
export function TagInput({
  id,
  value,
  onChange,
  placeholder = 'Add tag and press Enter…',
  invalid = false,
  disabled = false,
  className,
}: TagInputProps) {
  const [draft, setDraft] = useState('');

  const tags = value
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const commitTokens = (raw: string) => {
    const incoming = raw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    if (incoming.length === 0) return;
    const seen = new Set(tags.map((t) => t.toLowerCase()));
    const merged = [...tags];
    for (const token of incoming) {
      if (!seen.has(token.toLowerCase())) {
        seen.add(token.toLowerCase());
        merged.push(token);
      }
    }
    onChange(merged.join(', '));
  };

  const removeTag = (idx: number) => {
    const next = tags.filter((_, i) => i !== idx);
    onChange(next.join(', '));
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      if (draft.trim()) {
        commitTokens(draft);
        setDraft('');
      }
    } else if (e.key === 'Backspace' && draft === '' && tags.length > 0) {
      e.preventDefault();
      removeTag(tags.length - 1);
    }
  };

  return (
    <div
      className={cn(
        'flex min-h-[38px] w-full flex-wrap items-center gap-1.5 rounded-[7px] border bg-[#080A0F] px-2.5 py-1.5 transition-all duration-150',
        'focus-within:ring-2',
        invalid
          ? 'border-[#C6283D]/85 bg-[#1B0C10] focus-within:border-[#D9384D] focus-within:ring-[#C6283D]/28'
          : 'border-[#232936] hover:border-[#363E51] focus-within:border-[#658DDB] focus-within:bg-[#0B0E16] focus-within:ring-[#658DDB]/22',
        disabled && 'opacity-45 pointer-events-none',
        className,
      )}
    >
      {tags.map((tag, idx) => (
        <span
          key={`${tag}-${idx}`}
          dir="auto"
          className="inline-flex items-center gap-1 rounded-[5px] border border-[#2C3548] bg-[#151C2B] pl-2 pr-1 py-0.5 font-mono text-[11px] text-[#D3DBEA]"
        >
          <span className="max-w-[160px] truncate">{tag}</span>
          <button
            type="button"
            onClick={() => removeTag(idx)}
            aria-label={`Remove ${tag}`}
            className="flex h-4 w-4 items-center justify-center rounded-[3px] text-[#7E8799] hover:bg-[#29141C] hover:text-[#F49AA5] transition-colors cursor-pointer"
          >
            ×
          </button>
        </span>
      ))}
      <input
        id={id}
        type="text"
        dir="auto"
        disabled={disabled}
        value={draft}
        onChange={(e) => {
          const val = e.target.value;
          if (val.includes(',')) {
            const parts = val.split(',');
            const tail = parts.pop() ?? '';
            commitTokens(parts.join(','));
            setDraft(tail);
          } else {
            setDraft(val);
          }
        }}
        onBlur={() => {
          if (draft.trim()) {
            commitTokens(draft);
            setDraft('');
          }
        }}
        onKeyDown={handleKeyDown}
        placeholder={tags.length === 0 ? placeholder : 'Add…'}
        className="min-w-[96px] flex-1 bg-transparent py-0.5 text-[12.5px] text-[#E8EAF0] placeholder:text-[#5F6778] focus:outline-none"
      />
    </div>
  );
}

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: string;
  dotColor?: string;
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
}: {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        'grid rounded-[7px] border border-[#232936] bg-[#080A0F] p-1 gap-1',
        className,
      )}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'flex h-7 items-center justify-center gap-1.5 rounded-[5px] px-2 text-xs font-medium transition-all duration-150 cursor-pointer truncate',
              active
                ? 'bg-[#1A2233] text-[#F1F4FA] border border-[#32405B] shadow-[0_1px_4px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.05)]'
                : 'text-[#8992A3] border border-transparent hover:text-[#D5DAE5] hover:bg-[#121620]',
            )}
          >
            {opt.dotColor && (
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full shrink-0"
                style={{ backgroundColor: opt.dotColor }}
              />
            )}
            <span className="truncate">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export interface RangeSliderProps {
  id?: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
  ariaLabel?: string;
}

export function RangeSlider({
  id,
  value,
  min = 0,
  max = 100,
  step = 5,
  onChange,
  ariaLabel,
}: RangeSliderProps) {
  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;
  const ticks = [0, 25, 50, 75, 100];

  return (
    <div className="space-y-1.5 pt-1">
      <div className="flex items-center gap-3">
        <div className="relative flex flex-1 items-center h-6">
          <div className="h-2 w-full rounded-full border border-[#222836] bg-[#080A0F] overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-150"
              style={{
                width: `${pct}%`,
                background:
                  pct >= 100
                    ? 'linear-gradient(90deg, #279B7F 0%, #35B99A 100%)'
                    : 'linear-gradient(90deg, #8B1C2C 0%, #C6283D 100%)',
              }}
            />
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-4 w-4 rounded-full border-2 border-[#C6283D] bg-[#F1F3F6] shadow-[0_0_0_3px_rgba(198,40,61,0.22),0_2px_6px_rgba(0,0,0,0.6)]"
            style={{ left: `${pct}%` }}
          />
          <input
            id={id}
            type="range"
            min={min}
            max={max}
            step={step}
            value={value}
            aria-label={ariaLabel}
            onChange={(e) => onChange(Number(e.target.value))}
            className="absolute inset-0 h-full w-full opacity-0 cursor-pointer"
          />
        </div>
        <span className="inline-flex h-7 min-w-[48px] items-center justify-center rounded-[5px] border border-[#262D3D] bg-[#090C12] px-1.5 font-mono text-xs font-semibold tabular-nums text-[#E8EAF0]">
          {value}%
        </span>
      </div>

      {/* Precision scale markers */}
      <div className="flex items-center justify-between pr-[60px] font-mono text-[9.5px] text-[#666F82] select-none">
        {ticks.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => onChange(t)}
            className={cn(
              'hover:text-[#D5DAE5] transition-colors cursor-pointer',
              value === t && 'text-[#E06A7B] font-semibold',
            )}
          >
            {t}%
          </button>
        ))}
      </div>
    </div>
  );
}
