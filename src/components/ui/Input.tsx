import React from 'react';
import { ChevronDown } from 'lucide-react';

export interface FieldProps {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
  className?: string;
}

export function Field({ label, htmlFor, hint, error, children, className = '' }: FieldProps) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="block text-[12px] font-medium text-[var(--fg-primary)]">
            {label}
          </label>
        ) : (
          <span className="block text-[12px] font-medium text-[var(--fg-primary)]">{label}</span>
        )}
        {hint && !error && <span className="text-[11px] text-[var(--fg-muted)]">{hint}</span>}
      </div>
      {children}
      {error && (
        <p role="alert" className="text-[12px] text-[var(--danger)]">
          {error}
        </p>
      )}
    </div>
  );
}

const CONTROL_BASE =
  'w-full rounded-md border bg-[var(--bg-surface)] text-[var(--fg-primary)] placeholder:text-[var(--fg-placeholder)] transition-colors duration-150 focus:outline-none disabled:opacity-50 disabled:bg-[var(--bg-subtle)]';

function controlBorder(hasError?: boolean) {
  return hasError
    ? 'border-[var(--danger)] focus:border-[var(--danger)]'
    : 'border-[var(--border)] hover:border-[var(--border-strong)] focus:border-[var(--border-focus)]';
}

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
  inputSize?: 'sm' | 'md';
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  { hasError, inputSize = 'md', className = '', ...props },
  ref
) {
  const sz = inputSize === 'sm' ? 'h-8 px-2.5 text-[13px]' : 'h-9 px-3 text-[13px]';
  return (
    <input
      ref={ref}
      className={`${CONTROL_BASE} ${controlBorder(hasError)} ${sz} ${className}`}
      {...props}
    />
  );
});

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { hasError, className = '', ...props },
  ref
) {
  return (
    <textarea
      ref={ref}
      className={`${CONTROL_BASE} ${controlBorder(hasError)} px-3 py-2 text-[13px] leading-relaxed ${className}`}
      {...props}
    />
  );
});

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
  selectSize?: 'sm' | 'md';
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { hasError, selectSize = 'md', className = '', children, ...props },
  ref
) {
  const sz = selectSize === 'sm' ? 'h-8 pl-2.5 pr-7 text-[13px]' : 'h-9 pl-3 pr-8 text-[13px]';
  return (
    <div className="relative inline-flex w-full items-center">
      <select
        ref={ref}
        className={`${CONTROL_BASE} ${controlBorder(hasError)} ${sz} appearance-none cursor-pointer ${className}`}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[var(--fg-muted)]"
        aria-hidden="true"
      />
    </div>
  );
});
