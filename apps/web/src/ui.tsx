import type { ReactNode } from 'react';
import { daysUntil, formatDate } from './format';

export const field =
  'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20';
export const primaryBtn =
  'rounded-md bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60';
export const secondaryBtn = 'rounded-md border border-slate-300 bg-white px-4 py-2 text-sm hover:bg-slate-100';

export function Card({ title, children, actions }: { title?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          {title && <h2 className="font-semibold">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export type Tone = 'red' | 'amber' | 'green' | 'slate' | 'blue' | 'violet' | 'teal';

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  const tones = {
    red: 'bg-red-50 text-red-700 ring-red-200',
    amber: 'bg-amber-50 text-amber-800 ring-amber-200',
    green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    slate: 'bg-slate-100 text-slate-600 ring-slate-200',
    blue: 'bg-sky-50 text-sky-700 ring-sky-200',
    violet: 'bg-violet-50 text-violet-700 ring-violet-200',
    teal: 'bg-teal-50 text-teal-700 ring-teal-200',
  };
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${tones[tone]}`}>{children}</span>;
}

export function ExpiryBadge({ date }: { date: string | null }) {
  if (!date) return <span className="text-slate-400">—</span>;
  const d = daysUntil(date);
  const tone = d <= 0 ? 'red' : d <= 90 ? 'amber' : 'slate';
  const label = d <= 0 ? `Expired ${formatDate(date)}` : d <= 90 ? `${formatDate(date)} · ${d} days` : formatDate(date);
  return <Badge tone={tone}>{label}</Badge>;
}

export function ErrorText({ error }: { error: string | null }) {
  return error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null;
}

export function Loading() {
  return <p className="px-4 py-6 text-sm text-slate-500">Loading…</p>;
}

const STATUS: Record<string, [Tone, string]> = {
  DRAFT: ['slate', 'Draft'],
  SENT: ['blue', 'Sent'],
  PARTLY_RECEIVED: ['amber', 'Partly received'],
  RECEIVED: ['green', 'Received'],
  CANCELLED: ['red', 'Cancelled'],
};

export function StatusBadge({ status }: { status: string }) {
  const [tone, label] = STATUS[status] ?? ['slate', status];
  return <Badge tone={tone}>{label}</Badge>;
}

export function Progress({ percent }: { percent: number }) {
  const color = percent >= 100 ? 'bg-emerald-500' : percent > 0 ? 'bg-amber-400' : 'bg-slate-300';
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100" aria-label={`${percent}% received`}>
      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(percent, 100)}%` }} />
    </div>
  );
}

/** [gradient bar, figure colour] */
const ACCENTS = {
  teal: ['from-teal-500 to-emerald-400', 'text-teal-700'],
  blue: ['from-sky-500 to-indigo-400', 'text-sky-700'],
  violet: ['from-violet-500 to-fuchsia-400', 'text-violet-700'],
  amber: ['from-amber-400 to-orange-400', 'text-amber-700'],
  red: ['from-rose-500 to-red-400', 'text-rose-700'],
} as const;

/** A coloured figure card for dashboards. */
export function Stat({ label, value, hint, href, accent = 'teal' }: {
  label: string; value: ReactNode; hint?: string; href?: string; accent?: keyof typeof ACCENTS;
}) {
  const [gradient, text] = ACCENTS[accent];
  const body = (
    <>
      <div className={`h-1.5 bg-gradient-to-r ${gradient}`} />
      <div className="p-4">
        <div className="text-sm text-slate-500">{label}</div>
        <div className={`mt-1 text-2xl font-bold tracking-tight ${text}`}>{value ?? '…'}</div>
        {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
      </div>
    </>
  );
  const cls = 'block overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm';
  return href ? <a href={href} className={`${cls} transition hover:-translate-y-0.5 hover:shadow-md`}>{body}</a> : <div className={cls}>{body}</div>;
}

export function PageTitle({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2 print:hidden">{actions}</div>}
    </div>
  );
}

/** Where a product is kept: rack and shelf, such as A-2. */
export function ShelfChip({ code }: { code: string }) {
  return (
    <span className="inline-flex items-center gap-0.5 whitespace-nowrap rounded-md bg-indigo-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200" title={`Kept on shelf ${code}`}>
      <span aria-hidden>📍</span>{code}
    </span>
  );
}
