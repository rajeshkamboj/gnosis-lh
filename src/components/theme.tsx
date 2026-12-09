'use client';

import { ThemeProvider as Provider, useTheme } from 'next-themes';
import type { ReactNode } from 'react';
import { SunMoon } from 'lucide-react';

export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <Provider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      {children}
    </Provider>
  );
}

export function ThemeControl({ label = 'Change theme' }: { label?: string } = {}) {
  const { theme: currentTheme, setTheme } = useTheme();
  return (
    <details className="relative">
      <summary
        aria-label={label}
        className="grid size-11 cursor-pointer list-none place-items-center rounded-lg hover:bg-muted"
      >
        <SunMoon size={19} aria-hidden />
      </summary>
      <div className="absolute right-0 z-20 mt-2 w-32 rounded-lg border border-border bg-card p-1 shadow-md">
        {(['system', 'light', 'dark'] as const).map((theme) => (
          <button
            key={theme}
            type="button"
            aria-pressed={theme === currentTheme}
            className="min-h-11 w-full rounded-md px-3 text-left capitalize hover:bg-muted"
            onClick={(event) => {
              setTheme(theme);
              event.currentTarget.closest('details')?.removeAttribute('open');
            }}
          >
            {theme}
          </button>
        ))}
      </div>
    </details>
  );
}
