import type { ReactNode } from 'react';
import Link from 'next/link';
import { Bell, ChevronDown } from 'lucide-react';
import { DeviceSignOut } from './offline/device';
import { Brand } from './brand';
import { MobileNav, SidebarNav } from './shell-nav';
import { ThemeControl } from './theme';

export function WorkspaceShell({
  name,
  institute,
  children,
}: {
  name: string;
  institute: string;
  children: ReactNode;
}) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
  return (
    <>
      <a
        href="#workspace-content"
        className="sr-only z-50 rounded bg-card p-3 focus:not-sr-only focus:fixed focus:top-4 focus:left-4"
      >
        Skip to content
      </a>
      <aside className="fixed inset-y-0 left-0 hidden w-56 flex-col overflow-y-auto bg-[#172b31] px-4 py-6 text-white lg:flex">
        <Link href="/dashboard" className="mb-6 rounded-md px-1 focus-visible:outline-white">
          <Brand />
        </Link>
        <SidebarNav />
        <div className="mt-auto border-t border-white/15 pt-4">
          <p className="truncate text-sm font-semibold">{name}</p>
          <p className="mt-1 text-xs text-[#c7dde2]">Administrator</p>
        </div>
      </aside>
      <div className="min-w-0 lg:ml-56">
        <header className="flex min-h-16 items-center justify-between gap-2 border-b border-border bg-card/95 px-4 lg:px-7">
          <Link href="/dashboard" className="min-w-0 truncate rounded-sm text-sm font-bold">
            {institute}
          </Link>
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <ThemeControl />
            <Link
              href="/notifications"
              prefetch={false}
              aria-label="Notifications"
              className="grid size-11 place-items-center rounded-lg hover:bg-muted"
            >
              <Bell size={18} aria-hidden />
            </Link>
            <details className="relative">
              <summary
                aria-label="Account menu"
                className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg p-1"
              >
                <span className="grid size-8 place-items-center rounded-full bg-muted text-xs font-bold text-primary">
                  {initials}
                </span>
                <span className="hidden max-w-28 truncate text-sm font-semibold sm:inline">
                  {name}
                </span>
                <ChevronDown size={15} aria-hidden />
              </summary>
              <div className="absolute right-0 z-20 mt-2 w-44 rounded-lg border border-border bg-card p-2 shadow-md">
                <p className="px-2 py-1 text-sm text-muted-foreground">Administrator</p>
                <a
                  href="/offline/v1/attendance.html#install"
                  className="flex min-h-11 items-center rounded-md px-2 text-sm font-semibold hover:bg-muted"
                >
                  Install and offline
                </a>
                <DeviceSignOut />
              </div>
            </details>
          </div>
        </header>
        <main
          tabIndex={-1}
          id="workspace-content"
          className="mx-auto max-w-[1440px] px-4 pt-6 pb-[calc(5rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-7 lg:pb-8"
        >
          {children}
        </main>
      </div>
      <MobileNav />
    </>
  );
}
