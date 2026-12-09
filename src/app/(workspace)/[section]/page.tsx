import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getSection } from '@/lib/navigation';
import { ArrowUpRight } from 'lucide-react';
import { ThemeControl } from '@/components/theme';
import { StatusPill } from '@/components/ui/workspace-states';
import { PageHeading } from '@/components/page-heading';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { requireWorkspace } from '@/lib/auth/session';

type Props = { params: Promise<{ section: string }> };

export async function generateMetadata({ params }: Props) {
  const entry = getSection((await params).section);
  return { title: entry?.title ?? 'Page unavailable' };
}

export default async function Section({ params }: Props) {
  const { institute } = await requireWorkspace();
  const item = getSection((await params).section);
  if (!item) notFound();

  if (item.path === '/settings')
    return (
      <>
        <PageHeading title={item.title} subtitle="Institute configuration" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">Institute details</h2>
              <StatusPill>Read only</StatusPill>
            </div>
            <dl className="divide-y divide-border text-sm [&>div]:py-2.5 [&_dd]:font-medium">
              <div>
                <dt className="text-muted-foreground">Institute</dt>
                <dd>{institute.name}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Timezone</dt>
                <dd>{institute.timezone}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Currency</dt>
                <dd>{institute.currency}</dd>
              </div>
            </dl>
          </Card>
          <Card>
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">Appearance</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Use the light, dark or system theme on this device.
                </p>
              </div>
              <ThemeControl label="Change workspace appearance" />
            </div>
          </Card>
          <Card className="lg:col-span-2">
            <h2 className="text-lg font-semibold">Related settings</h2>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              {[
                { label: 'Guardian consent', href: '/communications/consent' },
                { label: 'Payment QR', href: '/communications/payee' },
                {
                  label: 'Offline device and install help',
                  href: '/offline/v1/attendance.html#install',
                },
              ].map(({ label, href }) => (
                <a
                  key={href}
                  href={href}
                  className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm font-semibold text-primary hover:bg-inset"
                >
                  {label}
                  <ArrowUpRight size={16} className="shrink-0" aria-hidden />
                </a>
              ))}
            </div>
          </Card>
        </div>
      </>
    );

  const Icon = item.icon;
  return (
    <>
      <PageHeading title={item.title} subtitle="Module overview" />
      <Card className="grid min-h-64 place-items-center text-center">
        <div>
          <Icon className="mx-auto mb-3 text-primary" aria-hidden />
          <h2 className="font-bold">{item.title} is planned for a later phase</h2>
          <Button asChild variant="outline" className="mt-5">
            <Link href="/dashboard">Back to dashboard</Link>
          </Button>
        </div>
      </Card>
    </>
  );
}
