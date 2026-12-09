import Link from 'next/link';
import { WorkflowProgress } from '@/components/ui/workflow-progress';
import { PageHeading } from '@/components/page-heading';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ExamForm, SetupFields } from '@/components/exams/forms';
import { examWorkspace, missingExamSchema } from '@/lib/exams/data';
import { param, type SearchParams } from '@/lib/registry/data';

export const metadata = { title: 'Create exam' };

export default async function NewExam({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [{ db, id, batches, today }, params] = await Promise.all([examWorkspace(), searchParams]);
  const { error } = await db.from('exams').select('id').eq('institute_id', id).limit(1);
  const missing = missingExamSchema(error);
  if (error && !missing) throw new Error('Examinations could not be loaded');
  const initial = batches.find((batch) => batch.id === param(params, 'batch'))?.id;
  return (
    <div className="max-w-4xl space-y-4">
      <PageHeading
        title="Create exam"
        subtitle="Start with the batch, date and marking rules."
        actions={
          <Button variant="outline" asChild>
            <Link href="/exams">Back to exams</Link>
          </Button>
        }
      />
      <WorkflowProgress
        steps={['Exam details', 'Participants', 'Enter marks', 'Publish']}
        current={0}
      />
      <Card>
        {missing ? (
          <p>Examinations will be available after the database update.</p>
        ) : batches.length ? (
          <ExamForm
            operation="create"
            token={crypto.randomUUID()}
            submit="Continue to participant selection"
          >
            <SetupFields batches={batches} today={today} initialBatch={initial} />
          </ExamForm>
        ) : (
          <div className="space-y-3">
            <p>Create a batch before scheduling an exam.</p>
            <Button asChild>
              <Link href="/batches/new">Create batch</Link>
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
