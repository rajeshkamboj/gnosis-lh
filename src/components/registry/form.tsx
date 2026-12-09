'use client';

import Link from 'next/link';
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
  group?: string;
  help?: string;
};

export function RegistryForm({
  action,
  fields,
  hidden,
  submit,
  review,
  cancelHref,
}: {
  action: RegistryCommand;
  fields: Field[];
  hidden?: Record<string, string>;
  submit: string;
  review?: string;
  cancelHref?: string;
}) {
  const [state, dispatch, pending] = useActionState<RegistryState, FormData>(
    saveRegistry.bind(null, action),
    {},
  );
  const [values, setValues] = useState<Record<string, string>>({});
  const formId = useId();
  const groups = new Map<string, Field[]>();
  for (const field of fields) {
    const group = field.group ?? '';
    const list = groups.get(group) ?? [];
    list.push(field);
    groups.set(group, list);
  }
  return (
    <form action={dispatch} className="space-y-4">
      {Object.entries(hidden ?? {}).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {[...groups].map(([group, groupFields]) => (
        <fieldset
          key={group}
          className={group ? 'rounded-xl border border-border p-3 sm:p-4' : 'min-w-0'}
        >
          {group && <legend className="px-2 text-sm font-semibold">{group}</legend>}
          <div className="grid gap-4 sm:grid-cols-2">
            {groupFields.map((field) => {
              const id = formId + '-' + field.name;
              const error = state.fields?.[field.name];
              const props = {
                id,
                name: field.name,
                required: field.required ?? true,
                'aria-invalid': !!error,
                'aria-describedby':
                  [field.help && id + '-help', error && id + '-error'].filter(Boolean).join(' ') ||
                  undefined,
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
                        {group && (
                          <span className="ml-2 text-xs font-normal text-muted-foreground">
                            {field.required === false ? 'Optional' : 'Required'}
                          </span>
                        )}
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
                  {field.help && (
                    <p id={id + '-help'} className="mt-1 text-xs text-muted-foreground">
                      {field.help}
                    </p>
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
        </fieldset>
      ))}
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
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : submit}
        </Button>
        {cancelHref && (
          <Button asChild variant="outline">
            <Link href={cancelHref}>Cancel</Link>
          </Button>
        )}
      </div>
    </form>
  );
}
