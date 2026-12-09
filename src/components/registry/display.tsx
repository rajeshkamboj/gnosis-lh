import Link from 'next/link';
import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { EmptyState, StatusPill, type Tone } from '@/components/ui/workspace-states';
import type { Field } from './form';
import { grades, type Student, type Batch } from '@/lib/registry/data';

export function Status({ value }: { value: string }) {
  const tones: Record<string, Tone> = {
    active: 'success',
    published: 'success',
    paid: 'success',
    scheduled: 'info',
    marking: 'info',
    released: 'neutral',
    overdue: 'warning',
    draft: 'warning',
    cancelled: 'neutral',
    reversed: 'danger',
  };
  const label = value.charAt(0).toUpperCase() + value.slice(1).replaceAll('_', ' ');
  return <StatusPill tone={tones[value.toLowerCase()] ?? 'neutral'}>{label}</StatusPill>;
}

export function RegistryTable({
  headers,
  rows,
  empty,
  emptyAction,
}: {
  headers: string[];
  rows: { id: string; cells: ReactNode[] }[];
  empty: string;
  emptyAction?: ReactNode;
}) {
  if (!rows.length) return <EmptyState title={empty} action={emptyAction} />;
  return (
    <Card className="overflow-hidden p-0 sm:p-0">
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead className="bg-inset text-xs text-muted-foreground">
            <tr>
              {headers.map((header) => (
                <th key={header} scope="col" className="px-4 py-3">
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr key={row.id} className="hover:bg-inset">
                {row.cells.map((cell, index) => (
                  <td key={headers[index]} className="px-4 py-3 align-middle">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-border md:hidden">
        {rows.map((row) => (
          <li key={row.id} className="space-y-2 p-4">
            <div className="font-semibold">{row.cells[0]}</div>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              {row.cells.slice(1).map((cell, i) => (
                <div key={headers[i + 1]}>
                  <dt className="text-xs text-muted-foreground">{headers[i + 1]}</dt>
                  <dd>{cell}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function Pagination({
  path,
  page,
  count,
  filters,
}: {
  path: string;
  page: number;
  count: number;
  filters: Record<string, string>;
}) {
  const pages = Math.max(1, Math.ceil(count / 25));
  const url = (to: number) => path + '?' + new URLSearchParams({ ...filters, page: String(to) });
  return (
    <nav aria-label="Page navigation" className="mt-4 flex flex-wrap items-center gap-3 text-sm">
      {page > 1 && (
        <Button asChild variant="outline">
          <Link href={url(page - 1)}>Previous</Link>
        </Button>
      )}
      <p className="text-muted-foreground">
        Page {page} of {pages} · {count} records
      </p>
      {page < pages && (
        <Button asChild variant="outline">
          <Link href={url(page + 1)}>Next</Link>
        </Button>
      )}
    </nav>
  );
}

export const studentFields = (row?: Student): Field[] => [
  ...(!row
    ? [
        {
          name: 'public_code',
          label: 'Student ID',
          help: 'Use a unique ID from your institute register.',
        },
      ]
    : []),
  { name: 'name', label: 'Full name', defaultValue: row?.name },
  { name: 'father_name', label: 'Father’s name', defaultValue: row?.father_name },
  { name: 'birth_date', label: 'Date of birth', type: 'date', defaultValue: row?.birth_date },
  {
    name: 'admission_date',
    label: 'Admission date',
    type: 'date',
    defaultValue: row?.admission_date,
  },
  { name: 'school', label: 'School', defaultValue: row?.school },
  {
    name: 'grade',
    label: 'Grade',
    options: grades,
    defaultValue: row ? String(row.grade) : undefined,
  },
  { name: 'whatsapp', label: 'Primary WhatsApp number', type: 'tel', defaultValue: row?.whatsapp },
  {
    name: 'alternate_phone',
    label: 'Alternate number',
    type: 'tel',
    required: false,
    defaultValue: row?.alternate_phone ?? undefined,
  },
  { name: 'address', label: 'Address', required: false, defaultValue: row?.address ?? undefined },
  { name: 'notes', label: 'Notes', required: false, defaultValue: row?.notes ?? undefined },
];

export const batchFields = (row?: Batch): Field[] => [
  { name: 'name', label: 'Batch name', defaultValue: row?.name },
  { name: 'subject', label: 'Subject', defaultValue: row?.subject },
  {
    name: 'grade',
    label: 'Grade',
    options: grades,
    defaultValue: row ? String(row.grade) : undefined,
  },
  {
    name: 'description',
    label: 'Description',
    required: false,
    defaultValue: row?.description ?? undefined,
  },
  ...(row
    ? []
    : [
        {
          name: 'start_on',
          label: 'First active day',
          type: 'date',
          help: 'The first date this batch can be active.',
        } as const,
        { name: 'monthly_paise', label: 'Monthly fee (₹)' },
      ]),
];

export const changeReason = { name: 'reason', label: 'Reason' } as const;
