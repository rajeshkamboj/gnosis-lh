'use client';

import { startTransition, useActionState, useRef, useState } from 'react';
import { workbookToCsv } from '@/lib/registry/xlsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { reviewImport } from '@/lib/registry/import';
import { columns } from '@/lib/registry/csv';

export function StudentImport() {
  const [state, dispatch, pending] = useActionState(reviewImport, {});
  const selected = useRef<File | null>(null);
  const [converting, setConverting] = useState(false);
  const [fileError, setFileError] = useState('');
  const importAction = async (form: FormData) => {
    setFileError('');
    setConverting(true);
    try {
      const file = selected.current;
      if (file) {
        form.set(
          'file',
          file.name.toLowerCase().endsWith('.xlsx') ? await workbookToCsv(file) : file,
        );
      }
      startTransition(() => dispatch(form));
    } catch (error) {
      setFileError(error instanceof Error ? error.message : 'Could not read this workbook.');
    } finally {
      setConverting(false);
    }
  };
  return (
    <form action={importAction} className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Upload a CSV or XLSX file with up to 100 student identities. Existing enrolments, balances
        and receipts are handled separately. Omit optional columns to keep their existing values, or
        leave a cell blank to clear that field.
      </p>
      <a
        className="text-sm font-semibold text-primary underline"
        download="gnosislh-student-template.csv"
        href={'data:text/csv;charset=utf-8,' + encodeURIComponent(columns.join(',') + '\r\n')}
      >
        Download CSV template
      </a>
      <a
        className="ml-4 text-sm font-semibold text-primary underline"
        href="/templates/students.xlsx"
        download
      >
        Download XLSX template
      </a>
      <label className="block text-sm font-medium">
        Student CSV or XLSX file
        <Input
          type="file"
          name="file"
          accept=".csv,.xlsx"
          disabled={converting || pending}
          onChange={(event) => {
            selected.current = event.target.files?.[0] ?? null;
          }}
          className="mt-1"
        />
      </label>
      {fileError && (
        <p role="alert" className="text-sm text-destructive">
          {fileError}
        </p>
      )}
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.completed && (
        <p role="status" className="text-sm font-semibold text-primary">
          Import saved. {state.created} created, {state.updated} updated.
        </p>
      )}
      {state.rows && (
        <div className="space-y-3">
          <input name="fingerprint" type="hidden" value={state.fingerprint ?? ''} />
          <h2 className="font-bold">Import preview</h2>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {state.rows.map((row) => (
              <li className="space-y-1 p-3 text-sm" key={row.number}>
                <p className="font-semibold">
                  {row.code || 'Missing student ID'} · {row.name || 'Missing name'}
                </p>
                <p className="text-muted-foreground">
                  Row {row.number} · {row.state}
                  {row.message ? ' · ' + row.message : ''}
                </p>
                {(row.state === 'Existing' || row.state === 'Review') && (
                  <label className="inline-flex min-h-11 items-center gap-2">
                    <input type="checkbox" name="approved" value={row.code} />
                    {row.state === 'Existing'
                      ? 'Update this record'
                      : 'Confirm as a separate student'}
                  </label>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <Button
          type="submit"
          name="intent"
          value="preview"
          variant="outline"
          disabled={pending || converting}
        >
          Preview import
        </Button>
        {state.rows && (
          <Button
            type="submit"
            name="intent"
            value="commit"
            disabled={pending || converting || state.rows.some((row) => row.state === 'Invalid')}
          >
            Confirm selected import
          </Button>
        )}
      </div>
    </form>
  );
}
