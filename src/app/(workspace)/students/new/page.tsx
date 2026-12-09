import { PageHeading } from '@/components/page-heading';
import { RegistryForm } from '@/components/registry/form';
import { studentFields } from '@/components/registry/display';
import { Card } from '@/components/ui/card';

export const metadata = { title: 'Add student' };

export default function NewStudent() {
  return (
    <>
      <PageHeading
        title="Add student"
        subtitle="Create a student record before adding batch enrolments."
      />
      <Card className="max-w-4xl">
        <RegistryForm
          action="student_create"
          fields={studentFields().map((field) => ({
            ...field,
            group: ['father_name', 'whatsapp', 'alternate_phone'].includes(field.name)
              ? 'Guardian and contact'
              : ['notes', 'address'].includes(field.name)
                ? 'Optional information'
                : 'Student details',
          }))}
          submit="Save student"
          cancelHref="/students"
        />
      </Card>
    </>
  );
}
