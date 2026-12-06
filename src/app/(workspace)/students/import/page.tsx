import { Card } from '@/components/ui/card';
import { PageHeading } from '@/components/page-heading';
import { StudentImport } from '@/components/registry/import-form';

export const metadata = { title: 'Import students' };
export default function ImportStudents() {
  return (
    <>
      <PageHeading
        title="Import students"
        subtitle="Preview and confirm a student identity import by student ID."
      />
      <Card>
        <StudentImport />
      </Card>
    </>
  );
}
