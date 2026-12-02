import { useEffect, useState, type FormEvent } from 'react';
import type { SessionUser, SupplierDto } from '@pharmaplex/contracts';
import { api, ApiError } from './api';
import { permissionsOf } from './layout/nav';
import { RatingFacts, Stars, useScorecards } from './supplierRating';
import { Badge, Card, ErrorText, field, Loading, PageTitle, primaryBtn, secondaryBtn } from './ui';

const RING = ['from-teal-500 to-emerald-400', 'from-sky-500 to-indigo-400', 'from-violet-500 to-fuchsia-400', 'from-amber-400 to-orange-400', 'from-rose-500 to-pink-400', 'from-lime-500 to-green-400'];

export function SuppliersPage({ user }: { user: SessionUser }) {
  const [rows, setRows] = useState<SupplierDto[] | null>(null);
  const [adding, setAdding] = useState(false);
  const { cards } = useScorecards();
  const load = () => api.suppliers().then(setRows).catch(() => setRows([]));
  useEffect(() => { load(); }, []);

  return (
    <>
      <PageTitle
        title="Suppliers"
        subtitle="Who you buy from, how they perform, and their prices"
        actions={permissionsOf(user).includes('purchasing.manage') && !adding && <button className={primaryBtn} onClick={() => setAdding(true)}>Add supplier</button>}
      />
      {adding && <AddSupplier onClose={() => setAdding(false)} onAdded={() => { setAdding(false); load(); }} />}
      {!rows ? <Loading /> : (
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((s, i) => (
            <a key={s.id} href={`#/suppliers/${s.id}`} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
              <div className={`flex items-center gap-3 bg-gradient-to-r ${RING[i % RING.length]} px-4 py-3 text-white`}>
                <span className="grid h-10 w-10 place-items-center rounded-full bg-white/20 text-sm font-bold ring-1 ring-white/40">
                  {s.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('')}
                </span>
                <div>
                  <div className="font-semibold leading-tight">{s.name}</div>
                  <div className="text-xs text-white/85">{s.city}</div>
                </div>
              </div>
              <div className="space-y-2 p-4 text-sm">
                {(() => {
                  const card = cards?.find((c) => c.supplierId === s.id);
                  return card ? (
                    <div className="space-y-1">
                      <Stars score={card.score} />
                      <RatingFacts card={card} />
                    </div>
                  ) : null;
                })()}
                <div className="text-slate-600">{[s.contactName, s.phone].filter(Boolean).join(' · ') || '—'}</div>
                <div className="flex flex-wrap gap-2">
                  <Badge tone="teal">{cards?.find((c) => c.supplierId === s.id)?.catalogueSize ?? 0} in catalogue</Badge>
                  <Badge tone="blue">Delivers in {s.leadTimeDays} {s.leadTimeDays === 1 ? 'day' : 'days'}</Badge>
                  <Badge tone="violet">Pay in {s.paymentTermsDays} days</Badge>
                  {s.openOrderCount > 0 && <Badge tone="amber">{s.openOrderCount} on the way</Badge>}
                </div>
              </div>
            </a>
          ))}
        </section>
      )}
    </>
  );
}

function AddSupplier({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [form, setForm] = useState({ name: '', contactName: '', phone: '', email: '', city: 'Lagos', address: '', leadTimeDays: '3', paymentTermsDays: '30' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.createSupplier({
        name: form.name, city: form.city, contactName: form.contactName || undefined, phone: form.phone || undefined,
        email: form.email || undefined, address: form.address || undefined,
        leadTimeDays: Number(form.leadTimeDays) || 0, paymentTermsDays: Number(form.paymentTermsDays) || 0,
      });
      onAdded();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add the supplier.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Add supplier">
      <form onSubmit={submit} className="grid gap-3 p-4 sm:grid-cols-2">
        <label className="text-sm font-medium">Name<input className={field} value={form.name} onChange={set('name')} required /></label>
        <label className="text-sm font-medium">City<input className={field} value={form.city} onChange={set('city')} required /></label>
        <label className="text-sm font-medium">Contact person<input className={field} value={form.contactName} onChange={set('contactName')} /></label>
        <label className="text-sm font-medium">Phone<input className={field} value={form.phone} onChange={set('phone')} /></label>
        <label className="text-sm font-medium">Email<input className={field} type="email" value={form.email} onChange={set('email')} /></label>
        <label className="text-sm font-medium">Address<input className={field} value={form.address} onChange={set('address')} /></label>
        <label className="text-sm font-medium">Delivery time in days<input className={field} type="number" min={0} value={form.leadTimeDays} onChange={set('leadTimeDays')} /></label>
        <label className="text-sm font-medium">Payment terms in days<input className={field} type="number" min={0} value={form.paymentTermsDays} onChange={set('paymentTermsDays')} /></label>
        <div className="sm:col-span-2"><ErrorText error={error} /></div>
        <div className="flex gap-2 sm:col-span-2">
          <button className={primaryBtn} disabled={busy}>{busy ? 'Saving…' : 'Save supplier'}</button>
          <button type="button" className={secondaryBtn} onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Card>
  );
}
