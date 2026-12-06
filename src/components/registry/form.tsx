'use client';

import { useActionState, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { saveRegistry, type RegistryState } from '@/lib/registry/actions';
import type { RegistryCommand } from '@/lib/registry/validation';

import { selectClass } from './styles';

export type Option = { value: string; label: string };
export type Field = {
  name: string;
  label: string;
  defaultValue?: string;
  required?: boolean;
  type?: 'date' | 'time' | 'text' | 'tel' | 'checkbox';
  options?: Option[];
};

export function RegistryForm({
  action,
  fields,
  hidden,
  submit,
  review,
}: {
  action: RegistryCommand;
  fields: Field[];
  hidden?: Record<string, string>;
  submit: string;
  review?: string;
}) {
  const [state, dispatch, pending] = useActionState<RegistryState, FormData>(
    saveRegistry.bind(null, action),
    {},
  );
  const [values, setValues] = useState<Record<string, string>>({});
  const formId = useId();
  return (
    <form action={dispatch} className="space-y-4">
      {Object.entries(hidden ?? {}).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((field) => {
          const id = formId + '-' + field.name;
          const error = state.fields?.[field.name];
          const props = {
            id,
            name: field.name,
            required: field.required ?? true,
            'aria-invalid': !!error,
            'aria-describedby': error ? id + '-error' : undefined,
          };
          const value = values[field.name] ?? field.defaultValue ?? '';
          const update = (next: string) =>
            setValues((current) => ({ ...current, [field.name]: next }));
          return (
            <div key={field.name} className="min-w-0">
              {field.type === 'checkbox' ? (
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input
                    {...props}
                    type="checkbox"
                    value="true"
                    checked={value === 'true'}
                    onChange={(event) => update(event.target.checked ? 'true' : '')}
                  />
                  {field.label}
                </label>
              ) : (
                <>
                  <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
                    {field.label}
                  </label>
                  {field.options ? (
                    <select
                      {...props}
                      value={value}
                      onChange={(event) => update(event.target.value)}
                      className={selectClass}
                    >
                      <option value="">Choose an option</option>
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
                      onChange={(event) => update(event.target.value)}
                    />
                  )}
                </>
              )}
              {error && (
                <p id={id + '-error'} className="mt-1 text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {review && <p className="rounded-lg bg-muted p-3 text-sm">{review}</p>}
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.saved && (
        <p role="status" className="text-sm font-semibold text-primary">
          Changes saved.
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? 'Saving…' : submit}
      </Button>
    </form>
  );
}
