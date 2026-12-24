import React from 'react';

export function PageHeader({
  title,
  description,
  actions,
  className = '',
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col justify-between gap-4 border-b border-[var(--border)] pb-5 sm:flex-row sm:items-end ${className}`}
    >
      <div className="min-w-0">
        <h1 className="font-display text-[22px] font-semibold leading-tight tracking-[-0.025em] text-[var(--fg-primary)]">
          {title}
        </h1>
        {description && (
          <p className="mt-1 text-[13px] text-[var(--fg-secondary)]">{description}</p>
        )}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] ${className}`}
    >
      {children}
    </div>
  );
}

export interface SettingCardProps {
  title: string;
  description?: string;
  footerHint?: React.ReactNode;
  footerAction?: React.ReactNode;
  destructive?: boolean;
  noPadding?: boolean;
  children: React.ReactNode;
}

export function SettingCard({
  title,
  description,
  footerHint,
  footerAction,
  destructive = false,
  noPadding = false,
  children,
}: SettingCardProps) {
  return (
    <section
      className={`overflow-hidden rounded-lg border bg-[var(--bg-surface)] ${
        destructive ? 'border-[var(--danger-border)]' : 'border-[var(--border)]'
      }`}
    >
      <div className={noPadding ? '' : 'p-5'}>
        <div className={noPadding ? 'border-b border-[var(--border)] px-5 py-4' : 'mb-4'}>
          <h2
            className={`font-display text-[15px] font-semibold ${
              destructive ? 'text-[var(--danger)]' : 'text-[var(--fg-primary)]'
            }`}
          >
            {title}
          </h2>
          {description && (
            <p className="mt-1 text-[13px] text-[var(--fg-secondary)]">{description}</p>
          )}
        </div>
        {children}
      </div>
      {(footerHint || footerAction) && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3 text-[12px] ${
            destructive
              ? 'border-[var(--danger-border)] bg-[var(--danger-soft)]'
              : 'border-[var(--border)] bg-[var(--bg-subtle)]'
          }`}
        >
          <div className="text-[var(--fg-secondary)]">{footerHint}</div>
          <div className="shrink-0">{footerAction}</div>
        </div>
      )}
    </section>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className = '',
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] px-6 py-12 text-center ${className}`}
    >
      {Icon && (
        <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-muted)]">
          <Icon className="h-4 w-4" />
        </div>
      )}
      <p className="text-[13px] font-medium text-[var(--fg-primary)]">{title}</p>
      {description && (
        <p className="mt-1 max-w-sm text-[12px] leading-relaxed text-[var(--fg-muted)]">
          {description}
        </p>
      )}
      {action && <div className="mt-4 flex items-center gap-2">{action}</div>}
    </div>
  );
}
