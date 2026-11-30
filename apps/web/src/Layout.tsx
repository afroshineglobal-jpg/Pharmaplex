import { useState, type ReactNode } from 'react';
import { api } from './api';
import type { SessionUser } from '@pharmaplex/contracts';

const ROLE_LABEL: Record<SessionUser['role'], string> = {
  OWNER: 'Owner', PHARMACIST: 'Pharmacist', STOREKEEPER: 'Storekeeper', CASHIER: 'Cashier', INVESTOR: 'Investor',
};

const NAV = [
  ['', 'Dashboard'],
  ['sales', 'Sales'],
  ['customers', 'Customers'],
  ['codes', 'Discount codes'],
  ['stock', 'Stock'],
  ['shelves', 'Shelves'],
  ['expiring', 'Expiring soon'],
  ['orders', 'Purchase orders'],
  ['reorder', 'Reorder'],
  ['suppliers', 'Suppliers'],
] as const;

const INVESTOR_NAV = ['investor', 'Investor overview'] as const;
/** New admin screens (src/app, src/features) live under #/system. */
const SYSTEM_NAV = ['system/diagnostics', 'System'] as const;
/** The imports preview, staging build only (features/imports-preview). */
const IMPORTS_NAV = import.meta.env.VITE_ADMIN_PREVIEW === 'true' ? [['system/imports', 'Imports (preview)'] as const] : [];
/** What each role sees in the menu. The investor seat only looks. */
const navFor = (role: SessionUser['role']) =>
  role === 'INVESTOR'
    ? [INVESTOR_NAV, ...NAV.filter(([p]) => ['', 'sales', 'stock', 'shelves', 'expiring'].includes(p))]
    : role === 'OWNER' ? [...NAV, ...IMPORTS_NAV, INVESTOR_NAV, SYSTEM_NAV]
      : role === 'STOREKEEPER' ? NAV.filter(([p]) => p !== 'customers' && p !== 'codes')
        : role === 'CASHIER' ? NAV.filter(([p]) => p !== 'codes') : NAV;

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
            {user.role === 'OWNER' && user.tenant.slug === 'demo-pharmacy' && <ResetDemo onDone={onSignOut} />}
            <button onClick={onSignOut} className="rounded-md bg-white/10 px-3 py-1 ring-1 ring-white/30 hover:bg-white/20">Sign out</button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-2 pb-2">
          {user.role !== 'STOREKEEPER' && user.role !== 'INVESTOR' && (
            <a href="#/till" className="whitespace-nowrap rounded-full bg-gradient-to-r from-orange-500 to-amber-400 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:brightness-110">Open till</a>
          )}
          {navFor(user.role).map(([path, label]) => (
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

/** Start the demo again from fresh data, then sign in again. */
function ResetDemo({ onDone }: { onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reset = async () => {
    setBusy(true);
    setError('');
    try {
      await api.resetDemo();
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The reset did not finish');
      setBusy(false);
    }
  };
  return (
    <>
      <button onClick={() => setOpen(true)} className="rounded-md bg-white/10 px-3 py-1 ring-1 ring-white/30 hover:bg-white/20">Reset demo</button>
      {open && (
        <div className="fixed inset-0 z-30 grid place-items-center bg-slate-900/50 p-4 text-slate-900" role="dialog" aria-modal="true" aria-label="Reset demo">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold">Start the demo again?</h2>
            <p className="mt-2 text-sm text-slate-600">
              This deletes everything in Demo Pharmacy Ltd (sales, stock, orders, shifts) and loads fresh demo data with 90 days of sales.
              It takes about half a minute, and everyone using the demo is signed out.
            </p>
            <label className="mt-4 block text-sm font-medium">Type RESET to confirm
              <input autoFocus className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" value={typed} onChange={(e) => setTyped(e.target.value)} />
            </label>
            {error && <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button disabled={busy} onClick={() => { setOpen(false); setTyped(''); }} className="rounded-lg px-4 py-2 text-sm ring-1 ring-slate-300">Cancel</button>
              <button disabled={busy || typed !== 'RESET'} onClick={reset} className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {busy ? 'Resetting…' : 'Reset demo'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
