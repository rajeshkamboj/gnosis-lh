import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { ServiceWorker } from '@/components/offline/service-worker';
import { ThemeProvider } from '@/components/theme';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'GnosisLH', template: '%s | GnosisLH' },
  description: 'Gnosis Learning Hub · Smart Tuition Management',
  appleWebApp: { capable: true, title: 'GnosisLH' },
  icons: { apple: '/icons/gnosis-touch.png' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#0B665A' },
    { media: '(prefers-color-scheme: dark)', color: '#10212E' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <ServiceWorker />
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
