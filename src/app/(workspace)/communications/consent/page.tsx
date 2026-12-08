import Link from 'next/link';
import { PageHeading } from '@/components/page-heading';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RegistryTable } from '@/components/registry/display';
import { ConsentForm } from '@/components/communications/settings';
import { missingCommunications, studentChoices } from '@/lib/communications/data';
import { param, registry, type SearchParams } from '@/lib/registry/data';
import { uuid } from '@/lib/attendance/queries';

export const metadata = { title: 'Guardian consent' };

export default async function Consent({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [ctx, search] = await Promise.all([registry(), searchParams]);
  const selected = uuid(param(search, 'student'));
  const query = param(search, 'q').trim().slice(0, 80);
  const [students, decision] = await Promise.all([
    studentChoices(ctx, query, selected),
    selected
      ? ctx.db
          .from('communication_consents')
          .select('phone,status')
          .eq('institute_id', ctx.id)
          .eq('student_id', selected)
          .limit(1)
          .overrideTypes<{ phone: string; status: 'allowed' | 'opted_out' }[], { merge: false }>()
      : null,
  ]);
  const missing = missingCommunications(decision?.error);
  if (students.error || (decision?.error && !missing))
    throw new Error('Guardian consent could not be loaded');
  const row = selected ? students.data?.[0] : undefined;
  const current = decision?.data?.[0];
  const status = current?.phone === row?.whatsapp ? current?.status : undefined;
  return (
    <div className="space-y-4">
      <PageHeading
        title="Guardian consent"
        subtitle="Record a guardian’s decision for their current WhatsApp number."
        actions={
          <Button asChild variant="outline">
            <Link href="/communications">Communication</Link>
          </Button>
        }
      />
      {missing ? (
        <Card>Communication will be available after the database update.</Card>
      ) : row ? (
        <Card className="max-w-xl space-y-3">
          <h2 className="font-bold">{row.name}</h2>
          <p className="text-sm text-muted-foreground">
            {status === 'allowed'
              ? 'Opted in'
              : status === 'opted_out'
                ? 'Opted out'
                : 'Consent unconfirmed for this number'}
          </p>
          <ConsentForm id={row.id} phone={row.whatsapp} status={status} />
          <Link
            href={'/communications?student=' + row.id}
            className="inline-block text-sm text-primary underline"
          >
            Compose for this student
          </Link>
        </Card>
      ) : (
        <>
          <Card>
            <form className="flex flex-wrap items-end gap-3">
              <label className="grid min-w-52 flex-1 gap-1 text-sm font-medium">
                Student name
                <Input name="q" maxLength={80} defaultValue={query} />
              </label>
              <Button variant="outline">Search students</Button>
            </form>
          </Card>
          <RegistryTable
            headers={['Student', 'Code', 'Action']}
            empty="No students match this search."
            rows={(students.data ?? []).map((s) => ({
              id: s.id,
              cells: [
                s.name,
                s.public_code,
                <Link
                  className="font-medium text-primary underline"
                  key="consent"
                  href={'/communications/consent?student=' + s.id}
                >
                  Review consent
                </Link>,
              ],
            }))}
          />
        </>
      )}
    </div>
  );
}
