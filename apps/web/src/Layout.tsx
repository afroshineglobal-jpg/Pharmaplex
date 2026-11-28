import type { ReactNode } from 'react';
import type { SessionUser } from '@pharmaplex/contracts';

const ROLE_LABEL: Record<SessionUser['role'], string> = {
  OWNER: 'Owner', PHARMACIST: 'Pharmacist', STOREKEEPER: 'Storekeeper', CASHIER: 'Cashier',
};

const NAV = [
  ['', 'Dashboard'],
  ['stock', 'Stock'],
  ['expiring', 'Expiring soon'],
] as const;

export function Layout({ user, section, onSignOut, children }: { user: SessionUser; section: string; onSignOut: () => void; children: ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div>
            <span className="font-bold text-teal-700">PharmaPlex</span>
            <span className="ml-2 text-sm text-slate-500">{user.tenant.name}</span>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden sm:inline">{user.fullName} · {ROLE_LABEL[user.role]}</span>
            <button onClick={onSignOut} className="rounded-md border border-slate-300 px-3 py-1 hover:bg-slate-100">Sign out</button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-2">
          {NAV.map(([path, label]) => (
            <a
              key={path}
              href={`#/${path}`}
              className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm ${section === path ? 'border-teal-700 font-semibold text-teal-800' : 'border-transparent text-slate-600 hover:text-slate-900'}`}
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
