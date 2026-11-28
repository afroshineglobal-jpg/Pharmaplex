import type { ReactNode } from 'react';
import type { SessionUser } from '@pharmaplex/contracts';

const ROLE_LABEL: Record<SessionUser['role'], string> = {
  OWNER: 'Owner', PHARMACIST: 'Pharmacist', STOREKEEPER: 'Storekeeper', CASHIER: 'Cashier',
};

const NAV = [
  ['', 'Dashboard'],
  ['sales', 'Sales'],
  ['stock', 'Stock'],
  ['expiring', 'Expiring soon'],
  ['orders', 'Purchase orders'],
  ['reorder', 'Reorder'],
  ['suppliers', 'Suppliers'],
] as const;

export function Layout({ user, section, onSignOut, children }: { user: SessionUser; section: string; onSignOut: () => void; children: ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="bg-gradient-to-r from-teal-800 via-teal-700 to-emerald-600 text-white shadow print:hidden">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-white/15 text-lg font-black ring-1 ring-white/30" aria-hidden>℞</span>
            <span className="text-lg font-bold tracking-tight">PharmaPlex</span>
            <span className="hidden text-sm text-teal-100 sm:inline">{user.tenant.name}</span>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden text-teal-50 sm:inline">{user.fullName} · {ROLE_LABEL[user.role]}</span>
            <button onClick={onSignOut} className="rounded-md bg-white/10 px-3 py-1 ring-1 ring-white/30 hover:bg-white/20">Sign out</button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-2 pb-2">
          {user.role !== 'STOREKEEPER' && (
            <a href="#/till" className="whitespace-nowrap rounded-full bg-gradient-to-r from-orange-500 to-amber-400 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:brightness-110">Open till</a>
          )}
          {NAV.map(([path, label]) => (
            <a
              key={path}
              href={`#/${path}`}
              className={`whitespace-nowrap rounded-full px-3 py-1.5 text-sm ${section === path ? 'bg-white font-semibold text-teal-800 shadow-sm' : 'text-teal-50 hover:bg-white/15'}`}
            >
              {label}
            </a>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6">{children}</main>
    </div>
  );
}
