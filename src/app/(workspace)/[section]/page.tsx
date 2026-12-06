import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getSection } from '@/lib/navigation';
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
        <Card>
          <h2 className="mb-4 font-bold">Institute details</h2>
          <dl className="space-y-3 text-sm">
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
