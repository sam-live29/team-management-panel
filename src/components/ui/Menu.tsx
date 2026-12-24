import React, { useEffect, useRef } from 'react';

export interface PopoverProps {
  open: boolean;
  onClose: () => void;
  anchor: React.ReactNode;
  align?: 'left' | 'right';
  widthClass?: string;
  children: React.ReactNode;
}

export function Popover({
  open,
  onClose,
  anchor,
  align = 'right',
  widthClass = 'w-64',
  children,
}: PopoverProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  return (
    <div ref={containerRef} className="relative inline-flex">
      {anchor}
      {open && (
        <div
          className={`absolute top-full z-40 mt-1.5 ${align === 'right' ? 'right-0' : 'left-0'} ${widthClass} rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] shadow-popover animate-fade-in`}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export interface MenuItemProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  destructive?: boolean;
  icon?: React.ReactNode;
}

export function MenuItem({
  destructive = false,
  icon,
  className = '',
  children,
  type = 'button',
  ...props
}: MenuItemProps) {
  return (
    <button
      type={type}
      role="menuitem"
      className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors disabled:opacity-40 disabled:pointer-events-none ${
        destructive
          ? 'text-[var(--danger)] hover:bg-[var(--danger-soft)]'
          : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
      } ${className}`}
      {...props}
    >
      {icon && <span className="shrink-0 opacity-80">{icon}</span>}
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </button>
  );
}

export function MenuSeparator() {
  return <div className="my-1 border-t border-[var(--border)]" role="separator" />;
}
