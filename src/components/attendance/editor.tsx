'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { saveAttendance } from '@/lib/attendance/actions';
import { bulkPresent, coverage, marks, type Mark, type Register } from '@/lib/attendance/model';
import { useOnline } from '@/components/offline/connection';
import { StatusPill } from '@/components/ui/workspace-states';
import { workspaceDate } from '@/lib/workspace-date';
import { useAttendanceDrafts } from './drafts';
import { MarkBadge, markColors } from './shared';

export function AttendanceEditor({
  register,
  day,
  requestKey,
}: {
  register: Register;
  day: string;
  requestKey: string;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const online = useOnline();
  const [state, run, pending] = useActionState(saveAttendance.bind(null, 'save'), {});
  const drafts = useAttendanceDrafts();
  const draftKey = [register.batch_id, day, register.revision, register.roster_key].join(':');
  const [initialDraft] = useState(() => drafts?.get(draftKey));
  const [local, setLocal] = useState<Record<string, Mark | null>>(
    () =>
      initialDraft?.marks ??
      Object.fromEntries(register.roster.map((row) => [row.student_id, row.status])),
  );
  const [review, setReview] = useState(false);
  const [reason, setReason] = useState(initialDraft?.reason ?? '');
  // A retry after returning to this register must reuse the same mutation key.
  const originalRequestKey = initialDraft?.requestKey ?? requestKey;
  const rows = register.roster.map((row) => ({
    ...row,
    status: local[row.student_id] ?? null,
    previous: row.status,
  }));
  const counts = coverage(rows);
  const changed = rows.flatMap((row) =>
    row.status === row.previous
      ? []
      : [{ student_id: row.student_id, enrolment_id: row.enrolment_id, status: row.status }],
  );
  const overwriteCount = rows.filter((row) => row.status && row.status !== 'present').length;
  const hasUnsavedMarks = changed.length > 0 && !state.saved;
  useEffect(() => {
    if (hasUnsavedMarks) {
      drafts?.set(draftKey, { marks: local, reason, requestKey: originalRequestKey });
    } else {
      drafts?.delete(draftKey);
    }
  }, [draftKey, drafts, hasUnsavedMarks, local, originalRequestKey, reason]);
  useEffect(() => {
    if (!hasUnsavedMarks) return;

    function warnBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
    }
    function confirmNavigation(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      if (!link || link.target === '_blank' || link.hasAttribute('download')) return;
      const target = new URL(link.href, location.href);
      if (
        target.origin !== location.origin ||
        (target.pathname === location.pathname && target.search === location.search)
      )
        return;
      if (window.confirm('Leave this register and discard unsaved marks?')) {
        drafts?.delete(draftKey);
        window.removeEventListener('beforeunload', warnBeforeUnload);
      } else {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    function confirmScopeChange(event: SubmitEvent) {
      if (event.target === form.current) return;
      if (window.confirm('Leave this register and discard unsaved marks?')) {
        drafts?.delete(draftKey);
        window.removeEventListener('beforeunload', warnBeforeUnload);
      } else {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener('beforeunload', warnBeforeUnload);
    document.addEventListener('click', confirmNavigation, true);
    document.addEventListener('submit', confirmScopeChange, true);
    return () => {
      window.removeEventListener('beforeunload', warnBeforeUnload);
      document.removeEventListener('click', confirmNavigation, true);
      document.removeEventListener('submit', confirmScopeChange, true);
    };
  }, [draftKey, drafts, hasUnsavedMarks]);

  return (
    <form
      ref={form}
      action={run}
      onSubmit={(event) => {
        if (!navigator.onLine) event.preventDefault();
      }}
      className="space-y-4"
    >
      {Object.entries({
        key: originalRequestKey,
        batch_id: register.batch_id,
        day,
        revision: String(register.revision),
        roster_key: register.roster_key,
        marks: JSON.stringify(changed),
      }).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold">{register.batch_name}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {workspaceDate(day)}
              {register.starts ? ' · ' + register.starts.slice(0, 5) : ''}
              {' · ' + counts.marked + ' / ' + counts.eligible + ' marked'}
            </p>
          </div>
          {register.revision > 0 && (
            <StatusPill tone="success">Saved · revision {register.revision}</StatusPill>
          )}
        </div>
        <div className="flex flex-wrap gap-2" aria-label="Attendance totals">
          <StatusPill tone="success">{counts.present} present</StatusPill>
          <StatusPill tone="danger">{counts.absent} absent</StatusPill>
          <StatusPill tone="warning">{counts.leave} leave</StatusPill>
          <StatusPill>{counts.unmarked} unmarked</StatusPill>
        </div>
        <div className="flex flex-wrap gap-2" aria-label="Bulk actions">
          <Button
            type="button"
            variant="outline"
            disabled={!counts.unmarked || pending}
            onClick={() => setLocal((value) => bulkPresent(value, false))}
          >
            Mark unmarked present
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={!overwriteCount || pending}
            onClick={() => setReview((value) => !value)}
            aria-expanded={review}
            aria-controls="attendance-overwrite"
          >
            Review replacing marks
          </Button>
        </div>
        {review && (
          <div id="attendance-overwrite" className="rounded-lg border border-border bg-muted p-3">
            <p className="mb-2 text-sm">
              This will change {overwriteCount} existing absence or leave marks to Present.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setLocal((value) => bulkPresent(value, true));
                setReview(false);
              }}
            >
              Set everyone present
            </Button>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          P Present · A Absent · L Leave · Clear removes a mark.
        </p>
      </Card>
      {rows.length === 0 ? (
        <Card>No students are eligible for this class date.</Card>
      ) : (
        <Card className="p-0 sm:p-0">
          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li
                key={row.student_id}
                className="grid gap-2 px-3 py-3 min-[470px]:grid-cols-[minmax(0,1fr)_auto] min-[470px]:items-center sm:px-4"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="break-words text-sm">{row.name}</strong>
                    <MarkBadge status={row.status} />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{row.public_code}</p>
                </div>
                <div
                  className="flex flex-wrap items-center gap-1.5"
                  role="group"
                  aria-label={'Mark ' + row.name}
                >
                  {marks.map((mark) => (
                    <button
                      key={mark.value}
                      type="button"
                      disabled={pending}
                      aria-label={mark.label + ' for ' + row.name}
                      aria-pressed={row.status === mark.value}
                      className={
                        'inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border px-2 text-sm font-bold ' +
                        (row.status === mark.value
                          ? markColors[mark.value] + ' ring-1 ring-current'
                          : 'bg-card')
                      }
                      onClick={() =>
                        setLocal((value) => ({ ...value, [row.student_id]: mark.value }))
                      }
                    >
                      <span className="sm:hidden" aria-hidden>
                        {mark.short}
                      </span>
                      <span className="hidden sm:block" aria-hidden>
                        {mark.label}
                      </span>
                    </button>
                  ))}
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={'Clear mark for ' + row.name}
                    disabled={!row.status || pending}
                    onClick={() => setLocal((value) => ({ ...value, [row.student_id]: null }))}
                  >
                    Clear
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {register.revision > 0 && changed.length > 0 && (
        <Card>
          <label htmlFor="attendance-edit-reason" className="mb-1 block text-sm font-semibold">
            Reason for editing
          </label>
          <Input
            id="attendance-edit-reason"
            name="reason"
            required
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </Card>
      )}
      <div className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] z-10 space-y-2 rounded-xl border border-border bg-card p-3 shadow-sm lg:bottom-4">
        {state.error && (
          <p role="alert" className="text-sm text-destructive">
            {state.error}
          </p>
        )}
        {state.conflict && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (window.confirm('Reload the saved register and discard unsaved marks?')) {
                drafts?.delete(draftKey);
                router.refresh();
              }
            }}
          >
            Reload current register
          </Button>
        )}
        {state.saved && (
          <p role="status" className="text-sm font-semibold text-primary">
            Saved {state.marked} of {state.eligible} eligible marks.
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p aria-live="polite" className="text-sm text-muted-foreground">
            {changed.length ? changed.length + ' unsaved change(s)' : 'No changes to save'}
          </p>
          {!online && (
            <p className="text-sm">
              Use Offline attendance to queue marks for a downloaded register.
            </p>
          )}
          <Button type="submit" disabled={!online || !changed.length || pending || state.conflict}>
            {pending ? 'Saving…' : 'Save register'}
          </Button>
        </div>
      </div>
    </form>
  );
}
