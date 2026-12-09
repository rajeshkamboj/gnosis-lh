'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Ellipsis } from 'lucide-react';
import { navigation } from '@/lib/navigation';
import { cn } from '@/lib/utils';

const sections = [
  { name: null, paths: ['/dashboard'] },
  { name: 'People', paths: ['/students', '/batches'] },
  { name: 'Teaching', paths: ['/attendance', '/calendar', '/exams'] },
  { name: 'Operations', paths: ['/fees', '/communications', '/reports', '/settings'] },
];

export function SidebarNav() {
  const path = usePathname();
  return (
    <nav aria-label="Workspace" className="mb-6 space-y-3">
      {sections.map(({ name, paths }) => (
        <div key={name ?? 'home'} className="space-y-0.5">
          {name && (
            <p className="px-3 py-1 text-[11px] font-semibold tracking-wider text-[#a6b8bd] uppercase">
              {name}
            </p>
          )}
          {navigation
            .filter((entry) => paths.includes(entry.path))
            .map(({ path: href, title, icon: Icon }) => {
              const active = path === href || path.startsWith(href + '/');
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium text-[#d7e7e9] hover:bg-white/10 focus-visible:outline-white',
                    active && 'bg-[#33534f] text-white hover:bg-[#33534f]',
                  )}
                >
                  <Icon size={18} aria-hidden />
                  {title}
                </Link>
              );
            })}
        </div>
      ))}
    </nav>
  );
}

export function MobileNav() {
  const path = usePathname();
  const active = (href: string) => path === href || path.startsWith(href + '/');
  const entries = navigation.filter((entry) => 'mobile' in entry);
  return (
    <nav
      aria-label="Mobile workspace"
      className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card lg:hidden"
    >
      <div className="mx-auto grid max-w-lg grid-cols-5 px-1">
        {entries.map(({ path: href, mobile, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={active(href) ? 'page' : undefined}
            className={cn(
              'flex min-h-[58px] flex-col items-center justify-center gap-1 rounded-md text-[11px] font-medium text-muted-foreground',
              active(href) && 'bg-brand-surface font-bold text-primary',
            )}
          >
            <Icon size={19} aria-hidden />
            {mobile}
          </Link>
        ))}
        <Link
          href="/more"
          aria-current={path === '/more' ? 'page' : undefined}
          className={cn(
            'flex min-h-[58px] flex-col items-center justify-center gap-1 rounded-md text-[11px] font-medium text-muted-foreground',
            path === '/more' && 'font-bold text-primary',
          )}
        >
          <Ellipsis size={19} aria-hidden />
          More
        </Link>
      </div>
    </nav>
  );
}
