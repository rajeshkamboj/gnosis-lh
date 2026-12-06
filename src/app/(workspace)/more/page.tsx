import Link from 'next/link';
import { navigation } from '@/lib/navigation';
import { PageHeading } from '@/components/page-heading';
import { Card } from '@/components/ui/card';
import { requireWorkspace } from '@/lib/auth/session';

export const metadata = { title: 'More' };

export default async function More() {
  await requireWorkspace();
  return (
    <>
      <PageHeading title="More" subtitle="Workspace navigation" />
      <Card className="grid gap-2 sm:grid-cols-2">
        {navigation
          .filter((item) => !('mobile' in item))
          .map(({ path, title, icon: Icon }) => (
            <Link
              className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-semibold hover:bg-muted"
              key={path}
              href={path}
            >
              <Icon size={18} aria-hidden />
              {title}
            </Link>
          ))}
      </Card>
    </>
  );
}
