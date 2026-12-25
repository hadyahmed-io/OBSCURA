import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export type ButtonVariant = 'primary' | 'crimson' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'xs' | 'sm' | 'md';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-gradient-to-b from-[#C6283D] to-[#A41E30] text-[#F9FAFC] font-semibold hover:from-[#D53249] hover:to-[#B52438] active:from-[#9F1C2D] active:to-[#8C1726] border border-[#E24B60]/55 shadow-[0_2px_12px_rgba(198,40,61,0.32),inset_0_1px_0_rgba(255,255,255,0.18)] focus-visible:ring-[#C6283D]',
  crimson:
    'bg-gradient-to-b from-[#C6283D] to-[#A41E30] text-[#F9FAFC] font-semibold hover:from-[#D53249] hover:to-[#B52438] active:from-[#9F1C2D] active:to-[#8C1726] border border-[#E24B60]/55 shadow-[0_2px_12px_rgba(198,40,61,0.32),inset_0_1px_0_rgba(255,255,255,0.18)] focus-visible:ring-[#C6283D]',
  secondary:
    'bg-[#141822] text-[#E8EAF0] font-medium hover:bg-[#1C2230] active:bg-[#121620] border border-[#282F3E] hover:border-[#3D465C] shadow-[0_1px_2px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.04)] focus-visible:ring-[#658DDB]',
  ghost:
    'bg-transparent text-[#98A0B0] font-medium hover:text-[#E8EAF0] hover:bg-[#171C28] active:bg-[#121620] border border-transparent focus-visible:ring-[#658DDB]',
  danger:
    'bg-[#281016] text-[#F59BA6] font-medium hover:bg-[#C6283D] hover:text-white border border-[#C6283D]/50 hover:border-[#E24B60] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] focus-visible:ring-[#C6283D]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-7 px-2.5 text-xs gap-1.5',
  sm: 'h-8.5 px-3.5 text-[12.5px] gap-1.5',
  md: 'h-9.5 px-4 text-[13px] gap-2',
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
      className={cn(
        'inline-flex items-center justify-center rounded-[7px] leading-none whitespace-nowrap transition-all duration-150 select-none cursor-pointer',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-offset-[#050609]',
        'disabled:opacity-45 disabled:pointer-events-none',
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
        <span className="inline-flex items-center">{children}</span>
      )}
    </button>
  );
}
