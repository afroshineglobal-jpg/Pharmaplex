import { ApiError } from '@pharmaplex/api-client';
import { Alert, AlertDescription, cn } from '@pharmaplex/ui';
import { Link, useRouterState } from '@tanstack/react-router';
import type { ReactNode } from 'react';

export const selectClass =
  'h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none';

const TABS = [
  { to: '/system/settings', label: 'Company' },
  { to: '/system/locations', label: 'Outlets & warehouses' },
  { to: '/system/tax', label: 'Tax & receipts' },
  { to: '/system/payments', label: 'Payment methods' },
  { to: '/system/categories', label: 'Categories' },
  { to: '/system/online-selling', label: 'Online selling' },
  { to: '/system/integrations', label: 'Integrations' },
  { to: '/system/users', label: 'Users' },
  { to: '/system/roles', label: 'Roles' },
] as const;

/** The heading and tabs shared by the Settings pages. */
export function SettingsHeader({ title, lead, action }: { title: string; lead: string; action?: ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          <p className="text-sm text-muted-foreground">{lead}</p>
        </div>
        {action}
      </div>
      <nav className="flex gap-1 overflow-x-auto border-b border-border" aria-label="Settings">
        {TABS.map((t) => (
          <Link
            key={t.to}
            to={t.to}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm whitespace-nowrap',
              path === t.to
                ? 'border-primary font-semibold text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

/** A failed save, in words: the API's message, or field problems. */
export function SaveError({ error }: { error: unknown }) {
  if (!error) return null;
  const text =
    error instanceof ApiError
      ? error.issues.length > 0
        ? error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
        : error.message
      : 'Could not save. Check the connection and try again.';
  return (
    <Alert variant="destructive">
      <AlertDescription>{text}</AlertDescription>
    </Alert>
  );
}
