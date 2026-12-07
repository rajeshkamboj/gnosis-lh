'use client';

import { useActionState, useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { selectClass } from '@/components/registry/styles';
import { changeExam, type ExamOperation } from '@/lib/exams/actions';
import { displayMarks, statuses, type Exam, type Result } from '@/lib/exams/model';

export function ExamForm({
  operation,
  fields,
  token,
  submit,
  children,
}: {
  operation: ExamOperation;
  fields?: Record<string, string | number>;
  token: string;
  submit: string;
  children?: ReactNode;
}) {
  const [state, dispatch, pending] = useActionState(changeExam.bind(null, operation), {});
  return (
    <form action={dispatch} className="space-y-4">
      <input type="hidden" name="key" value={token} />
      {Object.entries(fields ?? {}).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
      {state.error && (
        <p role="alert" className="rounded-lg bg-muted p-3 text-sm font-medium text-destructive">
          {state.error}
        </p>
      )}
      <Button disabled={pending}>{pending ? 'Saving…' : submit}</Button>
    </form>
  );
}

export function TextField({
  name,
  label,
  initial = '',
  type = 'text',
  required = true,
  maxLength,
  disabled,
}: {
  name: string;
  label: string;
  initial?: string;
  type?: string;
  required?: boolean;
  maxLength?: number;
  disabled?: boolean;
}) {
  const id = useId();
  const [value, setValue] = useState(initial);
  return (
    <div>
      <label className="mb-1.5 block text-sm font-medium" htmlFor={id}>
        {label}
      </label>
      <Input
        id={id}
        name={name}
        type={type}
        value={disabled ? '' : value}
        onChange={(event) => setValue(event.target.value)}
        required={required}
        disabled={disabled}
        maxLength={maxLength}
        inputMode={name.includes('marks') ? 'decimal' : undefined}
      />
      {disabled && <input type="hidden" name={name} value="" />}
    </div>
  );
}

export function ChoiceField({
  name,
  label,
  initial = '',
  options,
  onChange,
}: {
  name: string;
  label: string;
  initial?: string;
  options: { value: string; label: string }[];
  onChange?: (value: string) => void;
}) {
  const id = useId();
  const [value, setValue] = useState(initial);
  return (
    <div>
      <label className="mb-1.5 block text-sm font-medium" htmlFor={id}>
        {label}
      </label>
      <select
        className={selectClass}
        id={id}
        name={name}
        required
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          onChange?.(event.target.value);
        }}
      >
        <option value="" disabled>
          Choose {label.toLowerCase()}
        </option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function SetupFields({
  batches,
  today,
  exam,
  initialBatch,
}: {
  batches: { id: string; name: string }[];
  today: string;
  exam?: Exam;
  initialBatch?: string;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <TextField name="title" label="Exam name" initial={exam?.title} maxLength={120} />
      <TextField name="subject" label="Subject" initial={exam?.subject} maxLength={80} />
      <ChoiceField
        name="batch_id"
        label="Batch"
        options={batches.map((b) => ({ value: b.id, label: b.name }))}
        initial={exam?.batch_id ?? initialBatch}
      />
      <TextField name="exam_on" label="Exam date" type="date" initial={exam?.exam_on ?? today} />
      <TextField
        name="max_marks"
        label="Maximum marks"
        initial={exam ? displayMarks(exam.max_marks) : '50'}
      />
      <TextField
        name="pass_marks"
        label="Pass marks"
        initial={exam ? displayMarks(exam.pass_marks) : '20'}
      />
      <ChoiceField
        name="mode"
        label="Exam mode"
        initial={exam?.mode ?? 'full'}
        options={[
          { value: 'full', label: 'Full batch' },
          { value: 'selected', label: 'Selected students' },
        ]}
      />
      <TextField
        name="description"
        label="Description"
        initial={exam?.description}
        required={false}
        maxLength={1000}
      />
      <p className="text-sm text-muted-foreground sm:col-span-2">
        Grading policy v1 · A ≥ 90%, B ≥ 75%, C ≥ 60%, D ≥ 40%, E below 40%.
      </p>
    </div>
  );
}

export function RosterSelection({
  students,
  full,
}: {
  students: { student_id: string; name: string; public_code: string }[];
  full: boolean;
}) {
  const [selected, setSelected] = useState(
    new Set(full ? students.map((student) => student.student_id) : []),
  );
  return (
    <fieldset className="space-y-2">
      <legend className="font-semibold">Eligible students</legend>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p aria-live="polite">
          {selected.size} of {students.length} selected
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setSelected(new Set(students.map((student) => student.student_id)))}
          >
            Select all
          </Button>
          <Button type="button" variant="outline" onClick={() => setSelected(new Set())}>
            Clear selection
          </Button>
        </div>
      </div>
      <div className="max-h-96 divide-y divide-border overflow-auto rounded-lg border border-border">
        {students.map((student) => (
          <label key={student.student_id} className="flex min-h-11 items-center gap-3 px-3 py-2">
            <input
              type="checkbox"
              name="students"
              value={student.student_id}
              checked={selected.has(student.student_id)}
              onChange={(event) =>
                setSelected((previous) => {
                  const next = new Set(previous);
                  if (event.target.checked) next.add(student.student_id);
                  else next.delete(student.student_id);
                  return next;
                })
              }
            />
            <span>
              {student.name}{' '}
              <span className="text-xs text-muted-foreground">{student.public_code}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function ResultFields({
  result,
  max,
  correction,
}: {
  result?: Result;
  max: number;
  correction: boolean;
}) {
  const [status, setStatus] = useState<string>(result?.status ?? 'evaluated');
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <ChoiceField
        name="status"
        label="Result status"
        initial={status}
        onChange={setStatus}
        options={Object.entries(statuses).map(([value, label]) => ({ value, label }))}
      />
      <TextField
        name="marks"
        label={'Marks out of ' + displayMarks(max)}
        initial={result?.marks == null ? '' : displayMarks(result.marks)}
        required={status === 'evaluated'}
        disabled={status !== 'evaluated'}
      />
      <TextField
        name="remarks"
        label="Teacher remarks"
        maxLength={500}
        required={false}
        initial={result?.remarks}
      />
      {correction && <TextField name="reason" label="Correction reason" maxLength={500} />}
    </div>
  );
}
