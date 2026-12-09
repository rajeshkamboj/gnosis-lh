'use client';

import Link from 'next/link';
import { useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { selectClass } from '@/components/registry/styles';
import { saveFinance, type FinanceResult } from '@/lib/finance/actions';
import { useOnline, useOnlineSubmission } from '@/components/offline/connection';
import type { FinanceOperation } from '@/lib/finance/validation';
import { money } from '@/lib/finance/money';

export type Field = {
  name: string;
  label: string;
  type?: 'text' | 'date' | 'checkbox';
  required?: boolean;
  value?: string;
  options?: { value: string; label: string }[];
};

const format = (amount: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount / 100);

export function FinanceForm({
  operation,
  fields,
  hidden,
  submit,
  allocation,
}: {
  operation: FinanceOperation;
  fields: Field[];
  hidden: Record<string, string>;
  submit: string;
  allocation?: { id: string; number: string; due: number; date: string }[];
}) {
  const [state, run, pending] = useOnlineSubmission<FinanceResult>(
    saveFinance.bind(null, operation),
    {},
  );
  const online = useOnline();
  const [values, setValues] = useState<Record<string, string>>({});
  const id = useId();
  const amount = money.safeParse(values.amount_paise ?? '');
  const selected = values.target_id;
  const cashDate = values.on_day ?? fields.find((field) => field.name === 'on_day')?.value ?? '';
  let remaining = amount.success ? amount.data : 0;
  const preview: { id: string; number: string; applied: number }[] = [];
  for (const invoice of allocation ?? []) {
    if (invoice.date > cashDate || (selected && selected !== invoice.id)) continue;
    const applied = Math.min(remaining, invoice.due);
    if (applied > 0) preview.push({ id: invoice.id, number: invoice.number, applied });
    remaining -= applied;
    if (remaining === 0) break;
  }

  if (state.saved)
    return (
      <div role="status" className="space-y-3 rounded-lg bg-muted p-4 text-sm">
        <p>Confirmed{state.number ? ' � ' + state.number : ''}</p>
        {state.receipt && (
          <Button asChild>
            <Link href={'/fees/receipts/' + state.receipt}>Open receipt</Link>
          </Button>
        )}
        <Button asChild variant="outline">
          <Link href={'/fees?student=' + hidden.student_id}>Back to fee ledger</Link>
        </Button>
      </div>
    );
  return (
    <form action={run} className="space-y-4">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <fieldset className="grid min-w-0 gap-4 sm:grid-cols-2" disabled={pending || state.retry}>
        {fields.map((field) => {
          const uid = id + '-' + field.name;
          const error = state.fields?.[field.name];
          const value = values[field.name] ?? field.value ?? '';
          const change = (next: string) => setValues((old) => ({ ...old, [field.name]: next }));
          const props = {
            id: uid,
            name: field.name,
            required: field.required,
            'aria-invalid': !!error,
            'aria-describedby': error ? uid + '-error' : undefined,
          };
          return field.type === 'checkbox' ? (
            <label key={field.name} className="flex min-h-11 items-center gap-2 text-sm">
              <input
                {...props}
                type="checkbox"
                value="true"
                checked={value === 'true'}
                onChange={(e) => change(e.target.checked ? 'true' : '')}
              />
              {field.label}
            </label>
          ) : (
            <div key={field.name}>
              <label htmlFor={uid} className="mb-1 block text-sm font-medium">
                {field.label}
              </label>
              {field.options ? (
                <select
                  {...props}
                  className={selectClass}
                  value={value}
                  onChange={(e) => change(e.target.value)}
                >
                  {field.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  {...props}
                  type={field.type ?? 'text'}
                  value={value}
                  onChange={(e) => change(e.target.value)}
                />
              )}
              {error && (
                <p id={uid + '-error'} className="mt-1 text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
          );
        })}
      </fieldset>
      {allocation && amount.success && (
        <div className="space-y-2 rounded-lg bg-muted p-3 text-sm">
          <p className="font-semibold">Allocation preview</p>
          {preview.map((item) => (
            <p key={item.id}>
              {item.number} � {format(item.applied)}
            </p>
          ))}
          <p>Unapplied advance � {format(remaining)}</p>
          <p className="text-xs text-muted-foreground">
            The current balances are verified when the payment posts.
          </p>
        </div>
      )}
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {!online && (
        <p role="status" className="text-sm">
          Reconnect to post. Form entries stay in memory in this tab.
        </p>
      )}
      <Button type="submit" disabled={!online || pending}>
        {pending ? 'Confirming.' : state.retry ? 'Retry same transaction' : submit}
      </Button>
    </form>
  );
}
