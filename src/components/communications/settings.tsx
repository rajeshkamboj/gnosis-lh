'use client';

import { useActionState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { selectClass } from '@/components/registry/styles';
import { saveConsent, savePayee } from '@/lib/communications/actions';

export function ConsentForm({
  id,
  phone,
  status,
}: {
  id: string;
  phone: string;
  status?: 'allowed' | 'opted_out';
}) {
  const [state, action, pending] = useActionState<{ error?: string; saved?: boolean }, FormData>(
    saveConsent,
    {},
  );
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="student_id" value={id} />
      <input type="hidden" name="phone" value={phone} />
      <label className="grid gap-1 text-sm font-medium">
        Guardian decision for {phone}
        <select className={selectClass} name="status" required defaultValue={status ?? ''}>
          <option value="">Choose a decision</option>
          <option value="allowed">Opted in</option>
          <option value="opted_out">Opted out</option>
        </select>
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" name="confirm" value="true" required /> I verified the guardian’s
        decision for the number shown.
      </label>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.saved && (
        <p role="status" className="text-sm text-primary">
          Guardian decision recorded.
        </p>
      )}
      <Button disabled={pending}>Record decision</Button>
    </form>
  );
}

export function PayeeForm({ upi, name }: { upi?: string; name?: string }) {
  const [state, action, pending] = useActionState<{ error?: string; saved?: boolean }, FormData>(
    savePayee,
    {},
  );
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm font-medium">
          UPI address
          <Input name="upi" defaultValue={upi ?? ''} maxLength={193} />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Payee name
          <Input name="name" defaultValue={name ?? ''} maxLength={80} />
        </label>
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" name="confirm" value="true" required /> I verified the payee or
        confirm removal of the saved payment QR.
      </label>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.saved && (
        <p role="status" className="text-sm text-primary">
          Payment settings saved.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={pending}>Save verified payee</Button>
        {upi && (
          <Button name="intent" value="clear" disabled={pending} variant="outline">
            Remove payment QR
          </Button>
        )}
      </div>
    </form>
  );
}
