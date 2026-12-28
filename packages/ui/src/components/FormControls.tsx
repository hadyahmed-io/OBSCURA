import {
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { cn } from '../lib/cn.js';
import { AlertIcon, CloseIcon } from './icons.js';

const BASE_CONTROL =
  'w-full rounded-md border bg-surface text-ink transition-colors duration-150 ' +
  'focus-visible:outline-offset-0 disabled:opacity-50 disabled:cursor-not-allowed';

const VALID_BORDER = 'border-edge hover:border-accent';
const INVALID_BORDER = 'border-bad';

export interface FormSectionProps {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** A titled group of fields inside a longer form. */
export function FormSection({ title, description, action, children, className }: FormSectionProps) {
  const titleId = useId();
  return (
    <div
      role="group"
      aria-labelledby={titleId}
      className={cn('space-y-4 border-t border-line pt-5 first:border-t-0 first:pt-0', className)}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={titleId} className="text-sm font-semibold text-ink">
            {title}
          </h3>
          {description && <p className="mt-0.5 max-w-[65ch] text-xs text-soft">{description}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </div>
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

/** The hint or error is announced with the field: controls point at `<id>-message`. */
export function Field({ label, htmlFor, hint, error, required, trailing, children }: FieldProps) {
  const messageId = htmlFor ? `${htmlFor}-message` : undefined;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={htmlFor} className="text-xs font-semibold text-ink">
          {label}
          {required && <span className="ml-1.5 font-normal text-faint">required</span>}
        </label>
        {trailing && <div className="shrink-0">{trailing}</div>}
      </div>
      {children}
      {error ? (
        <p
          id={messageId}
          role="alert"
          className="flex items-start gap-1.5 text-xs font-medium text-bad"
        >
          <AlertIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p id={messageId} className="text-xs text-soft">
          {hint}
        </p>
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
      aria-describedby={props.id ? `${props.id}-message` : undefined}
      className={cn(
        BASE_CONTROL,
        invalid ? INVALID_BORDER : VALID_BORDER,
        'h-10 px-3 text-sm',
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
      aria-describedby={props.id ? `${props.id}-message` : undefined}
      className={cn(
        BASE_CONTROL,
        invalid ? INVALID_BORDER : VALID_BORDER,
        'min-h-24 resize-y px-3 py-2 text-sm leading-relaxed',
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

/** Tags as removable chips. Enter or a comma adds one; pasting a comma list adds them all. */
export function TagInput({
  id,
  value,
  onChange,
  placeholder = 'Type a tag, then press Enter',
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
        'flex min-h-10 w-full flex-wrap items-center gap-1.5 rounded-md border bg-surface px-2 py-1.5 transition-colors duration-150',
        'focus-within:outline-2 focus-within:outline-accent',
        invalid ? INVALID_BORDER : VALID_BORDER,
        disabled && 'pointer-events-none opacity-50',
        className,
      )}
    >
      {tags.map((tag, idx) => (
        <span
          key={`${tag}-${idx}`}
          dir="auto"
          className="inline-flex items-center gap-0.5 rounded-sm bg-raised pl-2 text-xs text-ink"
        >
          <span className="max-w-40 truncate">{tag}</span>
          <button
            type="button"
            onClick={() => removeTag(idx)}
            aria-label={`Remove ${tag}`}
            className="flex h-6 w-6 items-center justify-center rounded-sm text-faint transition-colors hover:text-bad"
          >
            <CloseIcon className="h-3 w-3" />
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
        aria-label={id ? undefined : 'Add tags'}
        placeholder={tags.length === 0 ? placeholder : 'Add another'}
        className="min-w-24 flex-1 bg-transparent py-0.5 text-sm text-ink outline-none focus-visible:outline-none"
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
  const groupRef = useRef<HTMLDivElement | null>(null);

  const move = (delta: number) => {
    const current = Math.max(0, options.findIndex((o) => o.value === value));
    const next = (current + delta + options.length) % options.length;
    onChange(options[next]!.value);
    groupRef.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          e.preventDefault();
          move(1);
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault();
          move(-1);
        }
      }}
      className={cn('flex flex-wrap rounded-md border border-edge bg-surface p-0.5', className)}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(opt.value)}
            className={cn(
              'flex h-8 flex-1 items-center justify-center gap-1.5 rounded-sm px-3 text-xs font-medium whitespace-nowrap transition-colors duration-150',
              active ? 'bg-accent text-on-accent' : 'text-soft hover:bg-raised hover:text-ink',
            )}
          >
            {opt.dotColor && (
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: active ? 'currentColor' : opt.dotColor }}
              />
            )}
            {opt.label}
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
  return (
    <div className="flex h-10 items-center gap-3">
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={ariaLabel}
        aria-valuetext={`${value}%`}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-6 min-w-0 flex-1 cursor-pointer accent-accent"
      />
      <output htmlFor={id} className="w-12 text-right text-sm font-semibold tabular-nums text-ink">
        {value}%
      </output>
    </div>
  );
}
