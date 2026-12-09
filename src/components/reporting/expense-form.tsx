'use client';
import { useId } from 'react';
import { useOnline, useOnlineSubmission } from '@/components/offline/connection';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { selectClass } from '@/components/registry/styles';
import { changeExpense, type ExpenseOp, type ExpenseState } from '@/lib/reporting/actions';
import { methods } from '@/lib/reporting/model';

function DateField({
  name,
  label,
  today,
  required,
}: {
  name: string;
  label: string;
  today: string;
  required?: boolean;
}) {
  return (
    <label className="grid gap-1 text-sm font-medium">
      {label}
      <Input name={name} type="date" max={today} required={required} />
    </label>
  );
}
function Method({ required }: { required?: boolean }) {
  return (
    <label className="grid gap-1 text-sm font-medium">
      Payment method
      <select name="method" className={selectClass} required={required}>
        <option value="">Choose payment method</option>
        {Object.entries(methods).map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
export function ExpenseForm({
  op,
  token,
  today,
  id,
}: {
  op: ExpenseOp;
  token: string;
  today: string;
  id?: string;
}) {
  const [state, action, pending] = useOnlineSubmission<ExpenseState>(
    changeExpense.bind(null, op),
    {},
  );
  const heading = useId();
  const online = useOnline();
  const title =
    op === 'record' ? 'Record expense' : op === 'pay' ? 'Record payment' : 'Reverse expense';
  return (
    <form action={action} aria-labelledby={heading} className="space-y-3">
      <h3 id={heading} className="font-semibold">
        {title}
      </h3>
      <input name="key" type="hidden" value={token} />
      {id && <input name="id" type="hidden" value={id} />}
      <fieldset className="min-w-0" disabled={pending || state.retry}>
        {op === 'record' ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-medium">
              Category
              <Input name="category" maxLength={80} required />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Description
              <Input name="description" maxLength={180} required />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Amount in INR
              <Input name="amount_paise" inputMode="decimal" required />
            </label>
            <DateField name="incurred_on" label="Incurred date" today={today} required />
            <DateField name="paid_on" label="Payment date (optional)" today={today} />
            <Method />
            <label className="grid gap-1 text-sm font-medium sm:col-span-2">
              Private evidence reference (optional)
              <Input
                name="evidence_ref"
                placeholder="Voucher or internal filing reference"
                maxLength={180}
              />
            </label>
          </div>
        ) : op === 'pay' ? (
          <div className="grid gap-3">
            <DateField name="paid_on" label="Payment date" today={today} required />
            <Method required />
          </div>
        ) : (
          <div className="space-y-3">
            <label className="grid gap-1 text-sm font-medium">
              Reason
              <Input name="reason" maxLength={500} required />
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input name="confirmed" value="true" type="checkbox" required />I confirm the original
              entry was erroneous or the full paid amount was returned.
            </label>
            <p className="text-xs text-muted-foreground">
              The reversal posts on {today}. Earlier periods retain the expense.
            </p>
          </div>
        )}
      </fieldset>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.saved && (
        <p role="status" className="text-sm text-primary">
          Expense update saved.
        </p>
      )}
      {!online && (
        <p role="status" className="text-sm">
          Reconnect to post. Form entries stay in memory in this tab.
        </p>
      )}
      <Button disabled={!online || pending || state.saved}>
        {pending ? 'Saving…' : state.retry ? 'Retry same transaction' : title}
      </Button>
      {op === 'record' && state.saved && (
        <Button type="button" variant="outline" onClick={() => window.location.reload()}>
          Add another expense
        </Button>
      )}
    </form>
  );
}
