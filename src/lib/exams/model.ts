import { z } from 'zod';

export const states = {
  draft: 'Draft',
  frozen: 'Roster frozen',
  marking: 'Marks in progress',
  published: 'Published',
} as const;
export const statuses = {
  evaluated: 'Evaluated',
  absent: 'Absent',
  exempted: 'Exempted',
  not_evaluated: 'Not evaluated',
} as const;
export const statusSchema = z.enum(['evaluated', 'absent', 'exempted', 'not_evaluated']);
export const marksSchema = z
  .string()
  .regex(/^\d{1,5}(?:\.\d{1,2})?$/, 'Enter up to two decimal places.')
  .transform((value) => {
    const [whole, fraction = ''] = value.split('.');
    return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  })
  .pipe(z.number().max(1000000, 'Enter at most 10,000 marks.'));
export const displayMarks = (value: number) => (value / 100).toFixed(2).replace(/\.?0+$/, '');

export type Exam = {
  id: string;
  batch_id: string;
  title: string;
  subject: string;
  exam_on: string;
  description: string;
  mode: 'full' | 'selected';
  max_marks: number;
  pass_marks: number;
  state: keyof typeof states;
  grading_version: number;
  revision: number;
  publication: number;
};
export type Participant = { student_id: string; student_name: string; public_code: string };
export const eligibilitySchema = z.object({
  student_id: z.uuid(),
  enrolment_id: z.uuid(),
  name: z.string(),
  public_code: z.string(),
});
export const rosterSchema = z.object({
  eligible: z.array(eligibilitySchema),
  fingerprint: z.string(),
});
export type Result = { status: keyof typeof statuses; marks: number | null; remarks: string };
export type ProgressRow = {
  exam_id: string;
  version: number;
  exam: Pick<
    Exam,
    'title' | 'subject' | 'exam_on' | 'max_marks' | 'pass_marks' | 'grading_version'
  >;
  result: Result & { percentage: number | null; grade: string | null; passed: boolean | null };
};
export type Publication = {
  version: number;
  reason: string | null;
  published_at: string;
  snapshot: {
    exam: ProgressRow['exam'];
    results: (Participant & ProgressRow['result'] & { rank: number | null })[];
    cohort: {
      evaluated: number;
      absent: number;
      exempted: number;
      not_evaluated: number;
      average: number | null;
      highest: number | null;
      lowest: number | null;
    };
  };
};

export function progressAverage(rows: ProgressRow[]) {
  const evaluated = rows.filter(
    ({ result }) => result.status === 'evaluated' && result.marks !== null,
  );
  return {
    count: evaluated.length,
    average: evaluated.length
      ? evaluated.reduce((sum, row) => sum + (row.result.marks! * 100) / row.exam.max_marks, 0) /
        evaluated.length
      : null,
  };
}
