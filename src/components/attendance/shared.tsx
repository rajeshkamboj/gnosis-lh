import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { selectClass } from '@/components/registry/styles';
import type { Choice } from '@/lib/attendance/queries';
import { marks, type Mark } from '@/lib/attendance/model';

export const markColors: Record<Mark, string> = {
  present: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  absent: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200',
  leave: 'bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-200',
};
export function MarkBadge({ status }: { status: Mark | null }) {
  return (
    <span
      className={
        'inline-block rounded-full px-2.5 py-1 text-xs font-semibold ' +
        (status ? markColors[status] : 'bg-muted text-muted-foreground')
      }
    >
      {marks.find((mark) => mark.value === status)?.label ?? 'Unmarked'}
    </span>
  );
}
export function AttendanceUnavailable() {
  return (
    <Card>
      <h2 className="font-bold">Attendance is awaiting the database update</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Apply the Attendance and Calendar migration to open this workspace.
      </p>
    </Card>
  );
}
export function AttendanceNav({ active }: { active: 'register' | 'calendar' | 'reports' }) {
  const links = [
    ['register', '/attendance', 'Register'],
    ['calendar', '/calendar', 'Calendar'],
    ['reports', '/attendance/reports', 'Reports'],
  ];
  return (
    <nav aria-label="Attendance sections" className="flex flex-wrap gap-2">
      {links.map(([key, href, label]) => (
        <Button key={key} asChild variant={active === key ? 'default' : 'outline'}>
          <Link href={href} aria-current={active === key ? 'page' : undefined}>
            {label}
          </Link>
        </Button>
      ))}
    </nav>
  );
}
export function ScopeFilter({
  batches,
  batch,
  date,
  mode,
  requireBatch = false,
  hidden = {},
  submit = 'View',
}: {
  batches: Choice[];
  batch: string | null;
  date: string;
  mode: 'day' | 'month';
  requireBatch?: boolean;
  hidden?: Record<string, string>;
  submit?: string;
}) {
  return (
    <Card>
      <form className="grid items-end gap-3 sm:grid-cols-[2fr_1fr_auto]">
        {Object.entries(hidden).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <div>
          <label htmlFor="attendance-batch" className="block text-sm">
            Batch
          </label>
          <select
            id="attendance-batch"
            className={selectClass + ' mt-1'}
            name="batch"
            defaultValue={batch ?? ''}
            required={requireBatch}
          >
            <option value="">{requireBatch ? 'Choose a batch' : 'All batches'}</option>
            {batches.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="attendance-date" className="block text-sm">
            {mode === 'month' ? 'Month' : 'Date'}
          </label>
          <Input
            id="attendance-date"
            name={mode}
            type={mode === 'month' ? 'month' : 'date'}
            className="mt-1"
            defaultValue={date}
            required
          />
        </div>
        <Button type="submit" variant="outline">
          {submit}
        </Button>
      </form>
    </Card>
  );
}
