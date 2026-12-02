import { useEffect, useState } from 'react';
import type { CustomerDetailDto, CustomerDto, LoyaltySettingsDto, SessionUser } from '@pharmaplex/contracts';
import { displayPhone, normalisePhone } from '@pharmaplex/domain';
import { api } from './api';
import { formatDateTime, naira, packs, sym } from './format';
import { go } from './router';
import { BypassNote, CustomerSummary, PrescriptionList } from './TillCustomer';
import { Badge, Card, ErrorText, field, Loading, PageTitle, primaryBtn, secondaryBtn } from './ui';

const KIND: Record<'EARN' | 'REDEEM' | 'ADJUST', [string, 'green' | 'violet' | 'amber']> = {
  EARN: ['Earned', 'green'], REDEEM: ['Spent', 'violet'], ADJUST: ['Adjusted', 'amber'],
};

export function CustomersPage({ user }: { user: SessionUser }) {
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<CustomerDto[] | null>(null);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => api.customers(search || undefined).then(setRows).catch(() => setRows([])), 250);
    return () => clearTimeout(t);
  }, [search]);

  return (
    <>
      <PageTitle
        title="Customers"
        subtitle="Known by phone number at every branch, with their purchases, prescriptions and points"
        actions={<button className={primaryBtn} onClick={() => setAdding(true)}>Add customer</button>}
      />
      {adding && <AddCustomer onDone={(c) => { setAdding(false); if (c) go(`/customers/${c.id}`); }} />}
      <input className={field} placeholder="Search by phone number or name" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search customers" />
      <Card title={rows ? `${rows.length} ${rows.length === 1 ? 'customer' : 'customers'}${rows.length === 100 ? ' (first 100)' : ''}` : undefined}>
        {!rows ? <Loading /> : (
          <ul className="divide-y divide-slate-100">
            {rows.map((c) => (
              <li key={c.id}>
                <button onClick={() => go(`/customers/${c.id}`)} className="grid w-full grid-cols-[1fr_auto] gap-x-3 px-4 py-3 text-left text-sm hover:bg-slate-50">
                  <span className="font-medium">{c.fullName}</span>
                  <span className="font-semibold text-teal-800">{c.pointsBalance.toLocaleString()} pts</span>
                  <span className="text-xs text-slate-500">{displayPhone(c.phone)} · {c.visits} {c.visits === 1 ? 'visit' : 'visits'}{c.lastVisit ? ` · last ${formatDateTime(c.lastVisit)}` : ''}</span>
                  <span className="text-right text-xs text-slate-500">{naira(c.spentKobo)}</span>
                </button>
              </li>
            ))}
            {rows.length === 0 && <li className="px-4 py-6 text-sm text-slate-500">No customers match.</li>}
          </ul>
        )}
      </Card>
      {user.role === 'OWNER' && <LoyaltySettings />}
    </>
  );
}

function AddCustomer({ onDone }: { onDone: (c: CustomerDto | null) => void }) {
  const [phone, setPhone] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const p = normalisePhone(phone);
    if (!p) return setError('Write the number like 0803 123 4567');
    try {
      onDone(await api.createCustomer({ phone: p, fullName, email }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add the customer');
    }
  };
  return (
    <Card title="New customer">
      <div className="grid gap-3 p-4 sm:grid-cols-3">
        <label className="text-sm font-medium">Phone<input className={field} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0803 123 4567" /></label>
        <label className="text-sm font-medium">Full name<input className={field} value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} /></label>
        <label className="text-sm font-medium">Email (optional)<input className={field} type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <div className="flex gap-2 sm:col-span-3">
          <button className={primaryBtn} onClick={save}>Save</button>
          <button className={secondaryBtn} onClick={() => onDone(null)}>Cancel</button>
          <ErrorText error={error} />
        </div>
      </div>
    </Card>
  );
}

