import { PageHeading } from '@/components/page-heading';
import { RegistryForm } from '@/components/registry/form';
import { batchFields } from '@/components/registry/display';
import { Card } from '@/components/ui/card';

export const metadata = { title: 'Create batch' };

export default function NewBatch() {
  return (
    <>
      <PageHeading
        title="Create batch"
        subtitle="Set the subject, grade, first active day and initial fee plan."
      />
      <Card className="max-w-4xl">
        <RegistryForm
          action="batch_create"
          fields={batchFields().map((field) => ({
            ...field,
            group: ['start_on', 'monthly_paise'].includes(field.name)
              ? 'Start date and fee plan'
              : 'Batch details',
          }))}
          submit="Save batch"
          cancelHref="/batches"
        />
      </Card>
    </>
  );
}
