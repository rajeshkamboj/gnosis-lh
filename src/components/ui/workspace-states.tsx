import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'learning';

const tones: Record<Tone, string> = {
  neutral: 'bg-muted text-muted-foreground border-border',
  info: 'bg-info-surface text-info-ink border-info-border',
  success: 'bg-success-surface text-success-ink border-success-border',
  warning: 'bg-warning-surface text-warning-ink border-warning-border',
  danger: 'bg-danger-surface text-danger-ink border-danger-border',
  learning: 'bg-learning-surface text-learning-ink border-learning-border',
};

export function StatusPill({ children, tone = 'neutral' }: { children: ReactNode; tone?: Tone }) {
  return (
    <span
      className={cn(
        'inline-flex w-fit items-center rounded-full border px-2.5 py-1 text-xs font-semibold leading-tight',
        tones[tone],
      )}
    >
      {children}
    </span>
  );
}

export function Notice({
  title,
  children,
  tone = 'info',
}: {
  title: string;
  children: ReactNode;
  tone?: Tone;
}) {
  return (
    <div className={cn('space-y-1.5 rounded-xl border p-4 text-sm', tones[tone])}>
      <p className="font-semibold">{title}</p>
      {children}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed border-border bg-inset p-5">
      <p className="text-sm font-semibold">{title}</p>
      {description && <p className="max-w-prose text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
