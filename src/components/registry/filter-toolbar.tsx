import Link from 'next/link';
import { SlidersHorizontal, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';

export function FilterToolbar({
  path,
  chips,
  children,
  advanced,
}: {
  path: string;
  chips: string[];
  children: ReactNode;
  advanced?: ReactNode;
}) {
  return (
    <form action={path} className="space-y-3 rounded-2xl border border-border bg-card p-3 sm:p-4">
      <div className="grid items-end gap-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.7fr)_auto]">
        {children}
        <Button type="submit" variant="outline">
          Apply filters
        </Button>
      </div>
      {advanced && (
        <details className="rounded-lg border border-border bg-inset px-3">
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold">
            <SlidersHorizontal size={16} aria-hidden /> More filters
          </summary>
          <div className="grid gap-3 pb-3 sm:grid-cols-3">{advanced}</div>
        </details>
      )}
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs" aria-label="Active filters">
          {chips.map((chip) => (
            <span
              key={chip}
              className="max-w-full break-words rounded-full bg-brand-surface px-3 py-1.5 font-medium text-primary"
            >
              {chip}
            </span>
          ))}
          <Link
            href={path}
            className="inline-flex min-h-11 items-center gap-1 rounded text-sm font-medium text-muted-foreground hover:text-primary"
          >
            <X size={14} aria-hidden /> Clear filters
          </Link>
        </div>
      )}
    </form>
  );
}
