import React, { useState } from 'react';
import { AlertCircle, Ban, Globe } from 'lucide-react';
import { Member, Priority, StateGroup } from '../types/plane';

export function PlaneLogo({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <Globe
      className={`${className} text-[var(--fg-primary)]`}
      strokeWidth={1.65}
      aria-hidden="true"
    />
  );
}

export function StateIcon({
  group,
  color,
  size = 14,
}: {
  group: StateGroup;
  color: string;
  size?: number;
}) {
  if (group === 'backlog') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        className="shrink-0"
        aria-hidden="true"
      >
        <circle
          cx="8"
          cy="8"
          r="5.5"
          stroke={color}
          strokeWidth="1.4"
          strokeDasharray="2.2 2.2"
        />
      </svg>
    );
  }
  if (group === 'unstarted') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        className="shrink-0"
        aria-hidden="true"
      >
        <circle cx="8" cy="8" r="5.5" stroke={color} strokeWidth="1.5" />
      </svg>
    );
  }
  if (group === 'started') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        className="shrink-0"
        aria-hidden="true"
      >
        <circle cx="8" cy="8" r="5.5" stroke={color} strokeWidth="1.5" />
        <path d="M8 4.4A3.6 3.6 0 0 1 11.6 8H8V4.4Z" fill={color} />
      </svg>
    );
  }
  if (group === 'completed') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        className="shrink-0"
        aria-hidden="true"
      >
        <circle cx="8" cy="8" r="5.75" fill={color} />
        <path
          d="M5.3 8.15L7.15 10L10.8 6.2"
          stroke="#FFFFFF"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className="shrink-0"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="5.5" stroke={color} strokeWidth="1.5" />
      <path
        d="M5.9 5.9L10.1 10.1M10.1 5.9L5.9 10.1"
        stroke={color}
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function PriorityIcon({
  priority,
  size = 13,
}: {
  priority: Priority;
  size?: number;
}) {
  if (priority === 'urgent') {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center text-[var(--danger)]"
        title="Urgent"
        aria-hidden="true"
      >
        <AlertCircle width={size} height={size} strokeWidth={2} />
      </span>
    );
  }
  if (priority === 'none') {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center text-[var(--fg-placeholder)]"
        title="None"
        aria-hidden="true"
      >
        <Ban width={size - 1} height={size - 1} strokeWidth={1.75} />
      </span>
    );
  }

  const activeBars = priority === 'high' ? 3 : priority === 'medium' ? 2 : 1;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 14 14"
      fill="none"
      className="shrink-0"
      aria-hidden="true"
    >
      <rect
        x="1.5"
        y="8"
        width="2.5"
        height="4.5"
        rx="0.6"
        className={
          activeBars >= 1
            ? 'fill-[var(--fg-primary)]'
            : 'fill-[var(--border-strong)]'
        }
      />
      <rect
        x="5.75"
        y="5"
        width="2.5"
        height="7.5"
        rx="0.6"
        className={
          activeBars >= 2
            ? 'fill-[var(--fg-primary)]'
            : 'fill-[var(--border-strong)]'
        }
      />
      <rect
        x="10"
        y="2"
        width="2.5"
        height="10.5"
        rx="0.6"
        className={
          activeBars >= 3
            ? 'fill-[var(--fg-primary)]'
            : 'fill-[var(--border-strong)]'
        }
      />
    </svg>
  );
}

export function MemberAvatar({
  member,
  size = 'sm',
  showRing = false,
  decorative = false,
}: {
  member: Member;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showRing?: boolean;
  decorative?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const dim =
    size === 'xs'
      ? 'h-5 w-5 text-[9px]'
      : size === 'sm'
      ? 'h-6 w-6 text-[10px]'
      : size === 'md'
      ? 'h-7 w-7 text-[11px]'
      : 'h-9 w-9 text-[12px]';

  const ringClass = showRing ? 'ring-2 ring-[var(--bg-surface)]' : '';

  if (!member.avatarUrl || failed) {
    return (
      <span
        title={decorative ? undefined : member.name}
        className={`${dim} ${ringClass} inline-flex shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-subtle)] font-mono font-medium text-[var(--fg-primary)] select-none`}
      >
        {member.initials}
      </span>
    );
  }

  return (
    <img
      src={member.avatarUrl}
      alt={decorative ? '' : member.name}
      aria-hidden={decorative ? true : undefined}
      title={decorative ? undefined : member.name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${dim} ${ringClass} shrink-0 rounded-full object-cover border border-[var(--border)] select-none`}
    />
  );
}

export function AvatarStack({
  members,
  max = 3,
  size = 'xs',
}: {
  members: Member[];
  max?: number;
  size?: 'xs' | 'sm';
}) {
  if (members.length === 0) {
    return <span className="text-[12px] text-[var(--fg-muted)]">Unassigned</span>;
  }
  const visible = members.slice(0, max);
  const extra = members.length - visible.length;
  return (
    <div className="flex items-center -space-x-1.5">
      {visible.map((m) => (
        <MemberAvatar key={m.id} member={m} size={size} showRing />
      ))}
      {extra > 0 && (
        <span
          className={`${
            size === 'xs' ? 'h-5 w-5 text-[9px]' : 'h-6 w-6 text-[10px]'
          } inline-flex shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-subtle)] font-mono font-medium text-[var(--fg-secondary)] ring-2 ring-[var(--bg-surface)] tabular-nums`}
        >
          +{extra}
        </span>
      )}
    </div>
  );
}
