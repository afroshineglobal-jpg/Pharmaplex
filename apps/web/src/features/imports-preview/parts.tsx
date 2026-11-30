import { Badge, Button, cn } from '@pharmaplex/ui';
import { Check, RotateCcw, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { STAGES } from './data';
import { importActions } from './store';

export function PreviewNote() {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-100 px-4 py-2 text-sm text-amber-950">
      <p className="flex items-center gap-2">
        <Sparkles className="size-4 shrink-0" aria-hidden />
        <span>
          <strong>Preview.</strong> How import orders will be processed and tracked (phases IMP-1 and IMP-2), with
          sample data. Nothing here changes real stock.
        </span>
      </p>
      <Button
        size="sm"
        variant="ghost"
        className="h-7 text-amber-950 hover:bg-amber-200"
        onClick={() => importActions.reset()}
      >
        <RotateCcw /> Start over
      </Button>
    </div>
  );
}

export function StaffBox({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-amber-400 bg-amber-50 p-4 text-sm text-amber-950">
      <p className="mb-2 font-semibold">{title}</p>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

const STAGE_TONE = [
  'bg-amber-100 text-amber-900',
  'bg-sky-100 text-sky-900',
  'bg-sky-100 text-sky-900',
  'bg-violet-100 text-violet-900',
  'bg-indigo-100 text-indigo-900',
  'bg-orange-100 text-orange-900',
  'bg-teal-100 text-teal-900',
  'bg-emerald-100 text-emerald-900',
];

export function StageBadge({ stage }: { stage: number }) {
  return (
    <Badge variant="secondary" className={cn('whitespace-nowrap', STAGE_TONE[stage])}>
      {STAGES[stage]}
    </Badge>
  );
}

/** The eight stages across the top of an order; done stages are ticked. */
export function StageBar({ stage }: { stage: number }) {
  const done = stage === STAGES.length - 1;
  return (
    <ol className="grid grid-cols-4 gap-2 md:grid-cols-8">
      {STAGES.map((s, i) => {
        const complete = i < stage || done;
        const current = i === stage && !done;
        return (
          <li key={s} className="flex flex-col items-center gap-1 text-center">
            <span
              className={cn(
                'grid size-8 place-items-center rounded-full border text-xs font-semibold',
                complete && 'border-primary bg-primary text-primary-foreground',
                current && 'border-primary bg-accent text-accent-foreground ring-4 ring-accent',
                !complete && !current && 'border-border bg-background text-muted-foreground',
              )}
            >
              {complete ? <Check className="size-4" /> : i + 1}
            </span>
            <span className={cn('text-xs leading-tight', current ? 'font-semibold' : 'text-muted-foreground')}>
              {s}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export const selectClass =
  'h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none';
