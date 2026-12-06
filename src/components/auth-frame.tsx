import type { ReactNode } from 'react';
import { Brand } from './brand';
import { ThemeControl } from './theme';

export function AuthFrame({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="min-h-dvh lg:grid lg:grid-cols-[0.9fr_1.1fr]">
      <aside className="flex flex-col justify-between gap-10 bg-[#103644] px-6 py-8 text-white sm:px-12 lg:px-16 lg:py-14">
        <Brand />
        <div className="hidden lg:block">
          <p className="mb-3 text-sm font-semibold text-[#9BE4D0]">Smart Tuition Management</p>
          <p className="max-w-md text-5xl font-bold leading-tight">
            Learning. Progress. Excellence.
          </p>
        </div>
        <p className="hidden text-sm text-[#c7dde2] lg:block">Gnosis Learning Hub</p>
      </aside>
      <div className="relative flex items-center justify-center px-6 py-20">
        <div className="absolute top-4 right-4">
          <ThemeControl />
        </div>
        <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
          <p className="mt-3 mb-6 text-sm leading-6 text-muted-foreground">{description}</p>
          {children}
        </div>
      </div>
    </main>
  );
}
