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
      <Card>
        <RegistryForm action="student_create" fields={studentFields()} submit="Save student" />
      </Card>
    </>
  );
}
