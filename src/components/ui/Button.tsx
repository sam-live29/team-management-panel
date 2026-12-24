import React from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dangerOutline';
export type ButtonSize = 'xs' | 'sm' | 'md';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  fullWidth?: boolean;
  leftIcon?: React.ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] border border-[var(--btn-primary-bg)] hover:bg-[var(--btn-primary-hover)] hover:border-[var(--btn-primary-hover)]',
  secondary:
    'bg-[var(--bg-surface)] text-[var(--fg-primary)] border border-[var(--border)] hover:bg-[var(--bg-hover)] hover:border-[var(--border-strong)]',
  ghost:
    'bg-transparent text-[var(--fg-secondary)] border border-transparent hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]',
  danger:
    'bg-[var(--danger)] text-white border border-[var(--danger)] hover:bg-[var(--danger-hover)] hover:border-[var(--danger-hover)]',
  dangerOutline:
    'bg-[var(--bg-surface)] text-[var(--danger)] border border-[var(--border)] hover:bg-[var(--danger-soft)] hover:border-[var(--danger-border)]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-7 px-2.5 text-xs gap-1.5 rounded-md',
  sm: 'h-8 px-3 text-[13px] gap-1.5 rounded-md',
  md: 'h-9 px-4 text-[13px] gap-2 rounded-md',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'sm',
    loading = false,
    fullWidth = false,
    leftIcon,
    disabled,
    type = 'button',
    className = '',
    children,
    ...props
  },
  ref
) {
  const hasCustomDisplay = /(^|\s)(hidden|block|flex|grid|inline-block|inline)(\s|$)/.test(className);
  const displayClass = hasCustomDisplay ? '' : 'inline-flex ';

  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={`${displayClass}items-center justify-center font-medium transition-colors duration-150 whitespace-nowrap shrink-0 disabled:opacity-45 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)] ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...props}
    >
      {loading ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
      ) : (
        leftIcon && <span className="inline-flex shrink-0 items-center" aria-hidden="true">{leftIcon}</span>
      )}
      {children}
    </button>
  );
});

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: 'xs' | 'sm' | 'md';
  variant?: 'ghost' | 'secondary' | 'danger';
  label: string;
}

const ICON_SIZE_CLASSES = {
  xs: 'h-6 w-6 rounded',
  sm: 'h-7 w-7 rounded-md',
  md: 'h-8 w-8 rounded-md',
};

const ICON_VARIANT_CLASSES = {
  ghost:
    'text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] border border-transparent',
  secondary:
    'bg-[var(--bg-surface)] text-[var(--fg-secondary)] border border-[var(--border)] hover:bg-[var(--bg-hover)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]',
  danger:
    'text-[var(--fg-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] border border-transparent',
};

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { size = 'sm', variant = 'ghost', label, type = 'button', className = '', children, ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={`inline-flex shrink-0 items-center justify-center transition-colors duration-150 disabled:opacity-40 disabled:pointer-events-none ${ICON_SIZE_CLASSES[size]} ${ICON_VARIANT_CLASSES[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
});