function LoyaltySettings() {
  const [s, setS] = useState<LoyaltySettingsDto | null>(null);
  const [saved, setSaved] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.loyaltySettings().then(setS).catch(() => setS(null)); }, []);
  if (!s) return null;
  const naira2 = (k: string) => (Number(k) / 100).toString();
  const toKobo = (n: string) => String(Math.round(Number(n || '0') * 100));
  const save = async () => {
    setError(null);
    try { setS(await api.saveLoyaltySettings(s)); setSaved('Saved'); setTimeout(() => setSaved(''), 2000); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save'); }
  };
  return (
    <Card title="Loyalty rules">
      <div className="grid gap-3 p-4 sm:grid-cols-3">
        <label className="text-sm font-medium">One point for every ({sym()})
          <input className={field} inputMode="decimal" value={naira2(s.earnEveryKobo)} onChange={(e) => setS({ ...s, earnEveryKobo: toKobo(e.target.value) })} />
        </label>
        <label className="text-sm font-medium">One point is worth ({sym()})
          <input className={field} inputMode="decimal" value={naira2(s.pointValueKobo)} onChange={(e) => setS({ ...s, pointValueKobo: toKobo(e.target.value) })} />
        </label>
        <label className="text-sm font-medium">Fewest points to spend at once
          <input className={field} inputMode="numeric" value={s.minRedeemPoints} onChange={(e) => setS({ ...s, minRedeemPoints: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
        </label>
        <label className="flex items-center gap-2 text-sm sm:col-span-3">
          <input type="checkbox" checked={s.prescriptionItemsEligible} onChange={(e) => setS({ ...s, prescriptionItemsEligible: e.target.checked })} />
          Prescription-only items earn points and take discount codes and points
        </label>
        <div className="flex items-center gap-3 sm:col-span-3">
          <button className={primaryBtn} onClick={save}>Save rules</button>
          {saved && <span className="text-sm text-emerald-700">{saved}</span>}
          <ErrorText error={error} />
        </div>
      </div>
    </Card>
  );
}

export function CustomerPage({ user, customerId }: { user: SessionUser; customerId: string }) {
  const [c, setC] = useState<CustomerDetailDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api.customer(customerId).then(setC).catch((e) => setError(e instanceof Error ? e.message : 'Could not load the customer'));
  useEffect(() => { load(); }, [customerId]);
  if (error) return <ErrorText error={error} />;
  if (!c) return <Loading />;
  return (
    <>
      <div><a href="#/customers" className="text-sm text-teal-700">← Customers</a></div>
      <PageTitle
        title={c.fullName}
        subtitle={`${displayPhone(c.phone)}${c.email ? ` · ${c.email}` : ''} · customer since ${formatDateTime(c.createdAt)}${c.firstLocationName ? ` at ${c.firstLocationName}` : ''}`}
      />
      <CustomerSummary c={c} />
      {(user.role === 'OWNER' || user.role === 'PHARMACIST') && <EditCustomer c={c} onSaved={load} />}
      <Card title="Purchases">
        {c.sales.length === 0 ? <p className="px-4 py-6 text-sm text-slate-500">No purchases yet.</p> : (
          <ul className="divide-y divide-slate-100">
            {c.sales.map((s) => (
              <li key={s.id}>
                <button onClick={() => go(`/sales/${s.id}`)} className="w-full px-4 py-3 text-left text-sm hover:bg-slate-50">
                  <div className="flex justify-between gap-3">
                    <span className="font-medium">{s.number} <span className="font-normal text-slate-500">· {s.locationName} · {formatDateTime(s.soldAt)}</span></span>
                    <span className="font-semibold">{naira(s.totalKobo)}</span>
                  </div>
                  <div className="text-xs text-slate-500">{s.lines.map((l) => `${l.productName} (${packs(l.quantity, l.packSize, l.unitName)}${l.batchNumber ? `, ${l.batchNumber}` : ''})${l.prescriptionOnly ? ' ℞' : ''}`).join(' · ')}</div>
                  {s.lines.some((l) => l.prescriptionBypassed) && <BypassNote lines={s.lines} cashier={s.cashierName} />}
                  <div className="mt-1 flex flex-wrap gap-1">
                    {s.discountCode && <Badge tone="violet">{s.discountCode} −{naira(s.discountKobo)}</Badge>}
                    {s.pointsRedeemed > 0 && <Badge tone="teal">{s.pointsRedeemed} points spent</Badge>}
                    {s.pointsEarned > 0 && <Badge tone="green">+{s.pointsEarned} points</Badge>}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card><div className="p-4"><PrescriptionList items={c.prescriptions} canView={user.role === 'OWNER' || user.role === 'PHARMACIST' || user.role === 'CASHIER'} /></div></Card>
      <Card title="Points">
        {user.role === 'OWNER' && <AdjustPoints customerId={c.id} onDone={load} />}
        <ul className="divide-y divide-slate-100">
          {c.points.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <div>
                <Badge tone={KIND[p.kind][1]}>{KIND[p.kind][0]}</Badge>{' '}
                {p.saleId ? <a href={`#/sales/${p.saleId}`} className="text-teal-700 hover:underline">{p.note}</a> : p.note}
                <div className="text-xs text-slate-500">{formatDateTime(p.at)} · {p.byName}</div>
              </div>
              <span className={`font-semibold tabular-nums ${p.points < 0 ? 'text-violet-700' : 'text-emerald-700'}`}>{p.points > 0 ? '+' : ''}{p.points.toLocaleString()}</span>
            </li>
          ))}
          {c.points.length === 0 && <li className="px-4 py-6 text-sm text-slate-500">No points yet.</li>}
        </ul>
      </Card>
    </>
  );
}

function EditCustomer({ c, onSaved }: { c: CustomerDetailDto; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState(c.fullName);
  const [email, setEmail] = useState(c.email ?? '');
  const [error, setError] = useState<string | null>(null);
  if (!open) return <div><button className={secondaryBtn} onClick={() => setOpen(true)}>Edit name or email</button></div>;
  const save = async () => {
    try { await api.updateCustomer(c.id, { fullName, email }); setOpen(false); onSaved(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save'); }
  };
  return (
    <Card>
      <div className="grid gap-3 p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="text-sm font-medium">Full name<input className={field} value={fullName} onChange={(e) => setFullName(e.target.value)} /></label>
        <label className="text-sm font-medium">Email<input className={field} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <div className="flex gap-2"><button className={primaryBtn} onClick={save}>Save</button><button className={secondaryBtn} onClick={() => setOpen(false)}>Cancel</button></div>
        <ErrorText error={error} />
      </div>
    </Card>
  );
}

function AdjustPoints({ customerId, onDone }: { customerId: string; onDone: () => void }) {
  const [points, setPoints] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    const n = Math.trunc(Number(points));
    if (!n) return setError('Enter the points to add, or a minus number to take off');
    try { await api.adjustPoints(customerId, { points: n, note }); setPoints(''); setNote(''); onDone(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not adjust'); }
  };
  return (
    <div className="grid gap-2 border-b border-slate-100 p-4 sm:grid-cols-[8rem_1fr_auto] sm:items-end">
      <label className="text-sm font-medium">Points<input className={field} inputMode="numeric" value={points} onChange={(e) => setPoints(e.target.value)} placeholder="+200 or -50" /></label>
      <label className="text-sm font-medium">Reason<input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example, goodwill after a late delivery" maxLength={200} /></label>
      <button className={primaryBtn} onClick={save}>Adjust</button>
      <ErrorText error={error} />
    </div>
  );
}
