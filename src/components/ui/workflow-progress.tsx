import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export function WorkflowProgress({
  steps,
  current,
  complete = false,
  anchors,
}: {
  steps: string[];
  current: number;
  complete?: boolean;
  anchors?: string[];
}) {
  return (
    <ol aria-label="Workflow steps" className="flex flex-wrap gap-2">
      {steps.map((step, index) => (
        <li
          key={step}
          aria-current={index === current && !complete ? 'step' : undefined}
          className={cn(
            'flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm text-muted-foreground',
            index === current &&
              !complete &&
              'border-info-border bg-info-surface font-semibold text-info-ink',
            (index < current || complete) &&
              'border-success-border bg-success-surface text-success-ink',
          )}
        >
          {index < current || complete ? (
            <>
              <Check size={14} aria-hidden />
              <span className="sr-only">Completed </span>
            </>
          ) : (
            <span aria-hidden className="text-xs tabular-nums">
              {index + 1}
            </span>
          )}
          {anchors?.[index] ? (
            <a href={anchors[index]} className="rounded underline-offset-4 hover:underline">
              {step}
            </a>
          ) : (
            step
          )}
        </li>
      ))}
    </ol>
  );
}
