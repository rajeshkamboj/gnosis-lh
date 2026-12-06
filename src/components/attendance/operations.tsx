'use client';

import { useActionState } from 'react';
import { useRouter } from 'next/navigation';
import { saveAttendance } from '@/lib/attendance/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function AttendanceOperation({
  op,
  hidden,
  title = false,
  confirmation = false,
  submit,
}: {
  op: 'publish_holiday' | 'withdraw_holiday' | 'reopen';
  hidden: Record<string, string>;
  title?: boolean;
  confirmation?: boolean;
  submit: string;
}) {
  const [state, run, pending] = useActionState(saveAttendance.bind(null, op), {});
  const router = useRouter();
  return (
    <form action={run} className="space-y-3">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {title && (
        <label className="block text-sm font-medium">
          Holiday name
          <Input name="title" className="mt-1" required maxLength={120} />
        </label>
      )}
      <label className="block text-sm font-medium">
        Reason
        <Input name="reason" className="mt-1" required maxLength={500} />
      </label>
      {confirmation && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="confirm" value="true" required /> Cancel the listed registers
          and keep their audit history
        </label>
      )}
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.conflict && (
        <Button type="button" variant="outline" onClick={() => router.refresh()}>
          Refresh preview
        </Button>
      )}
      {state.saved && (
        <p role="status" className="text-sm text-primary">
          Change saved.
        </p>
      )}
      <Button disabled={pending || state.conflict || state.saved} type="submit">
        {pending ? 'Saving…' : submit}
      </Button>
    </form>
  );
}
