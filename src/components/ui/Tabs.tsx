import React from 'react';

export interface TabItem<T extends string> {
  key: T;
  label: string;
  count?: number;
  disabled?: boolean;
}

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  className = '',
}: {
  items: TabItem<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`flex items-center gap-1 overflow-x-auto border-b border-[var(--border)] ${className}`}
    >
      {items.map((item) => {
        const active = value === item.key;
        return (
          <button
            key={item.key}
            role="tab"
            type="button"
            disabled={item.disabled}
            aria-selected={active}
            onClick={() => onChange(item.key)}
            className={`relative -mb-px flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-[13px] transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
              active
                ? 'border-[var(--fg-primary)] font-medium text-[var(--fg-primary)]'
                : 'border-transparent text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
            }`}
          >
            <span>{item.label}</span>
            {typeof item.count === 'number' && (
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  active ? 'text-[var(--fg-secondary)]' : 'text-[var(--fg-muted)]'
                }`}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export interface SegmentItem<T extends string> {
  key: T;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  disabled?: boolean;
  hideLabelOnMobile?: boolean;
}

export function SegmentedControl<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
}: {
  items: SegmentItem<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex items-center gap-0.5 rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] p-0.5"
    >
      {items.map(({ key, label, icon: Icon, disabled, hideLabelOnMobile }) => {
        const active = value === key;
        return (
          <button
            key={key}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            title={label}
            onClick={() => onChange(key)}
            className={`inline-flex h-7 items-center gap-1.5 rounded-[5px] px-2.5 text-[12px] font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
              active
                ? 'bg-[var(--bg-surface)] text-[var(--fg-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.06)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]'
                : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
            }`}
          >
            {Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}
            <span className={hideLabelOnMobile ? 'hidden sm:inline' : ''}>{label}</span>
          </button>
        );
      })}
    </div>
  );
}
