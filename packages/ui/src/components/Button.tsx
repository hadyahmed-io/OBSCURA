import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'xs' | 'sm' | 'md';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-on-accent font-semibold border-transparent hover:bg-accent-strong',
  secondary: 'bg-surface text-ink font-medium border-edge hover:bg-raised',
  ghost: 'bg-transparent text-soft font-medium border-transparent hover:bg-raised hover:text-ink',
  danger: 'bg-surface text-bad font-medium border-bad/60 hover:bg-bad-wash',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-8 px-2.5 text-xs gap-1.5',
  sm: 'h-9 px-3.5 text-xs gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  leftIcon,
  disabled,
  className,
  children,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center justify-center rounded-md border leading-none whitespace-nowrap transition-colors duration-150 select-none',
        'disabled:opacity-50 disabled:cursor-not-allowed',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...props}
    >
      {loading ? (
        <span
          aria-hidden="true"
          className="h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin shrink-0"
        />
      ) : (
        leftIcon && (
          <span className="inline-flex items-center justify-center shrink-0">{leftIcon}</span>
        )
      )}
      {children !== undefined && children !== null && (
        <span className="inline-flex items-center gap-1.5">{children}</span>
      )}
    </button>
  );
}
