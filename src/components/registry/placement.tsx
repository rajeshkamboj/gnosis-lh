import { RegistryForm, type Field } from './form';
import { selectClass } from './styles';
import { changeReason } from './display';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { dateSchema } from '@/lib/registry/validation';
import {
  param,
  rupees,
  type Batch,
  type FeePlan,
  type Enrolment,
  type SearchParams,
} from '@/lib/registry/data';

export function Placement({
  studentId,
  batches,
  plans,
  params,
  today,
  history,
}: {
  studentId: string;
  batches: Batch[];
  plans: FeePlan[];
  params: SearchParams;
  today: string;
  history: Enrolment[];
}) {
  const batchId = param(params, 'destination');
  const joined = dateSchema.safeParse(param(params, 'joining'));
  const batch = batches.find((b) => b.id === batchId);
  const source = history.find((row) => row.id === param(params, 'transfer'));
  const isTransfer = !!source;
  const tomorrow = new Date(Date.parse(today + 'T00:00:00Z') + 86_400_000)
    .toISOString()
    .slice(0, 10);
  const requestedDate = joined.success ? joined.data : isTransfer ? tomorrow : today;
  const selectedPlan =
    batch && plans.find((p) => p.batch_id === batch.id && p.effective_from <= requestedDate);
  const plan =
    selectedPlan &&
    batch &&
    requestedDate >= batch.start_date &&
    (!batch.closing_date || requestedDate <= batch.closing_date)
      ? selectedPlan
      : undefined;
  const details: Field[] = [
    ...(isTransfer
      ? [
          {
            name: 'end_on',
            label: 'Last active day in previous batch',
            type: 'date',
            defaultValue: today,
          } as const,
          changeReason,
          {
            name: 'same_day_confirmed',
            label: 'I confirm both batches are active on a same-day transfer',
            type: 'checkbox',
            required: false,
          } as const,
        ]
      : []),
    { name: 'monthly_paise', label: 'Monthly fee override (₹)', required: false },
    { name: 'override_reason', label: 'Fee override reason', required: false },
  ];
  return (
    <Card className="space-y-4" id="placement">
      <h2 className="font-bold">{isTransfer ? 'Transfer student' : 'Enrol or rejoin'}</h2>
      <form className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
        {source && <input name="transfer" type="hidden" value={source.id} />}
        <label className="text-sm">
          Destination batch
          <select
            className={selectClass + ' mt-1'}
            name="destination"
            defaultValue={batchId}
            required
          >
            <option value="">Choose batch</option>
            {batches
              .filter((b) => b.id !== source?.batch_id)
              .map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
          </select>
        </label>
        <label className="text-sm">
          Joining date
          <Input
            className="mt-1"
            name="joining"
            type="date"
            defaultValue={requestedDate}
            required
          />
        </label>
        <Button type="submit" variant="outline">
          Review placement
        </Button>
      </form>
      {batch && !plan && (
        <p className="text-sm text-destructive">
          This batch has no applicable plan on the requested day.
        </p>
      )}
      {batch && plan && (
        <RegistryForm
          key={batch.id + requestedDate + plan.id + source?.id}
          action={isTransfer ? 'transfer' : 'enrol'}
          hidden={{
            student_id: studentId,
            batch_id: batch.id,
            start_on: requestedDate,
            fee_plan_id: plan.id,
            ...(source ? { id: source.id, revision: String(source.revision) } : {}),
          }}
          fields={details}
          submit={isTransfer ? 'Confirm transfer' : 'Confirm enrolment'}
          review={
            batch.name +
            ' begins ' +
            requestedDate +
            ' at ' +
            rupees(plan.monthly_paise) +
            ' per month before any override. Phase 2 records terms. No invoice is posted.'
          }
        />
      )}
    </Card>
  );
}
