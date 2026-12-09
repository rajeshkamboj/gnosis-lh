import Link from 'next/link';
import type { ReactNode } from 'react';

export function PageHeading({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <nav aria-label="Breadcrumb" className="mb-2 text-xs font-medium text-muted-foreground">
          <Link href="/dashboard" className="rounded-sm">
            Workspace
          </Link>
          <span aria-hidden> / </span>
          <span aria-current="page">{title}</span>
        </nav>
        <h1 className="text-[1.75rem] leading-tight font-semibold tracking-tight sm:text-[2rem]">
          {title}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
