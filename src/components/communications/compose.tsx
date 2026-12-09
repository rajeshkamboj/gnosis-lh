'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusPill } from '@/components/ui/workspace-states';
import { WorkflowProgress } from '@/components/ui/workflow-progress';
import { Input } from '@/components/ui/input';
import { selectClass } from '@/components/registry/styles';
import { prepareCommunication, reviewCommunication } from '@/lib/communications/actions';
import {
  labels,
  privateKind,
  type Kind,
  type Message,
  type Recipient,
  type reviewSchema,
} from '@/lib/communications/model';
import type { z } from 'zod';

export type StudentChoice = { id: string; name: string; public_code: string; whatsapp: string };
export type ReceiptChoice = {
  id: string;
  student_id: string;
  receipt_number: string;
  cash_on: string;
};

export function Compose({
  students,
  batches,
  receipts,
  query,
  initialStudent,
}: {
  students: StudentChoice[];
  batches: { id: string; name: string }[];
  receipts: ReceiptChoice[];
  query: string;
  initialStudent?: string;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>('general');
  const [studentSearch, setStudentSearch] = useState(query);
  const [searching, startSearch] = useTransition();
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [selectedStudents, setSelectedStudents] = useState<StudentChoice[]>([]);
  const [selectedStudent, setSelectedStudent] = useState(
    students.find((row) => row.id === initialStudent),
  );
  const [scope, setScope] = useState<Message['audience']['scope']>('student');
  const [student, setStudent] = useState(initialStudent ?? '');
  const [review, setReview] = useState<{
    message: Message;
    review: z.infer<typeof reviewSchema>;
  }>();
  const [created, setCreated] = useState<Record<string, string>>({});
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const sensitive = privateKind(kind);
  const studentOptions =
    selectedStudent && !students.some((row) => row.id === selectedStudent.id)
      ? [selectedStudent, ...students]
      : students;

  function searchStudents() {
    const params = new URLSearchParams(window.location.search);
    const term = studentSearch.trim();
    if (term) params.set('q', term);
    else params.delete('q');
    startSearch(() => router.replace('/communications?' + params, { scroll: false }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const message = {
      kind,
      title: sensitive ? labels[kind] : fields.get('title'),
      body: sensitive ? '' : fields.get('body'),
      audience: {
        scope,
        students:
          scope === 'selected'
            ? selectedStudents.map((row) => row.id)
            : fields.getAll('students').filter(Boolean),
        batch: fields.get('batch') || null,
        source: fields.get('source') || null,
      },
    };
    setError('');
    setReview(undefined);
    setCreated({});
    setTokens({});
    start(async () => {
      const result = await reviewCommunication(message);
      if (result.error) setError(result.error);
      if (result.message && result.review)
        setReview({ message: result.message, review: result.review });
    });
  }

  function prepare(recipient: Recipient) {
    if (!review) return;
    const key = tokens[recipient.student_id] ?? crypto.randomUUID();
    setTokens((previous) => ({ ...previous, [recipient.student_id]: key }));
    setError('');
    start(async () => {
      const result = await prepareCommunication(
        review.message,
        key,
        recipient.student_id,
        recipient.fingerprint,
      );
      if (result.error) setError(result.error);
      if (result.id)
        setCreated((previous) => ({ ...previous, [recipient.student_id]: result.id! }));
    });
  }

  return (
    <div className="space-y-4">
      <WorkflowProgress
        steps={['Compose message', 'Review recipients', 'Prepare handoff']}
        current={Object.keys(created).length ? 2 : review ? 1 : 0}
      />
      <Card className="max-w-5xl">
        <form
          className="space-y-4"
          onSubmit={submit}
          onChange={() => {
            setReview(undefined);
            setError('');
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-medium">
              Template
              <select
                className={selectClass}
                value={kind}
                onChange={(event) => {
                  const next = event.target.value as Kind;
                  setKind(next);
                  if (next === 'receipt' || (next !== 'fee' && scope === 'dues'))
                    setScope('student');
                }}
              >
                {Object.entries(labels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Recipient scope
              <select
                className={selectClass}
                value={scope}
                onChange={(event) => setScope(event.target.value as typeof scope)}
              >
                <option value="student">One student</option>
                {kind !== 'receipt' && (
                  <>
                    <option value="selected">Selected students</option>
                    <option value="batch">Current batch roster</option>
                    <option value="active">All active students</option>
                  </>
                )}
                {kind === 'fee' && <option value="dues">Active students with dues</option>}
              </select>
            </label>
          </div>
          {(scope === 'student' || scope === 'selected') && (
            <div className="rounded-xl border border-border bg-inset p-3">
              <div className="flex flex-wrap items-end gap-2">
                <label className="grid min-w-0 flex-1 gap-1 text-sm font-medium">
                  Find students by name
                  <Input
                    value={studentSearch}
                    maxLength={80}
                    onChange={(event) => setStudentSearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter') return;
                      event.preventDefault();
                      searchStudents();
                    }}
                  />
                </label>
                <Button
                  type="button"
                  variant="outline"
                  onClick={searchStudents}
                  disabled={searching}
                >
                  {searching ? 'Searching…' : 'Find students'}
                </Button>
              </div>
              {query && (
                <p role="status" className="mt-2 text-xs text-muted-foreground">
                  Showing students for “{query}”.
                </p>
              )}
            </div>
          )}
          {scope === 'student' && (
            <label className="grid gap-1 text-sm font-medium">
              Student
              <select
                name="students"
                className={selectClass}
                required
                value={student}
                onChange={(event) => {
                  setStudent(event.target.value);
                  setSelectedStudent(studentOptions.find((row) => row.id === event.target.value));
                }}
              >
                <option value="">Choose a student</option>
                {studentOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.public_code}
                  </option>
                ))}
              </select>
            </label>
          )}
          {scope === 'selected' && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">Select students</legend>
              {selectedStudents.length > 0 && (
                <ul aria-label="Selected students" className="flex flex-wrap gap-2">
                  {selectedStudents.map((row) => (
                    <li key={row.id}>
                      <Button
                        type="button"
                        variant="outline"
                        aria-label={'Remove ' + row.name}
                        onClick={() => {
                          setSelectedStudents((current) =>
                            current.filter((item) => item.id !== row.id),
                          );
                          setReview(undefined);
                        }}
                      >
                        {row.name} ×
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="max-h-64 divide-y divide-border overflow-auto rounded-lg border border-border px-3">
                {studentOptions.map((s) => (
                  <label key={s.id} className="flex min-h-11 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name="students"
                      value={s.id}
                      checked={selectedStudents.some((row) => row.id === s.id)}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setSelectedStudents((current) =>
                          checked
                            ? [...current.filter((row) => row.id !== s.id), s]
                            : current.filter((row) => row.id !== s.id),
                        );
                      }}
                    />{' '}
                    {s.name} · {s.public_code}
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Use student search to narrow the list before selecting.
              </p>
            </fieldset>
          )}
          {scope === 'batch' && (
            <label className="grid gap-1 text-sm font-medium">
              Batch
              <select className={selectClass} required name="batch">
                <option value="">Choose a batch</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {kind === 'receipt' && (
            <label className="grid gap-1 text-sm font-medium">
              Receipt
              <select key={student} name="source" className={selectClass} required>
                <option value="">Choose an uncorrected receipt</option>
                {receipts
                  .filter((r) => r.student_id === student)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.receipt_number} · {r.cash_on}
                    </option>
                  ))}
              </select>
              <span className="text-xs text-muted-foreground">
                Recent receipts appear here. The fee ledger retains full payment history.
              </span>
            </label>
          )}
          {!sensitive && (
            <div className="grid gap-3">
              <label className="grid gap-1 text-sm font-medium">
                Notice title
                <Input
                  name="title"
                  required
                  maxLength={100}
                  value={noticeTitle}
                  onChange={(event) => setNoticeTitle(event.target.value)}
                />
              </label>
              <label className="grid gap-1 text-sm font-medium">
                Notice text
                <textarea
                  className={selectClass + ' min-h-24'}
                  name="body"
                  value={noticeBody}
                  onChange={(event) => setNoticeBody(event.target.value)}
                  required
                  maxLength={500}
                  placeholder={
                    kind === 'general'
                      ? 'Write the notice all selected guardians should see.'
                      : 'Include the relevant batch, local date and instructions.'
                  }
                />
              </label>
              <p className="text-xs text-muted-foreground">
                Everyone selected receives the same notice. Keep private student details out of
                group notices.
              </p>
              {(noticeTitle || noticeBody) && (
                <div
                  className="rounded-xl border border-border bg-inset p-4"
                  aria-label="Message preview"
                >
                  <p className="mb-2 text-xs font-semibold text-muted-foreground">
                    Message preview
                  </p>
                  {noticeTitle && <p className="break-words font-semibold">{noticeTitle}</p>}
                  {noticeBody && (
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm">{noticeBody}</p>
                  )}
                </div>
              )}
            </div>
          )}
          {sensitive && (
            <p className="text-sm text-muted-foreground">
              Private details appear on one card per student. WhatsApp opens with a generic message.
            </p>
          )}
          <Button disabled={pending}>{pending ? 'Checking…' : 'Review recipients'}</Button>
        </form>
      </Card>
      {error && (
        <Card>
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        </Card>
      )}
      {review && (
        <Card className="space-y-3">
          <div>
            <h2 className="font-bold">Recipient review</h2>
            <p className="text-sm text-muted-foreground">
              {review.review.recipients.length} eligible · {review.review.skipped.length} skipped
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <StatusPill tone="success">Consent checked</StatusPill>
              {review.review.skipped.length > 0 && (
                <StatusPill tone="warning">Review skipped recipients</StatusPill>
              )}
            </div>
          </div>
          {review.review.recipients.map((r) => (
            <div
              key={r.student_id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
            >
              <div>
                <p className="font-semibold">{r.members.map((m) => m.name).join(', ')}</p>
                <p className="text-sm text-muted-foreground">{r.phone}</p>
              </div>
              {created[r.student_id] ? (
                <Button asChild variant="outline">
                  <Link href={'/communications/' + created[r.student_id]}>
                    Open prepared message
                  </Link>
                </Button>
              ) : (
                <Button disabled={pending} onClick={() => prepare(r)}>
                  Prepare message
                </Button>
              )}
            </div>
          ))}
          {review.review.skipped.map((r) => (
            <div
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted p-3 text-sm"
            >
              <div>
                <strong>{r.name}</strong>
                <p>{r.reason}</p>
              </div>
              <Link
                className="text-primary underline"
                href={'/communications/consent?student=' + r.id}
              >
                Review consent
              </Link>
            </div>
          ))}
          {!review.review.recipients.length && !review.review.skipped.length && (
            <p className="text-sm">No students match this scope.</p>
          )}
        </Card>
      )}
    </div>
  );
}
