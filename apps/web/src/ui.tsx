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

export function Badge({ tone, children }: { tone: 'red' | 'amber' | 'green' | 'slate'; children: ReactNode }) {
  const tones = {
    red: 'bg-red-50 text-red-700 ring-red-200',
    amber: 'bg-amber-50 text-amber-800 ring-amber-200',
    green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    slate: 'bg-slate-100 text-slate-600 ring-slate-200',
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
